# Trace contract (shared by server and UI)

POST /api/run  body {"message": string}  -> text/event-stream
Each SSE `data:` line is one JSON TraceEvent:

{ "runId": string, "agent": "react" | "deep", "seq": number, "ts": number(ms epoch),
  "type": "system_prompt" | "llm_start" | "llm_end" | "reasoning" | "tool_start" | "tool_end"
        | "state" | "final" | "error" | "done",
  "data": object }

- system_prompt: { text }            the system prompt actually sent to the model
- llm_start:     { messages: [{role, content}], tools: [names] }   full context window sent
- llm_end:       { content, tool_calls: [{name,args}], usage }
- reasoning:     { text }            thinking blocks / text emitted before tool calls
- tool_start:    { name, input }     tool_end: { name, output }
- state:         { todos?, files? }  deep agent planning/virtual-FS state (deep only)
- final:         { content }         error: { message }
- done:          { durationMs, llmCalls, toolCalls, tokens }  (one per agent)
Stream ends after both agents emit `done`.

Persistence: server writes traces/<runId>.json =
  { runId, message, model, startedAt, events: TraceEvent[] }
GET /api/traces -> [{runId, message, startedAt}]   GET /api/traces/:id -> trace file
UI can also load a local trace .json via file upload (no server needed for review).
