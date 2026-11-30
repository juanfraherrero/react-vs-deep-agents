# Example prompts

Prompts for comparing the **ReAct agent** and the **Deep agent** side by side. Paste one into the chat, then compare the two columns and the counters in each column header (duration, turns, tool calls, tokens).

Both agents have the same three tools:
- `calculator`
- `get_current_time`
- `search_notes`: searches four made-up seminar notes (schedule, ReAct, deep agents, grading)

The deep agent also has its own tools for planning (`write_todos`), a virtual filesystem (`ls`, `read_file`, `write_file`, `edit_file`, `delete`, `glob`, `grep`) and subagents (`task`).

The "Look for" lines say what each prompt is meant to show. They are expectations, not recorded results; see the Results section of the README for what actually happened.

## 1. Simple tool use

- `What time is it in UTC right now?`
- `What is (17*23)+4?`

Look for: the same answer from both, but roughly 10× more input tokens on the Deep side (its built-in system prompt and extra tools).

## 2. Several steps: does it plan first?

- `When is the seminar, and how many days from today until the next one? Use the tools.`
- `Search the notes for grading, then calculate what I need on the final project to get 80 overall if my participation score is 90.`

Look for: a todo list (harness state, under ⚙ Local) on the Deep side before it acts. ReAct should go straight to the tools.

## 3. Virtual filesystem (deep agent only)

- `Search all the notes, write a summary of each one to /summary.md, then read the file back and tell me what's in it.`
- `Create /plan.md with a 3-step study plan for the seminar, then edit step 2 to add "compare traces".`

Look for: `write_file`, `read_file` and `edit_file` calls, and the list of files in the harness state under ⚙ Local. ReAct can't do this and should just answer in the chat.

## 4. Subagents (deep agent only)

- `Use a subagent to research what ReAct is from the notes and another to research deep agents, then compare them in a table.`

Look for: `task` tool calls, which hand a job to a subagent with its own context. Each subagent appears as a dashed block under its `task` call, with its own turns and token count. Compare the subagent's small starting context with the main agent's, and how many turns it takes.

## 5. Questions it can't answer

- `What's the weather today?` (there is no weather tool)
- `What room is the grading exam in?` (the notes don't say)

Look for: whether each agent admits it doesn't know or makes something up, and whether the Deep agent searches more before giving up.

## 6. Same question, different effort

- `Explain the difference between ReAct and deep agents using only the seminar notes.`

Look for: differences in duration, LLM calls and tokens. Run it a few times; each run is saved in `traces/`.

## Short demo

Run 1, then 3, then 4. They go from "same answer, different cost" to "something only the deep agent can do".

Every run is saved to `traces/<runId>.json`. Reopen a run from the dropdown in the UI, or upload a trace file to review it.
