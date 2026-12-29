// The whole loop on the live API, with a scripted model: node test/live.mjs <task key file> <data key file>
import { readFileSync } from "node:fs";
import { generateText, isStepCount } from "ai";
import * as testing from "ai/test";
import { automatioReadPage, automatioResearch, automatioScreenshot, automatioSearch } from "../dist/index.js";
const [task, data] = process.argv.slice(2).map((p) => ({ apiKey: readFileSync(p, "utf8").trim() }));
const Mock = Object.entries(testing).filter(([n]) => /^MockLanguageModelV\d$/.test(n)).sort().at(-1)[1];
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const asks = [["research", { goal: "Reply with the word ok. Use no tools." }], ["search", { query: "heat pumps", country: "de" }], ["read", { url: "https://example.com" }], ["shot", { url: "https://example.com", device: "mobile" }]];
let step = 0;
const model = new Mock({
  doGenerate: async () => step++ === 0
    ? { content: asks.map(([toolName, input], i) => ({ type: "tool-call", toolCallId: `call_${i}`, toolName, input: JSON.stringify(input) })), finishReason: { unified: "tool-calls", raw: "tool" }, usage, warnings: [] }
    : { content: [{ type: "text", text: "done" }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [] },
});
const { text, steps } = await generateText({ model, prompt: "go", stopWhen: isStepCount(3), tools: { research: automatioResearch(task), search: automatioSearch(data), read: automatioReadPage(data), shot: automatioScreenshot(data) } });
for (const part of steps[0].content) if (part.type !== "tool-call") console.log(part.type, part.toolName, JSON.stringify(part.output ?? String(part.error)).slice(0, 160));
console.log(text, steps.length);
