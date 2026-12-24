// AI team router. Claude manages the work and hands each piece to the model
// that is best at it: Perplexity for quick answers and web search, Grok for
// trading bots and strategies, OpenAI for images, TypeSafe (Jev) for fast
// structured decisions: pick an option, score, yes/no with a probability. Keys live only in GitHub
// Actions secrets, so this runs inside the "AI team" workflow.
//
// Usage (in the workflow): node scripts/ai-team.ts check
//                          node scripts/ai-team.ts ask   (TASK, PROVIDER, PROMPT from env)
// No imports beyond node builtins, so Node runs it without a build step.

import { appendFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type Provider = "claude" | "perplexity" | "grok" | "openai" | "typesafe";
export type Task = "manage" | "search" | "trading" | "image" | "text" | "decide";

export const TASKS: readonly Task[] = ["manage", "search", "trading", "image", "text", "decide"];
export const PROVIDERS: readonly Provider[] = ["claude", "perplexity", "grok", "openai", "typesafe"];

// Arut's split (2026-11-13). Claude is the manager everywhere.
const ROUTES: Record<Task, Provider> = {
  manage: "claude",
  search: "perplexity",
  trading: "grok",
  image: "openai",
  text: "openai",
  decide: "typesafe",
};

export function route(task: Task): Provider {
  return ROUTES[task];
}

type Env = Record<string, string | undefined>;

// The Grok secret was first saved as XAI_API_KE, so accept both names.
export function keyFor(provider: Provider, env: Env): string | undefined {
  const pick = (...names: string[]) => names.map((n) => env[n]?.trim()).find((v) => v);
  switch (provider) {
    case "openai":
      return pick("OPENAI_API_KEY");
    case "perplexity":
      return pick("PERPLEXITY_API_KEY");
    case "grok":
      return pick("XAI_API_KEY", "XAI_API_KE", "GROK_API_KEY");
    case "typesafe":
      return pick("TYPESAFE_API_KEY");
    case "claude":
      return undefined;
  }
}

type Remote = Exclude<Provider, "claude">;

const BASE: Record<Remote, string> = {
  openai: "https://api.openai.com/v1",
  perplexity: "https://api.perplexity.ai/v1",
  grok: "https://api.x.ai/v1",
  typesafe: "https://api.typesafe.ai/v1",
};

export function modelFor(provider: Remote, env: Env): string {
  // For Perplexity this is the Agent API effort level (fast, low, medium, high, xhigh).
  const defaults = { openai: "gpt-6.2-astra", perplexity: "fast", grok: "grok-4.7", typesafe: "jev-latest" };
  const override = {
    openai: env.OPENAI_MODEL,
    perplexity: env.PERPLEXITY_EFFORT,
    grok: env.XAI_MODEL,
    typesafe: env.TYPESAFE_MODEL,
  };
  return override[provider]?.trim() || defaults[provider];
}

export function parseInput(env: Env): { task: Task; provider: Provider; prompt: string } {
  const task = (env.TASK ?? "text").trim() as Task;
  if (!TASKS.includes(task)) throw new Error(`Unknown task "${task}". Use one of: ${TASKS.join(", ")}`);
  const rawProvider = (env.PROVIDER ?? "auto").trim();
  if (rawProvider !== "auto" && !PROVIDERS.includes(rawProvider as Provider)) {
    throw new Error(`Unknown provider "${rawProvider}". Use auto or one of: ${PROVIDERS.join(", ")}`);
  }
  const provider = rawProvider === "auto" ? route(task) : (rawProvider as Provider);
  const prompt = (env.PROMPT ?? "").trim();
  if (!prompt) throw new Error("PROMPT is empty");
  if (prompt.length > 20_000) throw new Error("PROMPT is longer than 20000 characters");
  return { task, provider, prompt };
}

// Never let a key reach the logs, even inside an error body.
export function redact(text: string, env: Env): string {
  let out = text;
  for (const p of PROVIDERS) {
    const k = keyFor(p, env);
    if (k && k.length > 8) out = out.split(k).join("***");
  }
  return out.replace(/\b(sk|xai|pplx|ts)-[A-Za-z0-9_-]{8,}/g, "$1-***");
}

async function call(url: string, key: string, body?: unknown): Promise<any> {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

// Perplexity retired Sonar chat completions (2026-09-27); its Agent API takes
// `input` + `effort` and returns typed `output` items (message, search_results).
export function readAgentOutput(data: any): string {
  const items: any[] = Array.isArray(data?.output) ? data.output : [];
  const text = items
    .filter((i) => i?.type === "message")
    .flatMap((i) => (Array.isArray(i.content) ? i.content : []))
    .filter((c: any) => c?.type === "output_text" && typeof c.text === "string")
    .map((c: any) => c.text as string)
    .join("\n");
  const urls = items
    .filter((i) => i?.type === "search_results")
    .flatMap((i) => (Array.isArray(i.results) ? i.results : []))
    .map((r: any) => r?.url)
    .filter((u: unknown): u is string => typeof u === "string");
  const answer = text || (typeof data?.output_text === "string" ? data.output_text : "");
  const sources = [...new Set(urls)].slice(0, 10);
  return sources.length ? `${answer}\n\nИсточники:\n${sources.map((s) => `- ${s}`).join("\n")}` : answer;
}

// TypeSafe Jev takes { state, questions } and returns typed answers
// (choice, score, noul, box). PROMPT must be that JSON; Claude writes it.
const QUESTION_TYPES = ["choice", "score", "noul", "box"];

export function parseDecision(prompt: string): { state: unknown; questions: Record<string, unknown> } {
  let data: any;
  try {
    data = JSON.parse(prompt);
  } catch {
    throw new Error('decide needs JSON: {"state": "...", "questions": {"id": {"type": "noul", "instructions": "..."}}}');
  }
  const questions = data?.questions;
  if (data?.state === undefined || !questions || typeof questions !== "object" || Array.isArray(questions)) {
    throw new Error("decide needs both state and a questions object");
  }
  const ids = Object.keys(questions);
  if (ids.length === 0 || ids.length > 100) throw new Error("decide needs 1 to 100 questions");
  for (const id of ids) {
    const q = questions[id];
    if (!QUESTION_TYPES.includes(q?.type)) throw new Error(`Question "${id}" type must be one of: ${QUESTION_TYPES.join(", ")}`);
    if (typeof q.instructions !== "string" && typeof q.instructions !== "object") {
      throw new Error(`Question "${id}" needs instructions`);
    }
  }
  return { state: data.state, questions };
}

export async function decide(prompt: string, env: Env): Promise<string> {
  const key = keyFor("typesafe", env);
  if (!key) throw new Error("No key for typesafe");
  const { state, questions } = parseDecision(prompt);
  const data = await call(`${BASE.typesafe}/systemone`, key, { model: modelFor("typesafe", env), state, questions });
  return "```json\n" + JSON.stringify(data?.answers ?? data, null, 2) + "\n```";
}

export async function chat(provider: Exclude<Remote, "typesafe">, prompt: string, env: Env): Promise<string> {
  const key = keyFor(provider, env);
  if (!key) throw new Error(`No key for ${provider}`);
  if (provider === "perplexity") {
    return readAgentOutput(await call(`${BASE.perplexity}/agent`, key, { effort: modelFor("perplexity", env), input: prompt }));
  }
  const data = await call(`${BASE[provider]}/chat/completions`, key, {
    model: modelFor(provider, env),
    messages: [{ role: "user", content: prompt }],
  });
  return data?.choices?.[0]?.message?.content ?? "";
}

// OpenAI retires image models without notice (gpt-image-1 gone by 2026-11), so
// try the configured model first, then newer names, skipping "does not exist".
export const IMAGE_MODELS = ["gpt-image-2", "gpt-image-1.5", "gpt-image-1-mini", "gpt-image-1"];

// A reference picture keeps renders on one design: with it, OpenAI edits from
// that photo (images/edits) instead of drawing from text alone.
export function checkRefUrl(raw: string | undefined): string | undefined {
  const v = raw?.trim();
  if (!v) return undefined;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new Error("image_url is not a valid URL");
  }
  if (u.protocol !== "https:") throw new Error("image_url must be https");
  return u.toString();
}

const MAX_REF_BYTES = 20 * 1024 * 1024;

async function fetchRef(url: string): Promise<Blob> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`image_url HTTP ${res.status}`);
  const type = (res.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
  if (!/^image\/(png|jpeg|webp)$/.test(type)) throw new Error(`image_url is not png/jpeg/webp (${type || "no type"})`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_REF_BYTES) throw new Error("image_url is over 20 MB");
  return new Blob([buf], { type });
}

async function editCall(key: string, model: string, prompt: string, size: string, ref: Blob): Promise<any> {
  const form = new FormData();
  form.set("model", model);
  form.set("prompt", prompt);
  form.set("size", size);
  form.append("image[]", ref, ref.type === "image/png" ? "ref.png" : ref.type === "image/webp" ? "ref.webp" : "ref.jpg");
  const res = await fetch(`${BASE.openai}/images/edits`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(180_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

export async function image(prompt: string, env: Env, refUrl?: string): Promise<Buffer> {
  const key = keyFor("openai", env);
  if (!key) throw new Error("No key for openai");
  const preferred = env.OPENAI_IMAGE_MODEL?.trim();
  const models = preferred ? [preferred, ...IMAGE_MODELS.filter((m) => m !== preferred)] : IMAGE_MODELS;
  const size = env.OPENAI_IMAGE_SIZE?.trim() || "1536x1024";
  const ref = refUrl ? await fetchRef(refUrl) : undefined;
  let lastError: unknown;
  for (const model of models) {
    try {
      const data = ref
        ? await editCall(key, model, prompt, size, ref)
        : await call(`${BASE.openai}/images/generations`, key, { model, prompt, size });
      const b64: string | undefined = data?.data?.[0]?.b64_json;
      if (!b64) throw new Error("OpenAI returned no image");
      console.log(`image model: ${model}${ref ? " (edit from reference)" : ""}`);
      return Buffer.from(b64, "base64");
    } catch (e) {
      lastError = e;
      if (!/does not exist|model_not_found|invalid_value/i.test(String(e))) throw e;
    }
  }
  throw lastError;
}

// Smallest call that proves the key works. OpenAI and xAI list models (free);
// Perplexity has no free endpoint, so it answers one short question.
export async function check(provider: Remote, env: Env): Promise<string> {
  const key = keyFor(provider, env);
  if (!key) return "нет ключа";
  if (provider === "typesafe") {
    const data = await call(`${BASE.typesafe}/systemone`, key, {
      model: modelFor("typesafe", env),
      state: "Bitcoin is a cryptocurrency.",
      questions: { ok: { type: "noul", instructions: "The text is about money" } },
    });
    if (typeof data?.answers?.ok?.noul !== "number") throw new Error("unexpected answer");
    return `работает (${data.model ?? "jev"})`;
  }
  if (provider === "perplexity") {
    const answer = readAgentOutput(
      await call(`${BASE.perplexity}/agent`, key, { effort: "fast", input: "Reply with the single word OK" }),
    );
    if (!answer.trim()) throw new Error("empty answer");
    return "работает (Agent API)";
  }
  const data = await call(`${BASE[provider]}/models`, key);
  const ids: string[] = (data?.data ?? []).map((m: { id: string }) => m.id);
  return `работает, моделей: ${ids.length}`;
}

function report(line: string) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n");
}

async function main() {
  const env = process.env;
  const mode = process.argv[2] ?? "ask";
  if (mode === "check") {
    report("| ИИ | Задачи | Ключ |\n| --- | --- | --- |");
    let failed = 0;
    for (const p of ["perplexity", "grok", "openai", "typesafe"] as const) {
      const tasks = TASKS.filter((t) => route(t) === p).join(", ");
      const status = await check(p, env).catch((e: Error) => {
        failed++;
        return `ошибка: ${redact(e.message, env)}`;
      });
      if (status === "нет ключа") failed++;
      report(`| ${p} | ${tasks} | ${status} |`);
    }
    if (env.XAI_API_KE && !env.XAI_API_KEY) report("\nGrok key is saved as XAI_API_KE; it works, but XAI_API_KEY is the standard name.");
    process.exitCode = failed ? 1 : 0;
    return;
  }

  const { task, provider, prompt } = parseInput(env);
  if (provider === "claude") {
    report("Эту задачу ведёт Claude (управляющий). Другие ИИ не вызывались.");
    return;
  }
  if (provider === "typesafe" || task === "decide") {
    if (provider !== "typesafe") throw new Error("Decisions are made by typesafe");
    const answer = await decide(prompt, env);
    writeFileSync("answer.md", answer);
    report(`### typesafe (${modelFor("typesafe", env)})\n\n${answer}`);
    return;
  }
  if (task === "image") {
    if (provider !== "openai") throw new Error("Images are made by openai");
    writeFileSync("answer.png", await image(prompt, env, checkRefUrl(env.IMAGE_URL)));
    report(`Картинка готова: answer.png (в артефакте запуска).`);
    return;
  }
  const answer = await chat(provider, prompt, env);
  writeFileSync("answer.md", answer);
  report(`### ${provider} (${modelFor(provider, env)})\n\n${answer}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: Error) => {
    console.error(redact(e.message, process.env));
    process.exitCode = 1;
  });
}
