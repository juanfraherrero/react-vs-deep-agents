# Trace contract (shared by server and UI)

POST /api/run  body {"message": string}  -> text/event-stream
Each SSE `data:` line is one JSON TraceEvent:

{ "runId": string, "agent": "react" | "deep", "seq": number, "ts": number(ms epoch),
  "type": "system_prompt" | "tool_defs" | "llm_start" | "llm_end" | "reasoning" | "tool_start" | "tool_end"
        | "state" | "final" | "error" | "done",
  "data": object }

- system_prompt: { text }            the system prompt actually sent to the model
- tool_defs:     { tools: [schema] } tool definitions sent to the model (emitted when they change)
- llm_start:     { id, messages: [{role, content, tool_calls?, name?}], tools: [names], toolChars: {name: chars} }   full context window sent
- llm_end:       { id, content, tool_calls: [{name, args, id}], usage }   (id = the model's tool-call id)
- reasoning:     { text }            thinking blocks / text emitted before tool calls
                                     (derived from the llm_end just before it; the UI shows it inside that LLM card)
- tool_start:    { id, name, input, callId? } tool_end: { id, name, output }
                                     (id pairs start/end; callId = the model's tool-call id)
- state:         { todos?, files? }  deep agent planning/virtual-FS state (deep only)
- final:         { content }         error: { message, id? }  (id set for tool and LLM errors)
- done:          { durationMs, llmCalls, toolCalls, tokens }  (one per agent, subagents included)

Subagents (deep agent): every event produced inside a subagent carries
  data.sub = { name, taskCallId }
taken from the run metadata deepagents sets (lc_agent_name, lc_subagent_tool_call_id).
taskCallId matches the `callId` of the parent's `task` tool_start, and the `id` in the
parent's llm_end tool_calls. Events without `sub` belong to the main agent.
Stream ends after both agents emit `done`.

Persistence: server writes traces/<runId>.json =
  { runId, message, model, startedAt, events: TraceEvent[] }
GET /api/traces -> [{runId, message, startedAt}]   GET /api/traces/:id -> trace file
UI can also load a local trace .json via file upload (no server needed for review).
