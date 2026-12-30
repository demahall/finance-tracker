// Runs all test lines through the real model. Usage: node run.mjs, it asks for the API key.
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { request, MODEL, CATEGORIES } from "../src/agent.mjs";
import { problems } from "../src/check.mjs";
import { CASES, TODAY } from "./cases.mjs";
import { score, summary } from "./score.mjs";

// Asks for the key without showing it, so it lands in no file and no shell history.
function askKey() {
  if (!process.stdin.isTTY) { console.error("ANTHROPIC_API_KEY is missing."); process.exit(1); }
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: new Writable({ write: (_c, _e, cb) => cb() }), terminal: true });
    process.stdout.write("Paste your API key (it stays invisible) and press Enter: ");
    rl.question("", (k) => { rl.close(); process.stdout.write("\n\n"); done(k.trim()); });
  });
}
const key = process.env.ANTHROPIC_API_KEY || (await askKey());
const url = (process.env.API_URL ?? "https://api.anthropic.com") + "/v1/messages";

async function call(line, categories, attempt = 1) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(request(line, TODAY, categories)),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((r) => setTimeout(r, 2000 * attempt));
    return call(line, categories, attempt + 1);
  }
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status}: ${body?.error?.message}`);
  let answer = null;
  if (body.stop_reason === "end_turn") try { answer = JSON.parse(body.content.findLast((b) => b.type === "text").text); } catch {}
  return { answer, usage: body.usage };
}

const results = [];
let tin = 0, tout = 0;
for (const c of CASES) {
  const categories = [...CATEGORIES, ...(c.trips ?? [])];
  const { answer, usage } = await call(c.line, categories);
  tin += usage.input_tokens; tout += usage.output_tokens;
  const r = score(c, answer, problems(c.line, answer, TODAY, categories));
  results.push({ ...r, answer });
  const bad = ["money", "category", "date"].filter((k) => r[k] === false);
  console.log(`${bad.length ? "✗ " + bad.join(",") : "✓"}  ${c.line}  →  ${r.got}`);
}
const s = summary(results);
const usd = (tin * 0.1 + tout * 0.5) / 1e6; // Haiku 5.5 prices, 29-12-2026
console.log(`\n${s.text}\nCost of this run: $${usd.toFixed(4)} · per line $${(usd / CASES.length).toFixed(5)}\nResult: ${s.healthy ? "HEALTHY" : "NOT HEALTHY"}`);
writeFileSync(new URL("./last-result.json", import.meta.url), JSON.stringify({ model: MODEL, at: new Date().toISOString(), usd, healthy: s.healthy, results }, null, 1));
