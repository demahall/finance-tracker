// Runs all test lines through the real model. Usage: ANTHROPIC_API_KEY=… node run.mjs
import { writeFileSync } from "node:fs";
import { request, MODEL } from "./agent.mjs";
import { problems } from "./check.mjs";
import { CASES, TODAY } from "./cases.mjs";
import { score, summary } from "./score.mjs";

const key = process.env.ANTHROPIC_API_KEY;
if (!key) { console.error("ANTHROPIC_API_KEY is missing."); process.exit(1); }
const url = (process.env.API_URL ?? "https://api.anthropic.com") + "/v1/messages";

async function call(line, attempt = 1) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(request(line, TODAY)),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((r) => setTimeout(r, 2000 * attempt));
    return call(line, attempt + 1);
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
  const { answer, usage } = await call(c.line);
  tin += usage.input_tokens; tout += usage.output_tokens;
  const r = score(c, answer, problems(c.line, answer, TODAY));
  results.push({ ...r, answer });
  const bad = ["money", "category", "date"].filter((k) => r[k] === false);
  console.log(`${bad.length ? "✗ " + bad.join(",") : "✓"}  ${c.line}  →  ${r.got}`);
}
const s = summary(results);
const usd = (tin * 0.1 + tout * 0.5) / 1e6; // Haiku 5.5 prices, 29-12-2026
console.log(`\n${s.text}\nCost of this run: $${usd.toFixed(4)} · per line $${(usd / CASES.length).toFixed(5)}\nResult: ${s.healthy ? "HEALTHY" : "NOT HEALTHY"}`);
writeFileSync(new URL("./last-result.json", import.meta.url), JSON.stringify({ model: MODEL, at: new Date().toISOString(), usd, healthy: s.healthy, results }, null, 1));
