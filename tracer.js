import { BaseCallbackHandler } from "@langchain/core/callbacks/base";

const text = (c) =>
  typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b.type === "text").map((b) => b.text).join("") : JSON.stringify(c);
const role = (m) => { const t = m.getType?.() ?? m._getType?.() ?? m.type; return t === "human" ? "user" : t === "ai" ? "assistant" : t; };
const toolName = (t) => t?.name ?? t?.function?.name ?? t?.toolSpec?.name;

export class Tracer extends BaseCallbackHandler {
  name = "contract_tracer";
  constructor(emit) {
    super();
    this.emit = emit;
    this.lastSystem = null;
    this.llmCalls = 0;
    this.toolCalls = 0;
    this.tokens = { input: 0, output: 0, total: 0 };
    this.toolNames = new Map();
  }

  handleChatModelStart(_llm, messages, _runId, _parent, extraParams) {
    const msgs = messages[0] ?? [];
    const sys = msgs.filter((m) => role(m) === "system").map((m) => text(m.content)).join("\n\n");
    if (sys && sys !== this.lastSystem) { this.lastSystem = sys; this.emit("system_prompt", { text: sys }); }
    const inv = extraParams?.invocation_params ?? {};
    const tools = (inv.tools ?? extraParams?.options?.tools ?? []).flatMap((t) => t.functionDeclarations ?? [t]).map(toolName).filter(Boolean);
    this.llmCalls++;
    this.emit("llm_start", {
      messages: msgs.map((m) => ({ role: role(m), content: m.content, ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) })),
      tools,
    });
  }

  handleLLMEnd(output) {
    const msg = output.generations?.[0]?.[0]?.message;
    const content = msg?.content ?? output.generations?.[0]?.[0]?.text ?? "";
    const tool_calls = (msg?.tool_calls ?? []).map((c) => ({ name: c.name, args: c.args }));
    const usage = msg?.usage_metadata ?? {};
    this.tokens.input += usage.input_tokens ?? 0;
    this.tokens.output += usage.output_tokens ?? 0;
    this.tokens.total += usage.total_tokens ?? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0);
    this.emit("llm_end", { content, tool_calls, usage });
    const thinking = Array.isArray(content) ? content.filter((b) => b.type === "thinking").map((b) => b.thinking).join("\n") : "";
    const pre = tool_calls.length ? text(content) : "";
    const r = [thinking, pre].filter(Boolean).join("\n");
    if (r) this.emit("reasoning", { text: r });
  }

  handleToolStart(tool, input, runId, _parent, _tags, _meta, runName) {
    this.toolCalls++;
    const name = runName ?? tool?.kwargs?.name ?? tool?.name ?? "tool";
    this.toolNames.set(runId, name);
    let parsed = input;
    try { parsed = JSON.parse(input); } catch {}
    this.emit("tool_start", { name, input: parsed });
  }

  handleToolEnd(output, runId) {
    const out = output?.content ?? output;
    this.emit("tool_end", { name: this.toolNames.get(runId) ?? "tool", output: typeof out === "string" ? out : JSON.stringify(out) });
  }

  handleLLMError(err) { this.emit("error", { message: `LLM error: ${err?.message ?? err}` }); }
  handleToolError(err) { this.emit("error", { message: `Tool error: ${err?.message ?? err}` }); }
}

// Run an agent with streamMode "values"; emits state events (deep) and returns final text.
export async function runAgent(agent, message, tracer, { trackState = false } = {}) {
  const stream = await agent.stream(
    { messages: [{ role: "user", content: message }] },
    { streamMode: "values", callbacks: [tracer], recursionLimit: 60 },
  );
  let last, lastState = "";
  for await (const s of stream) {
    last = s;
    if (!trackState) continue;
    const state = {};
    if (s.todos) state.todos = s.todos;
    if (s.files) state.files = Object.fromEntries(Object.entries(s.files).map(([k, v]) => [k, Array.isArray(v?.content) ? v.content.join("\n") : (v?.content ?? v)]));
    const key = JSON.stringify(state);
    if (key !== lastState && (state.todos || state.files)) { lastState = key; tracer.emit("state", state); }
  }
  const final = last?.messages?.at(-1);
  return final ? text(final.content) : "";
}
