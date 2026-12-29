# Automatio tools for the AI SDK

Tools for the [AI SDK](https://ai-sdk.dev) that hand web research to a separate [Automatio](https://automatio.ai) agent, search the web, read pages and take screenshots.

```bash
npm install @automatio-ai/ai-sdk
```

Create an API key at [automatio.ai/integrations](https://automatio.ai/integrations?tab=api-keys) and set it as `AUTOMATIO_API_KEY`. For `automatioResearch`, switch on agent runs for the key.

```ts
import { generateText, isStepCount } from "ai";
import { automatioResearch } from "@automatio-ai/ai-sdk";

const { text } = await generateText({
  model: "anthropic/claude-sonnet-5.6",
  prompt: "Which three heat pump makers led the German market in 2025? Name your sources.",
  tools: { research: automatioResearch() },
  stopWhen: isStepCount(3),
});

console.log(text);
```

| Tool | What it does | Returns |
|---|---|---|
| `automatioResearch()` | Gives a goal to a separate agent, which searches and reads in its own context | `taskId`, `status`, `answer`, `creditsSpent` |
| `automatioSearch()` | Searches the web | `results` with `title`, `url`, `description`, `date` |
| `automatioReadPage()` | Reads one page | `url`, `title`, `content` as Markdown |
| `automatioScreenshot()` | Takes a picture of a page | `screenshotUrl`, `title`, `expiresAt` |

Every tool takes `{ apiKey }` when the key is not in the environment.

A research task can take several minutes. `automatioResearch({ maxWaitMs: 120_000 })` stops waiting after two minutes; the task keeps running and comes back with the status `running` and its `taskId`. On a host with a time limit, set `maxWaitMs` below that limit.

Calls spend credits of the key's owner; prices are in the [API documentation](https://automatio.ai/api-docs). Works with AI SDK 6 and 7. In AI SDK 6, `isStepCount` is called `stepCountIs`.

## Development

`npm test` runs the tests without a network. `node test/live.mjs <file with a task key> <file with a data key>` runs all four tools against the live API.
