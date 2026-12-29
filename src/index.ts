import { type Tool, tool } from "ai";
import { z } from "zod";
import { type AutomatioOptions, callTool, request, wait } from "./api.js";

export { AutomatioError, type AutomatioOptions } from "./api.js";

export interface ResearchOptions extends AutomatioOptions {
  /** How long to wait for the answer, in milliseconds. A task that takes longer keeps running and its id is returned. Default: 10 minutes. */
  maxWaitMs?: number;
  /** Time between two looks at the task, in milliseconds. Default: 5 seconds. */
  pollMs?: number;
}

export interface ResearchResult {
  taskId: string;
  status: "running" | "awaiting_input" | "completed" | "failed" | "cancelled";
  answer: string | null;
  creditsSpent: number;
}

/** Gives a goal to a separate Automatio agent and waits for its written answer. */
export function automatioResearch(
  options: ResearchOptions = {}
): Tool<{ goal: string }, ResearchResult> {
  const { maxWaitMs = 600_000, pollMs = 5000 } = options;
  return tool({
    description:
      "Give a web research task to a separate agent and get its written answer. It searches, opens pages and reads them in its own context. Suited to work that takes many searches and pages. It can take several minutes.",
    inputSchema: z.object({
      goal: z
        .string()
        .min(1)
        .describe(
          "What should be found out, with every fact the agent needs. It does not see this conversation."
        ),
    }),
    execute: async (
      { goal },
      { abortSignal }
    ): Promise<ResearchResult> => {
      const deadline = Date.now() + maxWaitMs;
      // One key for this call: a repeat after a network failure returns the same task.
      const idempotencyKey = `ai-sdk-${crypto.randomUUID()}`;
      const started = await request<{ jobId: string }>("/agent", {
        ...options,
        body: { goal, idempotencyKey },
        signal: abortSignal,
      });
      for (;;) {
        const task = await request<{
          status: ResearchResult["status"];
          result?: string | null;
          creditsSpent?: number;
        }>(`/agent/${encodeURIComponent(started.jobId)}`, {
          ...options,
          signal: abortSignal,
        });
        if (task.status !== "running" || Date.now() + pollMs > deadline) {
          return {
            taskId: started.jobId,
            status: task.status,
            answer: task.result ?? null,
            creditsSpent: task.creditsSpent ?? 0,
          };
        }
        await wait(pollMs, abortSignal);
      }
    },
  });
}

export interface SearchResult {
  title?: string;
  url?: string;
  description?: string;
  date?: string;
}

/** Searches the web. */
export function automatioSearch(
  options: AutomatioOptions = {}
): Tool<{ query: string; country?: string }, { results: SearchResult[] }> {
  return tool({
    description:
      "Search the web. Returns the title, address and a short preview of each page.",
    inputSchema: z.object({
      query: z.string().min(1).describe("The words to search for."),
      country: z
        .string()
        .length(2)
        .optional()
        .describe("Two-letter country code for local results, for example de."),
    }),
    execute: async (
      input,
      { abortSignal }
    ): Promise<{ results: SearchResult[] }> => {
      const data = await callTool<{ results?: SearchResult[] }>(
        "web_search",
        input,
        { ...options, signal: abortSignal }
      );
      return {
        results: (data.results ?? []).map(
          ({ title, url, description, date }) => ({
            title,
            url,
            description,
            date,
          })
        ),
      };
    },
  });
}

export interface PageResult {
  url: string;
  title?: string;
  content?: string;
}

/** Reads one page as Markdown. */
export function automatioReadPage(
  options: AutomatioOptions = {}
): Tool<{ url: string }, PageResult> {
  return tool({
    description:
      "Read one web page. Returns its title and main content as Markdown.",
    inputSchema: z.object({
      url: z.string().url().describe("The full address of the page."),
    }),
    execute: async (
      input,
      { abortSignal }
    ): Promise<PageResult> => {
      const { url, title, content } = await callTool<{
        url: string;
        title?: string;
        content?: string;
      }>("web_read_url", input, { ...options, signal: abortSignal });
      return { url, title, content };
    },
  });
}

export interface ScreenshotResult {
  screenshotUrl: string;
  title?: string;
  expiresAt?: string;
}

/** Takes a picture of a page and returns a link to it. */
export function automatioScreenshot(options: AutomatioOptions = {}): Tool<
  {
    url: string;
    device?: "desktop" | "tablet" | "mobile";
    fullPage?: boolean;
  },
  ScreenshotResult
> {
  return tool({
    description:
      "Take a screenshot of a web page. Returns a link to the picture and when the link stops working.",
    inputSchema: z.object({
      url: z.string().url().describe("The full address of the page."),
      device: z.enum(["desktop", "tablet", "mobile"]).optional(),
      fullPage: z
        .boolean()
        .optional()
        .describe("The whole page and not only the first screen."),
    }),
    execute: async (
      input,
      { abortSignal }
    ): Promise<ScreenshotResult> => {
      const { screenshotUrl, title, expiresAt } = await callTool<{
        screenshotUrl: string;
        title?: string;
        expiresAt?: string;
      }>("web_screenshot", input, { ...options, signal: abortSignal });
      return { screenshotUrl, title, expiresAt };
    },
  });
}
