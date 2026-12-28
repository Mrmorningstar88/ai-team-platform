// Crystal Ball pilot: a simulated audience of Arut's followers rates content blind.
// Step 1 builds personas from real comments. Step 2 shows each item to every persona.
// No real metrics are in this repo: scoring against real numbers happens elsewhere.
import fs from 'node:fs';

const PROVIDER = process.env.CB_PROVIDER || 'grok'; // OpenAI credits ran out 2026-12-27
const KEY = PROVIDER === 'grok' ? (process.env.XAI_API_KEY || process.env.XAI_API_KE) : process.env.OPENAI_API_KEY;
const BASE = PROVIDER === 'grok' ? 'https://api.x.ai/v1' : 'https://api.openai.com/v1';
const MODEL = process.env.CB_MODEL || (PROVIDER === 'grok' ? process.env.XAI_MODEL || 'grok-4.7' : process.env.OPENAI_MODEL || 'gpt-4.1-mini');
const RUNS = Number(process.env.CB_RUNS || 2);
const ONLY = process.env.CB_ONLY || 'all'; // all | reels | threads
if (!KEY) throw new Error(`${PROVIDER} key missing`);

const dir = new URL('./data/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));

async function chat(messages, temperature = 0.9) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages, temperature, response_format: { type: 'json_object' } }),
    });
    if (r.ok) {
      const j = await r.json();
      return JSON.parse(j.choices[0].message.content);
    }
    const t = await r.text();
    console.error(PROVIDER, r.status, t.slice(0, 200));
    if (r.status === 400) throw new Error(t.slice(0, 300));
    await new Promise((s) => setTimeout(s, 3000 * (i + 1)));
  }
  throw new Error(`${PROVIDER} failed`);
}

async function buildPersonas() {
  const comments = read('comments.json');
  const out = await chat([
    { role: 'system', content: 'You design audience simulations. Answer in JSON.' },
    {
      role: 'user',
      content: `Ниже ${comments.length} реальных комментариев подписчиков Арута Назаряна (Instagram @arutmain, ~3.8 млн, бывший медийный трейдер и блогер, СНГ, сильнее всего Казахстан). Собери 40 персон, которые вместе отражают его реальную аудиторию по долям: фанаты, тролли (шутки про его прошлое), новички в крипте, трейдеры, люди за халявой по ключевому слову, скептики и т.д. Персоны должны быть общими, не привязанными к конкретному ролику. Для каждой: id, name, age, city, segment, weight (доля аудитории, сумма 1), why_follows, triggers_like, triggers_skip, comment_style.\nФормат: {"personas":[...]}\n\nКомментарии:\n${comments.map((c) => '- ' + c.replace(/\s+/g, ' ').slice(0, 200)).join('\n')}`,
    },
  ], 0.4);
  return out.personas;
}

function itemText(kind, it) {
  if (kind === 'reel') return `РИЛС Instagram. Подпись: ${it.caption || '(нет)'}\nРечь первых 90 секунд: ${it.transcript_first_90s}`;
  return `ПОСТ в Threads (текст, без картинки):\n${it.text}`;
}

async function react(personas, kind, it) {
  const out = await chat([
    { role: 'system', content: 'Ты симулятор живой ленты. Отыгрывай каждую персону честно, включая равнодушие: большинство людей пролистывают. Answer in JSON.' },
    {
      role: 'user',
      content: `Персоны:\n${JSON.stringify(personas.map(({ id, segment, age, city, why_follows, triggers_like, triggers_skip }) => ({ id, segment, age, city, why_follows, triggers_like, triggers_skip })))}\n\nКаждая персона листает ленту и видит это:\n${itemText(kind, it)}\n\nДля каждой персоны верни: id, stop (0..1 вероятность остановиться), finish (0..1 досмотреть/дочитать), like (0..1), comment (0..1), share (0..1 переслать другу), text (что напишет в комментарии, коротко, или пусто).\nФормат: {"r":[...]}`,
    },
  ]);
  return out.r;
}

function score(personas, rs) {
  const w = Object.fromEntries(personas.map((p) => [p.id, Number(p.weight) || 1 / personas.length]));
  const agg = { stop: 0, finish: 0, like: 0, comment: 0, share: 0 };
  let W = 0;
  for (const r of rs) {
    const k = w[r.id] ?? 1 / personas.length;
    W += k;
    for (const m of Object.keys(agg)) agg[m] += k * (Number(r[m]) || 0);
  }
  for (const m of Object.keys(agg)) agg[m] = +(agg[m] / (W || 1)).toFixed(4);
  agg.index = +(agg.stop * agg.finish + 2 * agg.share + agg.comment + 0.5 * agg.like).toFixed(4);
  return agg;
}

async function pool(items, n, fn) {
  const res = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; res[k] = await fn(items[k], k); }
  }));
  return res;
}

const personas = await buildPersonas();
console.log('personas', personas.length);
const jobs = [];
if (ONLY !== 'threads') for (const it of read('reels.json')) jobs.push(['reel', it]);
if (ONLY !== 'reels') for (const it of read('threads.json')) jobs.push(['thread', it]);
const results = await pool(jobs, 6, async ([kind, it]) => {
  const runs = [];
  const quotes = [];
  for (let r = 0; r < RUNS; r++) {
    const rs = await react(personas, kind, it);
    runs.push(score(personas, rs));
    quotes.push(...rs.filter((x) => x.text).slice(0, 4).map((x) => x.text));
  }
  const avg = {};
  for (const m of Object.keys(runs[0])) avg[m] = +(runs.reduce((s, x) => s + x[m], 0) / runs.length).toFixed(4);
  console.log(kind, it.id, avg.index);
  return { kind, id: it.id, ...avg, runs: runs.map((x) => x.index), quotes: quotes.slice(0, 6) };
});
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/predictions.json', JSON.stringify({ model: MODEL, runs: RUNS, personas, results }, null, 1));
console.log('done', results.length);
