import { initChatModel, createAgent, tool, todoListMiddleware } from "langchain";
import { createDeepAgent } from "deepagents";
import { z } from "zod";

export const MODEL = process.env.MODEL || "google-genai:gemini-3.8-flash";

const NOTES = [
  { id: 1, title: "Seminar schedule", text: "The agents seminar runs Fridays at 10:00 in room B2." },
  { id: 2, title: "ReAct", text: "ReAct interleaves reasoning and tool calls in a simple loop." },
  { id: 3, title: "Deep agents", text: "Deep agents add planning (todos), a virtual filesystem and subagents." },
  { id: 4, title: "Grading", text: "Final project is 60% of the grade; the rest is participation." },
];

export const tools = [
  tool(
    ({ expression }) => {
      if (!/^[\d\s+\-*/().%]+$/.test(expression)) return "Error: only numbers and + - * / % ( ) allowed";
      try { return String(Function(`"use strict";return (${expression})`)()); } catch (e) { return `Error: ${e.message}`; }
    },
    { name: "calculator", description: "Evaluate an arithmetic expression, e.g. '(2+3)*4'.", schema: z.object({ expression: z.string() }) },
  ),
  tool(() => new Date().toISOString(), {
    name: "get_current_time", description: "Get the current date and time (ISO 8601, UTC).", schema: z.object({}),
  }),
  tool(
    ({ query }) => {
      const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      const hits = NOTES.filter((n) => words.some((w) => `${n.title} ${n.text}`.toLowerCase().includes(w)));
      return JSON.stringify(hits);
    },
    { name: "search_notes", description: "Search the seminar notes by keyword. Returns matching notes as JSON.", schema: z.object({ query: z.string() }) },
  ),
];

const PROMPT = "You are a helpful assistant. Use the available tools when they help. Answer concisely.";

export async function buildAgents() {
  const model = await initChatModel(MODEL);
  const react = createAgent({ model, tools, systemPrompt: PROMPT });
  const deep = createDeepAgent({ model, tools, systemPrompt: PROMPT, middleware: [todoListMiddleware()] });
  return { react, deep };
}
