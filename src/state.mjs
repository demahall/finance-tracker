// Everything the page shows for one period.
import { categoryList } from "./db.mjs";
import { CATEGORIES } from "./agent.mjs";
import { today, isDate, range, addMonths } from "./dates.mjs";
import { FIXED, bookDue, outlook } from "./budget.mjs";

const PERIODS = ["day", "week", "month", "year"];
const fixedList = FIXED.map((c) => `'${c}'`).join(", ");

export async function state(env, query = new URLSearchParams()) {
  const db = env.DB, now = today(), month = now.slice(0, 7);
  await bookDue(db, now);
  const period = PERIODS.includes(query.get("period")) ? query.get("period") : "month";
  const date = isDate(query.get("date") ?? "") ? query.get("date") : now;
  const r = range(period, date);
  const firstMonth = addMonths(month, -11);

  const [byCategory, entries, months, variable, open, recurring, limit] = await db.batch([
    db.prepare("SELECT type, category, SUM(amount_cents) AS cents FROM entries WHERE date BETWEEN ? AND ? GROUP BY type, category ORDER BY cents DESC").bind(r.from, r.to),
    db.prepare("SELECT id, type, amount_cents, shop, category, date FROM entries WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC LIMIT 200").bind(r.from, r.to),
    db.prepare("SELECT substr(date, 1, 7) AS month, type, SUM(amount_cents) AS cents FROM entries WHERE date >= ? GROUP BY month, type").bind(firstMonth + "-01"),
    db.prepare(`SELECT SUM(amount_cents) AS cents FROM entries WHERE type = 'expense' AND substr(date, 1, 7) = ? AND category NOT IN (${fixedList})`).bind(month),
    db.prepare(`SELECT id, text, status, answer, error FROM lines WHERE status IN ('new','question','pending','waiting')
       OR (status = 'rejected' AND created_at > ?) ORDER BY id DESC LIMIT 20`).bind(new Date(Date.now() - 10 * 60000).toISOString()),
    db.prepare("SELECT id, name, amount_cents, category, day, start_month FROM recurring ORDER BY category, name"),
    db.prepare("SELECT value FROM settings WHERE key = 'limit'"),
  ]);
  const rows = byCategory.results;
  const total = (type) => rows.filter((x) => x.type === type).reduce((a, x) => a + x.cents, 0);
  const sumOf = (m, type) => months.results.find((x) => x.month === m && x.type === type)?.cents ?? 0;
  const categories = await categoryList(db);

  // Has this already been booked by itself? Then saving it again would count it twice.
  const bookedAs = (e) => recurring.results.find((x) => x.name.toLowerCase() === e.shop.toLowerCase()
    || (FIXED.includes(e.category) && x.amount_cents === e.amount_cents))?.name ?? null;
  const known = async (e) => !!(await db.prepare("SELECT 1 FROM entries WHERE amount_cents = ? AND lower(shop) = ? AND date = ?")
    .bind(e.amount_cents, e.shop.toLowerCase(), e.date).first());

  return {
    today: now, period, date, ...r,
    spent: total("expense"), income: total("income"),
    // Categories made by chat are trips and count as Travelling.
    byCategory: rows.filter((x) => x.type === "expense").map((x) => ({ category: x.category, cents: x.cents, trip: !CATEGORIES.includes(x.category) })),
    months: Array.from({ length: 12 }, (_, i) => addMonths(firstMonth, i)).map((m) => ({ month: m, spent: sumOf(m, "expense"), income: sumOf(m, "income") })),
    budget: outlook(limit.results[0] ? Number(limit.results[0].value) : null, variable.results[0]?.cents ?? 0, now),
    recurring: recurring.results, categories, entries: entries.results,
    open: await Promise.all(open.results.map(async (l) => {
      const a = l.answer ? JSON.parse(l.answer) : null;
      return {
        id: l.id, text: l.text, status: l.status, error: l.error, kind: a?.kind ?? null, question: a?.question ?? null,
        new_category: a?.new_category ?? null,
        entries: await Promise.all((a?.entries ?? []).map(async (e) => ({ ...e, duplicate: await known(e), bookedAs: bookedAs(e) }))),
      };
    })),
  };
}
