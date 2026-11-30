# ReAct vs Deep Agents

The same model, the same three tools and the same question, run through two different **harnesses** side by side. A trace viewer shows exactly what each harness sends to the LLM, what comes back, and what it does locally in between.

The point is to make one idea visible: **the agent is the model plus the harness, and the harness alone can change the cost, speed and behavior of the same model by an order of magnitude.**

- **ReAct agent**: LangChain `createAgent`, a minimal loop.
- **Deep agent**: `createDeepAgent` from [deepagents](https://github.com/langchain-ai/deepagentsjs) (v1.17.1), plus a todo-list middleware.
- **Model**: Google `gemini-3.8-flash` for both (set `MODEL` to change it).

![The same question run by both agents: three turns each, with the deep agent sending about 10× more context per turn](docs/screenshots/comparison.png)
*The same question (result 2) in both harnesses. Both take 3 turns and make the same tool calls, but each deep-agent request is 3,400–3,800 input tokens against ReAct's 180–540. The orange part of each bar is tool schemas.*

## Run it

```bash
npm install
echo "GOOGLE_API_KEY=..." > .env      # or ANTHROPIC_API_KEY / OPENAI_API_KEY with MODEL=anthropic:... / openai:...
npm start                               # http://localhost:3000
```

The `.env` in this repo is the author's, encrypted with [kis](https://github.com/juanfraherrero/keep-in-secret), so in your clone it's an unreadable binary file. The `echo` line above replaces it with your own key. Then run `git update-index --skip-worktree .env` so git ignores your copy and your key can't be committed by mistake.

Type a question: both agents run it in parallel. Every run is saved to `traces/<id>.json` and can be reopened from the **Traces** menu.

To look at the results below without running anything (or without an API key), click **Upload trace** and pick a file from [`results/`](results/). New to the viewer? Click **? Guide** for a step-by-step tour that uses an invented trace.

## What you see in the viewer

One column per agent. Each column is a list of **turns**. A turn is one trip around the agent loop, and it always has the same three rows:

| Row | Where it happens | What it shows |
|---|---|---|
| **↑ Sent** | your machine → LLM server | The whole request: system prompt, tool schemas, message list. Turn 1 lists everything. Later turns fold what didn't change ("Same as turn 1: …") and list only the **NEW** messages. The colored bar shows how the size splits between system prompt, tool schemas and messages. |
| **↓ Received** | LLM server → your machine | The model's reply: optional text, plus tool calls (a tool name and arguments). The model never runs a tool itself; it only asks for one. |
| **⚙ Local** | your machine, no network | The harness runs the requested tools, records their outputs, updates its own state (deep agent: todos and virtual files) and adds everything to the message list for the next turn. If the reply had no tool calls, the loop ends and the reply is the final answer. |

The header of each turn shows how long the server took and the real token counts. The column header shows the totals for the run.

**Subagents** (deep agent only) appear as a dashed block under the `task` call that started them, with their own turns, because each one has its own context. The viewer knows which events belong to which subagent from metadata deepagents attaches to every run inside a subagent (`lc_agent_name`, `lc_subagent_tool_call_id`), so the grouping is exact, not guessed. The column header splits out how many turns and tokens the subagents used.

![Guided tour, step 1: the first request of the ReAct agent, with an explanation of the Sent row](docs/screenshots/guided-tour.png)
*The **? Guide** tour walks through an invented run one step at a time and explains each row. Every row also has a **?** button with the same explanation.*

You can link straight to a saved run with `http://localhost:3000/#trace=<runId>`, or to a tour step with `#tour=7`.

## What is a harness?

An LLM on its own is a function: text in, text out. It has no memory between calls, can't run code, can't read files and doesn't know what tools exist unless someone tells it on every call. The **harness** is all the software around the model that turns it into an agent:

| Part of the harness | What it does | ReAct (`createAgent`) | Deep agent (`createDeepAgent`) |
|---|---|---|---|
| **System prompt** | Tells the model who it is and how to behave | Ours only (86 characters) | Ours plus the harness's instructions (1,458 characters) |
| **Tools** | Functions the model may ask for. Their schemas are sent on every call. | Our 3: `calculator`, `get_current_time`, `search_notes` (482 characters of schemas) | Our 3 + 9 built-in: `ls`, `read_file`, `write_file`, `edit_file`, `delete`, `glob`, `grep`, `task`, `write_todos` (12,738 characters of schemas) |
| **Loop** | Call the model → run the tools it asked for → call it again, until it answers with no tool calls | Yes | Yes |
| **Memory (message list)** | Keeps the conversation and every tool result, and resends it every turn | Yes | Yes |
| **Extra state** | Memory outside the messages | None | Todo list and a virtual filesystem |
| **Context management** | Keeps the context from growing forever | None | Summarizes old messages when the context gets big (by default at 85% of the model's window, or 170k tokens) |
| **Subagents** | Hands a sub-task to a fresh agent with its own, clean context | None | `task` tool: a general-purpose subagent |
| **Guard rails** | Stop conditions, repairing broken tool calls, etc. | Recursion limit (we set 60) | Same, plus patching of dangling tool calls |

Both columns use the **same model**. Everything that differs between them is harness.

## Context: why size matters

The LLM server keeps nothing between calls. **Every turn resends everything**: the system prompt, every tool schema and the full message list. Three consequences follow.

**1. Fixed overhead is paid on every turn.** The deep agent's first request is about 3,400 input tokens before it has done anything. ReAct's first request is about 170. The difference is roughly 3,200 tokens of system prompt and tool schemas, paid again on every turn, whether or not the agent uses those tools.

**2. Cost grows faster than the number of turns.** Each turn sends the previous turn's context plus the new messages. A run with *n* turns therefore pays for roughly 1 + 2 + … + *n* "units" of conversation (quadratic growth), plus *n* times the fixed overhead. Long agent runs get expensive quickly. That is why the deep agent includes summarization and subagents: a subagent starts with a small, clean context and returns only its final answer.

**3. More context isn't always better.** Roughly, the possible situations are:

| Context | What tends to happen |
|---|---|
| **Too little** (no tool schemas, no relevant data) | The model can't act. It answers from its training data, or makes something up. |
| **Just enough** (the task, the tools it needs, the relevant results) | The best case: fast, cheap and focused. |
| **A lot** (many tools, long instructions, long history) | Higher cost and latency on every turn. Attention gets spread thin: models are worse at using information buried in the middle of a long context, and with many tools they are more likely to pick the wrong one or call tools they don't need. Past the context window the request fails, unless the harness summarizes or trims. |

How much each of these hurts **depends on the model**: the size of its context window, how well it keeps quality over long contexts, how many tools it can handle before choosing badly, whether the provider caches the repeated prefix (cached input is much cheaper), and the price per token. A frontier model tolerates a heavy harness much better than a small one.

## Why the model has to be trained for the harness

A pretrained model only learns to continue text. It learns language and facts from huge amounts of general data, but nothing about calling tools. Calling tools is a **protocol** the model learns later, in **post-training**:

- **Chat templates and special tokens.** Before reaching the model, the conversation is converted into one token sequence. Special tokens mark the roles (system, user, assistant, tool) and where a tool call starts and ends. Open models make this visible: Llama 3.1 uses tokens such as `<|python_tag|>` and `<|eom_id|>`, and Qwen and Hermes-style models wrap calls in `<tool_call>…</tool_call>`. The tool schemas are rendered into the prompt too, which is why they cost input tokens. The provider's server parses the model's special tokens back into the structured `tool_calls` JSON that the harness receives.
- **Supervised fine-tuning (SFT)** on example transcripts teaches the model the format: emit a call with valid JSON arguments, read the tool result in the next message, and stop when done.
- **Reinforcement learning** on agentic tasks teaches it *when* to call a tool, which one, and how to recover from errors.

A model can only use a harness well if its training covered that kind of protocol, and ideally that kind of harness. Models trained heavily inside one harness learn its conventions, such as when to write a todo list, how to edit files, or when to delegate to a subagent. deepagents' own default model is Claude Sonnet, and its prompts and tool descriptions are written with that kind of model in mind.

## Results

Seven prompts from [`EXAMPLES.md`](EXAMPLES.md), each run once through both agents on 2026-11-30 with `gemini-3.8-flash`. The traces are in [`results/`](results/). Cost uses Google's paid-tier price for `gemini-3.8-flash` ([pricing page](https://ai.google.dev/pricing)): **$0.75 per 1M input tokens and $3.75 per 1M output tokens** (output includes thinking tokens). That rate applies through December 31, 2026. From January 1, 2027 it doubles to $1.50 / $7.50, so every cost below doubles too. Cached input is billed at $0.075 per 1M (one tenth of the input price). The costs below ignore that discount, so they are an upper bound. On the free tier these runs cost nothing, but Google may use the data to improve its products.

| # | Prompt (short) | Agent | Turns | Tool calls | Input tok | Output tok | Time | Cost | Outcome |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| 1 | Find the grading note, compute 60% of 86 | ReAct | 2 | 2 | 590 | 80 | 7.2 s | $0.0007 | Correct (51.6) |
| | | Deep | 2 | 2 | 7,040 | 80 | 9.5 s | $0.0056 | Same answer |
| 2 | Grade needed on the project to get 80 overall | ReAct | 3 | 2 | 1,014 | 164 | 9.8 s | $0.0014 | Correct (73.33) |
| | | Deep | 3 | 2 | 10,781 | 241 | 14.1 s | $0.0090 | Same answer |
| 3 | When is the seminar, days until the next one | ReAct | 4 | 4 | 2,259 | 157 | 29.9 s | $0.0023 | Correct (4 days) |
| | | Deep | 7 | 7 | 30,886 | 215 | 43.2 s | $0.0240 | Same answer, 3 more turns |
| 4 | Explain ReAct vs deep agents from the notes | ReAct | 3 | 2 | 923 | 81 | 8.4 s | $0.0010 | Correct |
| | | Deep | 5 | 4 | 18,164 | 115 | 18.2 s | $0.0141 | Same answer, 2 more searches |
| 5 | What room is the grading exam in? (not in the notes) | ReAct | 14 | 13 | 10,224 | 263 | 36.9 s | $0.0087 | Searched 13 times, then said there is no exam |
| | | Deep | 15 | 32 | 69,367 | 585 | 75.4 s | $0.0542 | Searched 32 times (also `grep`, `glob`, `ls`), same answer |
| 6 | Summarize every note into `/summary.md`, read it back | ReAct | 15 | 42 | 25,179 | 956 | 75.0 s | $0.0225 | Said it has no filesystem, gave the summaries in chat |
| | | Deep | 20 | 68 | 114,883 | 1,228 | 108.6 s | $0.0908 | **Failed**: hit the 60-step limit without writing the file |
| 7 | Use two subagents, compare in a table | ReAct | 2 | 2 | 687 | 166 | 11.0 s | $0.0011 | No subagents available, did two searches itself |
| | | Deep | 57 (1 + 56 in subagents) | 139 | 230,200 | 2,464 | 121.2 s | $0.1819 | **Failed**: a subagent hit the 60-step limit and the run was aborted |
| | **Total** | **ReAct** | 43 | 67 | 40,876 | 1,867 | 3.0 min | **$0.038** | 7/7 answered |
| | | **Deep** | 109 | 254 | 481,321 | 4,928 | 6.5 min | **$0.380** | 5/7 answered |

*Turns* counts LLM calls, including the ones made inside subagents. An earlier run of prompt 7 (with the previous tracer, [`results/7b-subagents-earlier-run.json`](results/7b-subagents-earlier-run.json)) did succeed: 35 LLM calls, 105,031 input tokens, $0.093. Same prompt, same model, very different outcome. Agent runs are not deterministic, so one run per prompt is a sample, not a measurement.

### What the numbers show

- **The same answer costs about 10× more in the deep harness.** Prompts 1–4 got the same answer from both agents. The deep agent used 11–20× the input tokens. Over all seven prompts it cost **10×** more ($0.380 vs $0.038), took about twice as long, and answered 5 of 7 against ReAct's 7 of 7. At the 2027 price the totals would be $0.075 (ReAct) and $0.76 (deep agent).
- **The overhead is fixed, not caused by the task.** Every deep-agent turn starts at about 3,400 input tokens; every ReAct turn starts at about 170. Open any turn in the viewer: in the deep agent's bar, the orange part (tool schemas) is most of the request.
- **More tools meant more exploring, not better answers.** On the question with no answer (5), the deep agent made 32 tool calls against ReAct's 13, using `grep`, `glob` and `ls` on a virtual filesystem that was empty. Same conclusion, 6× the cost.
- **Neither harness helps when the tools don't fit the task.** `search_notes` only matches keywords and can't list every note. In prompt 6 both agents kept guessing keywords (42 and 68 calls). The deep agent never used the `write_file` tool the task asked for, and ran out of steps with no answer. ReAct at least answered and said what it couldn't do.
- **Subagents isolate context, but they aren't free, and they can run away.** In prompt 7 each subagent started with a small context of its own: a 108-character system prompt, 10 tools and only its task, about 1,750 tokens against the main agent's 3,400. That isolation is the point of subagents: the main agent never sees their history, only their final report. But nothing stopped them from looping. One subagent made 29 LLM calls searching for keywords like "e", "a" and "2", hit the 60-step limit it inherits from the main run, and the whole run was aborted with no answer. The two subagents used 226,804 of the run's 230,200 input tokens. That is 335× ReAct, which answered with 2 searches.

![Subagent run: the deep agent starts two task calls; each subagent's turns are shown inside its task call](docs/screenshots/subagents.png)
*Result 7. On the right, the main agent's only turn asks for two `task` calls. Under the first one is that subagent's own loop (dashed block): 29 turns, 117,560 input tokens, its own system prompt and 10 tools. Its `task` call failed because the subagent hit the step limit. On the left, ReAct answers the same question with two searches.*
- **The deep agent never planned.** It has `write_todos` and a system prompt telling it to plan, but it didn't write a todo list in any run. The harness offers the behavior; whether the model uses it depends on how the model was trained (see above).

### Takeaway

A heavier harness gives the model more abilities (planning, files, subagents, context management). That pays off on long, multi-step tasks where the model is trained to use those abilities and the context would otherwise overflow. On short tasks, or with a model not tuned for that harness, you pay for the extra context on every turn without getting better results. **Choose the harness for the task and for the model, not the other way around.**

## Files

| File | What it is |
|---|---|
| `agents.js` | Builds both agents with the same model, tools and prompt (plus the Gemini schema fix) |
| `tracer.js` | LangChain callback handler that records every event (request, reply, tool run, state) |
| `server.js` | Runs both agents in parallel, streams events to the browser over SSE, saves traces |
| `public/index.html` | Trace viewer (turns with Sent / Received / Local) |
| `public/guide.js` | Explanations for the "?" buttons and the invented trace used by **? Guide** |
| `CONTRACT.md` | Event format shared by the server and the viewer |
| `EXAMPLES.md` | Prompts for comparing the agents |
| `results/` | The traces behind the results table (plus an earlier run of prompt 7, recorded before subagent tagging) |
