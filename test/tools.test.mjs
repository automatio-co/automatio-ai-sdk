import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  AutomatioError,
  automatioReadPage,
  automatioResearch,
  automatioScreenshot,
  automatioSearch,
} from "../dist/index.js";

const realFetch = globalThis.fetch;
const KEY = "aut_test_FAKE_key";
let calls = [];
function answers(...list) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), ...init, body: init.body && JSON.parse(init.body) });
    const next = list[Math.min(calls.length, list.length) - 1];
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(init);
    const [status, body, headers] = next;
    return new Response(JSON.stringify(body), { status, headers });
  };
}
afterEach(() => {
  globalThis.fetch = realFetch;
});
const run = (tool, input, signal) => tool.execute(input, { toolCallId: "call_0", messages: [], abortSignal: signal });
const o = { apiKey: KEY };

test("research starts one task, waits for it and returns the answer", async () => {
  answers([202, { jobId: "job/1" }], [200, { status: "running" }], [200, { status: "completed", result: "Three.", creditsSpent: 9 }]);
  const out = await run(automatioResearch({ ...o, pollMs: 1 }), { goal: "How many?" });
  assert.deepEqual(out, { taskId: "job/1", status: "completed", answer: "Three.", creditsSpent: 9 });
  assert.equal(calls[0].url, "https://automatio.ai/api/v1/agent");
  assert.equal(calls[0].headers.authorization, `Bearer ${KEY}`);
  assert.equal(calls[0].body.goal, "How many?");
  assert.equal(calls[1].url, "https://automatio.ai/api/v1/agent/job%2F1");
});

test("a repeated start keeps its key; a second call with the same id gets a new one", async () => {
  answers(new TypeError("reset"), [202, { jobId: "a" }], [200, { status: "completed" }]);
  await run(automatioResearch(o), { goal: "Same" });
  const first = calls.slice(0, 2).map((call) => call.body.idempotencyKey);
  assert.equal(first[0], first[1]);
  answers([202, { jobId: "b" }], [200, { status: "completed" }]);
  await run(automatioResearch(o), { goal: "Same" });
  assert.notEqual(calls[0].body.idempotencyKey, first[0]);
});

test("a task longer than the wait comes back running with its id", async () => {
  answers([202, { jobId: "slow" }], [200, { status: "running", creditsSpent: 2 }]);
  const out = await run(automatioResearch({ ...o, maxWaitMs: 5, pollMs: 10 }), { goal: "x" });
  assert.deepEqual(out, { taskId: "slow", status: "running", answer: null, creditsSpent: 2 });
});

test("stopping the run stops the wait", async () => {
  answers([202, { jobId: "j" }], [200, { status: "running" }]);
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error("stopped")), 20);
  await assert.rejects(run(automatioResearch({ ...o, pollMs: 60_000 }), { goal: "x" }, stop.signal), /stopped/);
});

test("the data tools send their input and return the useful fields", async () => {
  answers([200, { success: true, data: { results: [{ title: "T", url: "u", description: "d", usage: { tokens: 1 } }] } }]);
  assert.deepEqual(await run(automatioSearch(o), { query: "q", country: "de" }), { results: [{ title: "T", url: "u", description: "d", date: undefined }] });
  assert.deepEqual(calls[0].body, { tool: "web_search", params: { query: "q", country: "de" } });
  answers([200, { success: true, data: { url: "u", title: "T", content: "C", length: 1 } }]);
  assert.deepEqual(await run(automatioReadPage(o), { url: "https://example.com" }), { url: "u", title: "T", content: "C" });
  answers([200, { success: true, data: { screenshotUrl: "s", title: "T", expiresAt: "e", viewport: {} } }]);
  assert.deepEqual(await run(automatioScreenshot(o), { url: "https://example.com" }), { screenshotUrl: "s", title: "T", expiresAt: "e" });
});

test("a data call that may have been charged is not sent twice; a refused one is", async () => {
  answers([502, { error: "Bad gateway" }]);
  await assert.rejects(run(automatioSearch(o), { query: "q" }), AutomatioError);
  assert.equal(calls.length, 1);
  answers(new TypeError("reset"));
  await assert.rejects(run(automatioSearch(o), { query: "q" }), /Could not reach Automatio/);
  assert.equal(calls.length, 1);
  answers([429, { error: "Slow down" }, { "retry-after": "0.01" }], [200, { success: true, data: { results: [] } }]);
  await run(automatioSearch(o), { query: "q" });
  assert.equal(calls.length, 2);
});

test("a refusal names the reason and the fix, never the key", async () => {
  answers([403, { error: "This key may not run tasks.", remedy: { action: "Switch on agent runs", url: "https://automatio.ai/integrations" } }]);
  const error = await run(automatioResearch(o), { goal: "x" }).catch((e) => e);
  assert.equal(error.status, 403);
  assert.match(error.message, /may not run tasks\. Switch on agent runs https:\/\/automatio\.ai/);
  assert.ok(!error.message.includes(KEY));
  answers([200, { success: false, error: "Page not found" }]);
  await assert.rejects(run(automatioReadPage(o), { url: "https://example.com" }), /Page not found/);
});

test("without a key no request is sent", async () => {
  answers([200, {}]);
  delete process.env.AUTOMATIO_API_KEY;
  await assert.rejects(run(automatioSearch(), { query: "q" }), /AUTOMATIO_API_KEY/);
  assert.equal(calls.length, 0);
});
