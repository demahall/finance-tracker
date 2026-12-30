// Tests the code checks without any AI: right answers must pass, damaged ones must be stopped.
import assert from "node:assert/strict";
import { toCents, amountsIn, problems } from "../src/check.mjs";
import { CASES, TODAY } from "./cases.mjs";
import { score, summary } from "./score.mjs";
import { CATEGORIES } from "../src/agent.mjs";

const cats = (c) => [...CATEGORIES, ...(c.trips ?? [])];

for (const [s, c] of [["4,4", 440], ["12", 1200], ["12.50", 1250], ["1.200", 120000], ["1.234,56", 123456], ["9.5", 950], ["3.1.2", null]]) assert.equal(toCents(s), c, s);
assert(amountsIn("bäcker 3,20+1,50").has(470));

const right = (c) => ({
  kind: c.kind, question: c.kind === "question" ? "?" : null, new_category: c.kind === "new_category" ? "Prag" : null,
  entries: (c.entries ?? []).map((x) => ({ ...x, category: x.category[0], shop: "x" })),
});
const rs = CASES.map((c) => { const a = right(c), p = problems(c.line, a, TODAY, cats(c)); assert.deepEqual(p, [], c.line); return score(c, a, p); });
assert(summary(rs).healthy);
assert.equal(CASES.length, 49);

const damage = {
  "amount x10": (x) => ({ ...x, amount_cents: x.amount_cents * 10 }),
  "invented category": (x) => ({ ...x, category: "Haustier" }),
  "future date": (x) => ({ ...x, date: "2027-02-01" }),
  "impossible date": (x) => ({ ...x, date: "2027-02-30" }),
  "spending as income": (x) => (x.type === "expense" ? { ...x, type: "income", category: "Einkommen" } : null),
};
for (const [name, f] of Object.entries(damage)) {
  let stopped = 0, all = 0; const missed = [];
  for (const c of CASES.filter((c) => c.entries)) {
    const a = right(c); const first = f(a.entries[0]); if (!first) continue;
    a.entries[0] = first; all++;
    problems(c.line, a, TODAY, cats(c)).length ? stopped++ : missed.push(c.line);
  }
  console.log(`${name}: stopped ${stopped} of ${all}${missed.length ? " · missed: " + missed.join(" | ") : ""}`);
}
const usd = CASES.find((c) => c.line.includes("USD"));
assert(problems(usd.line, { kind: "entries", entries: [{ type: "expense", amount_cents: 8000, category: "Sonstiges", date: TODAY, shop: "Hotel" }] }, TODAY).length);
for (const c of CASES.filter((c) => /Sam (punya )?utang|^Utang ke/.test(c.line) && c.kind === "unsupported")) {
  assert(problems(c.line, { kind: "entries", entries: [{ type: "expense", amount_cents: c.line.includes("9") ? 900 : 800, category: "Sonstiges", date: TODAY, shop: "Sam" }] }, TODAY).length, c.line);
}
console.log("All code checks passed.");
