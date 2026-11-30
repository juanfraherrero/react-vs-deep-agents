// Explanations for the trace view (turns and their rows), plus an invented demo trace for the guided tour.
// Nothing here talks to the server: the demo is built in the browser.

const FRAMES = {
  turn: ["Turn",
    "One trip around the agent loop. The harness sends the context to the LLM server (↑ Sent), gets one reply back (↓ Received), then acts on it on your machine (⚙ Local). A new turn starts every time the model is called again."],
  sent: ["↑ Sent to the LLM server",
    "Everything in the request. The server keeps no memory between calls, so every turn resends the system prompt, all tool schemas and the whole message list. Turn 1 lists it all. Later turns fold what is the same as before and list only the NEW messages. The bar shows how the size splits: system prompt (purple), tool schemas (orange), messages (blue). Click any line to read it in full."],
  received: ["↓ Received from the LLM server",
    "The model's reply: optional text (yellow) and tool calls, each one a tool name plus arguments. The model never runs tools itself; it only asks. The turn header shows how long the server took and the real token counts for this call."],
  local: ["⚙ Local (harness, no network)",
    "What the harness does on your machine after the reply. It runs each requested tool and records the result, updates its own state (deep agent: todos and files), and keeps the reply and tool results in the message list. Those become the NEW messages of the next turn. If the reply had no tool calls, the loop ends."],
  tool: ["⚙ Tool run",
    "One tool executed locally, with the arguments shown under ↓ Received. It says 'running…' until it finishes, then shows the output and how long it took. A failed tool is shown in red. The output is sent to the model in the next turn as a 'tool' message."],
  state: ["⚙ Harness state",
    "Deep agent only. Memory the harness keeps besides the messages: the todo list (from write_todos) and the virtual filesystem (from write_file). [~] = in progress, [x] = done."],
  final: ["Final answer",
    "The reply had no tool calls, so its text is returned to you and the run ends."],
  subagent: ["Subagent",
    "Deep agent only. The model called the `task` tool, so the harness started a separate agent with its own, fresh context: its own system prompt, its own tools and only the task description as its message. Its turns are shown inside this block. The subagent's history never enters the main agent's context. Only its final report comes back, as the output of the `task` call. deepagents tags every run inside a subagent (lc_agent_name, lc_subagent_tool_call_id), which is how the viewer knows which events belong here."],
  error: ["Error", "Something failed outside a tool: a model call or the run itself."],
  done: ["Done (column header)",
    "End of this agent's run. The column header now shows the total duration, number of turns, tool calls and tokens. Compare the two headers to see the cost difference."],
};
const frameName = (k) => FRAMES[k]?.[0] ?? k;
const explain = (k) => FRAMES[k]?.[1] ?? "No description for this.";

function demoTrace() {
  const T = Date.now(), events = [], seq = { react: 0, deep: 0 };
  const add = (agent, ms, type, data, note) =>
    events.push({ runId: "demo", agent, seq: seq[agent]++, ts: T + ms, type, data, ...(note ? { note } : {}) });

  const MSG = "Find the grading note and compute 60% of 85. (demo)";
  const PROMPT = "You are a helpful assistant. Use the available tools when they help. Answer concisely.";
  const DEEP_PROMPT = PROMPT + `

## \`write_todos\`
You have access to the \`write_todos\` tool to help you manage and plan complex objectives. Use it for multi-step tasks, mark todos completed as soon as they are done, and don't batch completions.

## Filesystem Tools \`ls\`, \`read_file\`, \`write_file\`, \`edit_file\`, \`glob\`, \`grep\`
You have access to a virtual filesystem. All file paths must start with a /. Prefer saving large intermediate results to files instead of keeping them in the conversation.

## \`task\` (subagent spawner)
You have access to a \`task\` tool to launch short-lived subagents that handle isolated tasks with their own context window. Use it for complex, independent work that would bloat the main context.`;

  const fn = (name, description, properties = {}, required = Object.keys(properties)) =>
    ({ name, description, parameters: { type: "object", properties, required } });
  const str = (description) => ({ type: "string", ...(description ? { description } : {}) });
  const BASE = [
    fn("calculator", "Evaluate an arithmetic expression, e.g. '(2+3)*4'.", { expression: str() }),
    fn("get_current_time", "Get the current date and time (ISO 8601, UTC)."),
    fn("search_notes", "Search the seminar notes by keyword. Returns matching notes as JSON.", { query: str() }),
  ];
  const DEEP = [...BASE,
    fn("ls", "Lists all files in a directory of the virtual filesystem. Use it to explore before reading or editing files.", { path: str("Absolute directory path") }),
    fn("read_file", "Reads a file from the virtual filesystem. Supports offset and limit for long files; returns lines with line numbers. Always read a file before editing it.", { file_path: str("Absolute path"), offset: { type: "integer" }, limit: { type: "integer" } }, ["file_path"]),
    fn("write_file", "Writes a new file to the virtual filesystem. Prefer editing existing files; use this for new files only.", { file_path: str("Absolute path"), content: str() }),
    fn("edit_file", "Performs exact string replacement in a file. old_string must be unique unless replace_all is set.", { file_path: str(), old_string: str(), new_string: str(), replace_all: { type: "boolean" } }, ["file_path", "old_string", "new_string"]),
    fn("delete", "Deletes a file from the virtual filesystem.", { file_path: str() }),
    fn("glob", "Finds files matching a glob pattern such as '**/*.md'.", { pattern: str(), path: str() }, ["pattern"]),
    fn("grep", "Searches file contents for a literal text pattern, optionally limited to a path or glob, and returns matches with file and line.", { pattern: str(), path: str(), glob: str(), output_mode: str("files_with_matches | content | count") }, ["pattern"]),
    fn("task", "Launch an ephemeral subagent to handle a complex, isolated task with its own context window. It returns a single final report. Use it for independent research or when the task would bloat the main context. Available subagent types: general-purpose.", { description: str("Detailed task for the subagent"), subagent_type: str() }),
    fn("write_todos", "Use this tool to create and manage a structured task list for your current work session. It helps you track progress, organize complex tasks and show the user that you are being thorough. Use it for tasks with 3+ steps, when the user gives multiple tasks, or when planning helps. Mark exactly one item in_progress at a time and mark items completed immediately after finishing them. Do not use it for single trivial tasks.",
      { todos: { type: "array", items: { type: "object", properties: { content: str(), status: str("pending | in_progress | completed") } } } }),
  ];
  const sizes = (defs) => Object.fromEntries(defs.map((d) => [d.name, JSON.stringify(d).length]));
  const names = (defs) => defs.map((d) => d.name);
  const llm = (agent, ms, id, msgs, defs, note) => add(agent, ms, "llm_start", { id, messages: [...msgs], tools: names(defs), toolChars: sizes(defs) }, note);
  const reply = (agent, ms, id, content, calls, usage, note) =>
    add(agent, ms, "llm_end", { id, content, tool_calls: calls.map(({ name, args }) => ({ name, args })), usage }, note);
  const call = (name, args, id) => ({ name, args, id, type: "tool_call" });
  const ai = (content, calls) => ({ role: "assistant", content, tool_calls: calls });
  const toolMsg = (name, content) => ({ role: "tool", name, content });
  const usage = (i, o) => ({ input_tokens: i, output_tokens: o, total_tokens: i + o });

  const NOTE = JSON.stringify([{ id: 4, title: "Grading", text: "Final project is 60% of the grade; the rest is participation." }]);
  const ANSWER = "The grading note says the final project is 60% of the grade. 60% of 85 = 51.";

  // ---- both agents get the same question; system prompt + tool schemas are captured before turn 1 ----
  const R = [{ role: "system", content: PROMPT }, { role: "user", content: MSG }];
  const D = [{ role: "system", content: DEEP_PROMPT }, { role: "user", content: MSG }];
  add("react", 0, "system_prompt", { text: PROMPT });
  add("react", 1, "tool_defs", { tools: BASE });
  add("deep", 5, "system_prompt", { text: DEEP_PROMPT });
  add("deep", 6, "tool_defs", { tools: DEEP });
  llm("react", 2, "L1", R, BASE, "Turn 1 starts by sending everything: our one-line system prompt, the schemas of our 3 tools, and your question. Click a line to read it in full.");
  llm("deep", 7, "D1", D, DEEP, "Same question, but the deep agent sends a much longer system prompt and 12 tool schemas. Look at the bar: most of the request is tool schemas (orange), before the agent has done anything.");

  // ---- ReAct: search, failed calculator call, retry, answer ----
  const r1 = ai("I'll look up the grading note first.", [call("search_notes", { query: "grading" }, "r1")]);
  reply("react", 1800, "L1", r1.content, r1.tool_calls, usage(180, 22),
    "The reply: a short plan (yellow) and one tool call. The model only asks for the tool; it doesn't run it.");
  add("react", 1800, "reasoning", { text: r1.content });
  add("react", 1805, "tool_start", { id: "r1", name: "search_notes", input: { query: "grading" } });
  add("react", 1807, "tool_end", { id: "r1", name: "search_notes", output: NOTE },
    "The harness ran search_notes on your machine, with no network involved. This output isn't sent anywhere yet.");
  R.push(r1, toolMsg("search_notes", NOTE));
  llm("react", 1810, "L2", R, BASE,
    "Turn 2. System prompt, tools and your question are folded under 'Same as turn 1': they are sent again, unchanged. NEW are the model's own tool call and the tool result. That is how the agent remembers what happened.");
  const r2 = ai("", [call("calculator", { expression: "60% of 85" }, "r2")]);
  reply("react", 3100, "L2", "", r2.tool_calls, usage(240, 18));
  add("react", 3104, "tool_start", { id: "r2", name: "calculator", input: { expression: "60% of 85" } });
  add("react", 3105, "error", { id: "r2", message: "Tool error: only numbers and + - * / % ( ) allowed" },
    "The model passed text the calculator can't parse, so the tool failed. The error is sent back to the model as the tool result, so it can fix its input.");
  R.push(r2, toolMsg("calculator", "Error: only numbers and + - * / % ( ) allowed"));
  llm("react", 3110, "L3", R, BASE);
  const r3 = ai("", [call("calculator", { expression: "0.6*85" }, "r3")]);
  reply("react", 4200, "L3", "", r3.tool_calls, usage(290, 16), "It read the error in the NEW tool message and retried with a valid expression.");
  add("react", 4204, "tool_start", { id: "r3", name: "calculator", input: { expression: "0.6*85" } });
  add("react", 4205, "tool_end", { id: "r3", name: "calculator", output: "51" });
  R.push(r3, toolMsg("calculator", "51"));
  llm("react", 4210, "L4", R, BASE);
  reply("react", 5600, "L4", ANSWER, [], usage(330, 30), "Text and no tool calls: nothing left to run, so the loop ends.");
  add("react", 5602, "final", { content: ANSWER });
  add("react", 5603, "done", { durationMs: 5603, llmCalls: 4, toolCalls: 3, tokens: { input: 1040, output: 86, total: 1126 } },
    "ReAct is finished: 4 turns, about 1k input tokens. Remember these numbers to compare with the deep agent.");

  // ---- Deep agent: plan, search, parallel calc + file write, answer ----
  const todos1 = [{ content: "Search the notes for grading", status: "in_progress" }, { content: "Compute 60% of 85", status: "pending" }, { content: "Save the answer to /answer.md", status: "pending" }];
  const d1 = ai("Let me plan this first.", [call("write_todos", { todos: todos1 }, "d1")]);
  reply("deep", 2600, "D1", d1.content, d1.tool_calls, usage(3350, 64),
    "Its system prompt tells the deep agent to plan, so its first tool call is write_todos rather than the actual work.");
  add("deep", 2600, "reasoning", { text: d1.content });
  add("deep", 2606, "tool_start", { id: "d1", name: "write_todos", input: { todos: todos1 } });
  add("deep", 2607, "tool_end", { id: "d1", name: "write_todos", output: "Updated todo list to " + JSON.stringify(todos1) });
  add("deep", 2608, "state", { todos: todos1, files: {} },
    "The harness also stores the todo list in its own state, separate from the message list. ReAct has nothing like this.");
  D.push(d1, toolMsg("write_todos", "Updated todo list to " + JSON.stringify(todos1)));
  llm("deep", 2610, "D2", D, DEEP, "Same pattern as ReAct: 2 NEW messages. But the folded part now includes about 15k characters of system prompt and tool schemas, resent every turn.");
  const d2 = ai("", [call("search_notes", { query: "grading" }, "d2")]);
  reply("deep", 4400, "D2", "", d2.tool_calls, usage(3520, 20));
  add("deep", 4405, "tool_start", { id: "d2", name: "search_notes", input: { query: "grading" } });
  add("deep", 4406, "tool_end", { id: "d2", name: "search_notes", output: NOTE });
  D.push(d2, toolMsg("search_notes", NOTE));
  llm("deep", 4410, "D3", D, DEEP);
  const file = "# Answer\n\n" + ANSWER + "\n";
  const d3 = ai("", [call("calculator", { expression: "0.6*85" }, "d3"), call("write_file", { file_path: "/answer.md", content: file }, "d4")]);
  reply("deep", 6300, "D3", "", d3.tool_calls, usage(3600, 80), "Two tool calls in one reply. The harness runs them at the same time.");
  add("deep", 6305, "tool_start", { id: "d3", name: "calculator", input: { expression: "0.6*85" } });
  add("deep", 6305, "tool_start", { id: "d4", name: "write_file", input: { file_path: "/answer.md", content: file } });
  add("deep", 6306, "tool_end", { id: "d4", name: "write_file", output: "Updated file /answer.md" },
    "write_file finished first while calculator is still running. Each result lands on its own line because start and end share an id.");
  add("deep", 6307, "tool_end", { id: "d3", name: "calculator", output: "51" });
  const todos2 = todos1.map((t) => ({ ...t, status: "completed" }));
  add("deep", 6308, "state", { todos: todos2, files: { "/answer.md": file } },
    "State updated: all todos are done and /answer.md now exists in the virtual filesystem.");
  D.push(d3, toolMsg("calculator", "51"), toolMsg("write_file", "Updated file /answer.md"));
  llm("deep", 6310, "D4", D, DEEP, "3 NEW messages: the reply with 2 tool calls, plus 2 tool results.");
  reply("deep", 8100, "D4", ANSWER, [], usage(3790, 30));
  add("deep", 8102, "final", { content: ANSWER }, "Same answer as ReAct.");
  add("deep", 8103, "done", { durationMs: 8103, llmCalls: 4, toolCalls: 4, tokens: { input: 14260, output: 194, total: 14454 } },
    "Compare the headers: same answer and the same number of turns, but about 14× more input tokens. Almost all of it is the system prompt and tool schemas, resent on every turn.");

  return { runId: "demo", message: MSG, model: "demo (invented trace)", startedAt: T, events };
}
