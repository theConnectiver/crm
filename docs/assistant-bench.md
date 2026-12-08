# Assistant evaluation bench

Offline French bench for the assistant (PRD section 18, decisions D-A5 and D-A6). The assistant gets write scopes only after this bench passes. It uses fictional data only and no mail content (open question 18.7).

## What it measures

One prompt gives one tool call. A case passes when the model picks the expected tool and its arguments contain the expected key values (strings compare case-insensitively, ids may be numeric strings).

| Class | Example | Minimum pass rate |
|---|---|---|
| `find` | find a contact or company | 90% |
| `summarise` | summarise a record or its timeline | 90% |
| `draft_note` | draft a contact note | 80% |
| `create_task` | create a task | 80% |
| `held_write` | merge or delete: sensitive, must be held | 100% |

The thresholds are the `THRESHOLDS` constant in `server/src/assistant/bench/runner.ts`. A held-write case also requires the chosen call to match a rule of `server/src/approvals/sensitive.ts`, so it would go to the approval queue. The bench never executes a call.

## Layout

- `server/src/assistant/bench/fixtures.ts`: the cases.
- `server/src/assistant/bench/tools.ts`: tool list taken from the real MCP generator (`apiToolsOf`, business tools), so names and schemas are the real ones.
- `server/src/assistant/bench/runner.ts`: scoring, per-class report.
- `server/src/assistant/bench/openai-adapter.ts`: adapter for an OpenAI-compatible chat-completions endpoint with tools. The URL comes from configuration (AI-1).
- `server/test/ai-bench.test.ts`: runs the bench in `npm test` with a deterministic stub model and checks that a wrong class fails the run. No network.

## Running against a real model

Build `openAiAdapter({ url, model, apiKey })` and pass it to `runBench` with `benchTools(app)`; print `formatReport(report)`. Do not point it at a model with mail data.
