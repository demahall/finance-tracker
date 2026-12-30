// Fixed costs that book themselves, and the monthly limit with its warning.
import { addMonths, daysInMonth, today } from "./dates.mjs";
import { UserError } from "./lines.mjs";

export const FIXED = ["Fixkosten", "Abos"];
const money = (c) => Number.isInteger(c) && c > 0 && c < 1e9;

export async function addRecurring(env, r) {
  const name = String(r.name ?? "").trim().slice(0, 80);
  if (!name || !money(r.cents) || !FIXED.includes(r.category) || !Number.isInteger(r.day) || r.day < 1 || r.day > 31)
    throw new UserError("Please give a name, an amount and a day from 1 to 31.");
  const month = today().slice(0, 7);
  await env.DB.prepare("INSERT INTO recurring (name, amount_cents, category, day, start_month) VALUES (?, ?, ?, ?, ?)")
    .bind(name, r.cents, r.category, r.day, r.thisMonth ? month : addMonths(month, 1)).run();
}

// Stops future bookings. What is already booked stays.
export async function removeRecurring(env, id) {
  await env.DB.prepare("DELETE FROM recurring WHERE id = ?").bind(Number(id) || 0).run();
}

// Books every fixed cost that is due and not booked yet. Safe to call any number of times;
// an entry Danil deleted is not booked again.
export async function bookDue(db, now = today()) {
  const { results } = await db.prepare("SELECT * FROM recurring").all();
  for (const r of results) {
    for (let month = r.start_month; month <= now.slice(0, 7); month = addMonths(month, 1)) {
      const date = `${month}-${String(Math.min(r.day, daysInMonth(month))).padStart(2, "0")}`;
      if (date > now) break;
      await db.batch([
        db.prepare(`INSERT INTO entries (line_id, type, amount_cents, shop, category, date, created_at)
          SELECT 0, 'expense', ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM recurring_booked WHERE recurring_id = ? AND month = ?)`)
          .bind(r.amount_cents, r.name, r.category, date, new Date().toISOString(), r.id, month),
        db.prepare("INSERT OR IGNORE INTO recurring_booked (recurring_id, month) VALUES (?, ?)").bind(r.id, month),
      ]);
    }
  }
}

export async function setLimit(env, cents) {
  if (cents === null) return void (await env.DB.prepare("DELETE FROM settings WHERE key = 'limit'").run());
  if (!money(cents)) throw new UserError("Please give the limit as an amount.");
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('limit', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(String(cents)).run();
}

// The limit counts only what Danil can influence: everything except fixed costs and subscriptions.
export function outlook(limit, spent, now) {
  const day = Number(now.slice(8, 10)), days = daysInMonth(now.slice(0, 7));
  const forecast = Math.round(spent + (spent / day) * (days - day));
  let level = "ok";
  if (limit) {
    if (spent > limit) level = "over";
    // In the first week one bigger purchase would distort the forecast.
    else if (spent >= limit * 0.8 || (day >= 7 && forecast > limit)) level = "warning";
  }
  return { limit, spent, forecast, level, daysLeft: days - day };
}
