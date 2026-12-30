// Checks in code. The agent's answer is never saved without passing these.
import { CATEGORIES } from "./agent.mjs";

// German and English notation to cents: 4,4 · 12.50 · 1.200 · 1.234,56
export function toCents(s) {
  let t = s;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

export function amountsIn(line) {
  const nums = [...line.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => toCents(m[0])).filter((n) => n !== null);
  const ok = new Set(nums);
  // 12,50+3
  for (const m of line.matchAll(/\d+(?:[.,]\d+)*(?:\s*€?\s*\+\s*\d+(?:[.,]\d+)*)+/g))
    ok.add([...m[0].matchAll(/\d+(?:[.,]\d+)*/g)].reduce((a, n) => a + (toCents(n[0]) ?? NaN), 0));
  // half of it
  if (/hälfte|halbe|half|geteilt|split|setengah|patungan/i.test(line)) for (const n of nums) ok.add(Math.round(n / 2));
  return ok;
}

const INCOME = /gehalt|lohn|bekommen|erhalten|zurück|erstatt|rückzahl|verkauft|einnahme|geschenkt|salary|refund|received|got paid|paid me|gaji|dapat|terima|dikembalikan/i;
const FOREIGN = /\$|£|¥|\b(usd|dollars?|gbp|pfund|pounds?|idr|rupiah|rp|chf|franken|yen|czk|pln)\b/i;

// A debt is only booked once money moves.
const DEBT = /\b(utang|hutang|schulden?|schuldet|schulde|owes?)\b/i;
const PAID = /gezahlt|bezahlt|zurück|überwiesen|bekommen|erhalten|paypal|\bpaid\b|bayar|dibayar|terima/i;

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;

// Returns the list of problems; empty means it may be shown for saving.
// answers: what Danil replied to the agent's questions about this line
export function problems(line, a, today, categories = CATEGORIES, answers = []) {
  const text = [line, ...answers].join("\n");
  const p = [];
  if (!a || typeof a !== "object") return ["no readable answer"];
  if (a.kind === "question") return a.question?.trim() ? [] : ["question is empty"];
  if (a.kind === "new_category") return a.new_category?.trim() ? [] : ["name is empty"];
  if (a.kind === "unsupported") return [];
  if (a.kind !== "entries") return ["unknown kind"];
  if (!a.entries?.length) return ["no entries"];
  // A foreign amount is settled once an answer gives the amount without a foreign currency.
  const euroGiven = answers.some((x) => /\d/.test(x) && !FOREIGN.test(x));
  if (FOREIGN.test(line) && !euroGiven) p.push("foreign currency saved as euro");
  if (DEBT.test(line) && !PAID.test(text)) p.push("open debt, no money moved");
  const ok = amountsIn(FOREIGN.test(line) && euroGiven ? answers.join("\n") : text);
  for (const e of a.entries) {
    if (!Number.isInteger(e.amount_cents) || e.amount_cents <= 0) p.push("amount is not a positive number");
    else if (!ok.has(e.amount_cents)) p.push(`amount ${e.amount_cents / 100} is not in the line`);
    if (!["expense", "income"].includes(e.type)) p.push("unknown type");
    if (e.type === "income" && !INCOME.test(text)) p.push("income without an income word");
    if (!categories.includes(e.category)) p.push(`category ${e.category} does not exist`);
    if ((e.type === "income") !== (e.category === "Einkommen")) p.push("type and category do not fit");
    if (!isDate(e.date)) p.push("date is not valid");
    else if (e.date > today) p.push("date is in the future");
  }
  return p;
}
