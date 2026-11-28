import http from "node:http";
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildAgents, MODEL } from "./agents.js";
import { Tracer, runAgent } from "./tracer.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
const readBody = async (req) => { let b = ""; for await (const c of req) b += c; return b; };

async function handleRun(req, res) {
  let message;
  try { message = JSON.parse(await readBody(req)).message; } catch {}
  if (typeof message !== "string" || !message.trim()) return json(res, 400, { error: "body must be {message: string}" });

  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const runId = randomUUID();
  const startedAt = Date.now();
  const events = [];
  const seq = { react: 0, deep: 0 };
  const send = (agent, type, data) => {
    const ev = { runId, agent, seq: seq[agent]++, ts: Date.now(), type, data };
    events.push(ev);
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  let agents = {}, agentsError;
  const keyVar = { "google-genai": "GOOGLE_API_KEY", anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY" }[MODEL.split(":")[0]];
  if (keyVar && !process.env[keyVar]) agentsError = `${keyVar} is not set`;
  else try { agents = await buildAgents(); } catch (e) { agentsError = `Failed to build agents: ${e.message}`; }

  const runOne = async (name) => {
    const t0 = Date.now();
    const tracer = new Tracer((type, data) => send(name, type, data));
    try {
      if (!agents[name]) throw new Error(agentsError);
      const final = await runAgent(agents[name], message, tracer, { trackState: name === "deep" });
      send(name, "final", { content: final });
    } catch (e) {
      send(name, "error", { message: e?.message ?? String(e) });
    }
    send(name, "done", { durationMs: Date.now() - t0, llmCalls: tracer.llmCalls, toolCalls: tracer.toolCalls, tokens: tracer.tokens });
  };

  await Promise.all([runOne("react"), runOne("deep")]);

  await mkdir(path.join(root, "traces"), { recursive: true });
  await writeFile(path.join(root, "traces", `${runId}.json`), JSON.stringify({ runId, message, model: MODEL, startedAt, events }, null, 2));
  res.end();
}

async function handleTraces(url, res) {
  const dir = path.join(root, "traces");
  if (url.pathname === "/api/traces") {
    const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".json"));
    const list = [];
    for (const f of files) {
      const t = JSON.parse(await readFile(path.join(dir, f), "utf8"));
      list.push({ runId: t.runId, message: t.message, startedAt: t.startedAt });
    }
    return json(res, 200, list.sort((a, b) => b.startedAt - a.startedAt));
  }
  const id = path.basename(decodeURIComponent(url.pathname.slice("/api/traces/".length)));
  try { json(res, 200, JSON.parse(await readFile(path.join(dir, `${id}.json`), "utf8"))); }
  catch { json(res, 404, { error: "not found" }); }
}

async function serveStatic(url, res) {
  const pub = path.join(root, "public");
  const file = path.join(pub, path.normalize(url.pathname === "/" ? "/index.html" : url.pathname));
  if (!file.startsWith(pub)) return json(res, 403, { error: "forbidden" });
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch { json(res, 404, { error: "not found" }); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "POST" && url.pathname === "/api/run") return await handleRun(req, res);
    if (req.method === "GET" && url.pathname.startsWith("/api/traces")) return await handleTraces(url, res);
    if (req.method === "GET") return await serveStatic(url, res);
    json(res, 405, { error: "method not allowed" });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: e.message }); else res.end();
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
