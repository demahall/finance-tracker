import { CATEGORIES } from "./agent.mjs";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS lines (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, text TEXT NOT NULL,
     history TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, answer TEXT, problems TEXT, corrected TEXT,
     error TEXT, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL, type TEXT NOT NULL,
     amount_cents INTEGER NOT NULL, shop TEXT NOT NULL, category TEXT NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS categories (name TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS shop_memory (shop TEXT PRIMARY KEY, category TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, calls INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS logins (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS recurring (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, amount_cents INTEGER NOT NULL,
     category TEXT NOT NULL, day INTEGER NOT NULL, start_month TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS recurring_booked (recurring_id INTEGER NOT NULL, month TEXT NOT NULL, PRIMARY KEY (recurring_id, month))`,
];

export async function setup(db) {
  await db.batch(TABLES.map((sql) => db.prepare(sql)));
}

export async function categoryList(db) {
  const { results } = await db.prepare("SELECT name FROM categories ORDER BY rowid").all();
  return [...CATEGORIES, ...results.map((r) => r.name)];
}
