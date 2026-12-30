// The life of one typed line: ask the agent, check, show, confirm, save.
import { request } from "./agent.mjs";
import { problems } from "./check.mjs";
import { categoryList } from "./db.mjs";
import { today, isDate } from "./dates.mjs";

const DAILY_CALLS = 80;
const MAX_QUESTIONS = 3;
const now = () => new Date().toISOString();
export class UserError extends Error {}

async function getLine(db, id) {
  const row = await db.prepare("SELECT * FROM lines WHERE id = ?").bind(Number(id) || 0).first();
  if (!row) throw new UserError("This line does not exist.");
  return row;
}

async function callAgent(env, body) {
  const res = await fetch((env.API_URL ?? "https://api.anthropic.com") + "/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${data?.error?.message ?? ""}`);
  let answer = null;
  if (data.stop_reason === "end_turn") try { answer = JSON.parse(data.content.findLast((b) => b.type === "text").text); } catch {}
  return { answer, usage: data.usage };
}

// A category Danil corrected before wins, unless the line itself names a category.
async function remember(db, text, answer, categories) {
  if (categories.some((c) => text.toLowerCase().includes(c.toLowerCase()))) return;
  for (const e of answer.entries) {
    if (e.type !== "expense") continue;
    const m = await db.prepare("SELECT category FROM shop_memory WHERE shop = ?").bind(e.shop.trim().toLowerCase()).first();
    if (m && categories.includes(m.category)) e.category = m.category;
  }
}

// Sends a stored line to the agent. If that fails, the line stays as "waiting".
export async function think(env, id) {
  const db = env.DB, row = await getLine(db, id), history = JSON.parse(row.history);
  const set = (fields) => db.prepare(`UPDATE lines SET ${Object.keys(fields).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
    .bind(...Object.values(fields), row.id).run();
  const { calls } = await db.prepare("INSERT INTO usage (day, calls) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1 RETURNING calls")
    .bind(today()).first();
  if (calls > DAILY_CALLS) return set({ status: "waiting", error: "Daily AI limit reached. Try again tomorrow." });

  const categories = await categoryList(db);
  let answer, usage;
  try {
    ({ answer, usage } = await callAgent(env, request(row.text, today(), categories, history)));
  } catch (e) {
    return set({ status: "waiting", error: `AI not reachable: ${String(e.message).slice(0, 200)}` });
  }
  const answers = history.map((h) => h.answer);
  const found = problems(row.text, answer, today(), categories, answers);
  let status;
  if (found.length) {
    status = "question";
    answer = { kind: "question", entries: [], question: `I am not sure (${found.join(", ")}). What exactly should be saved?`, new_category: null };
  } else if (answer.kind === "entries") {
    await remember(db, [row.text, ...answers].join(" "), answer, categories);
    status = "pending";
  } else {
    status = { question: "question", new_category: "pending", unsupported: "rejected" }[answer.kind];
  }
  if (status === "question" && history.length >= MAX_QUESTIONS) status = "rejected";
  return set({
    status, answer: JSON.stringify(answer), problems: found.join(", ") || null, error: null,
    tokens_in: row.tokens_in + usage.input_tokens, tokens_out: row.tokens_out + usage.output_tokens,
  });
}

export async function newLine(env, text) {
  text = String(text ?? "").trim();
  if (!text || text.length > 300) throw new UserError("Write one short line.");
  // The same line sent twice within seconds is one line.
  const twin = await env.DB.prepare("SELECT id FROM lines WHERE text = ? AND status IN ('new','pending','question') AND created_at > ?")
    .bind(text, new Date(Date.now() - 30000).toISOString()).first();
  if (twin) return twin.id;
  const { id } = await env.DB.prepare("INSERT INTO lines (created_at, text, status) VALUES (?, ?, 'new') RETURNING id").bind(now(), text).first();
  await think(env, id);
  return id;
}

export async function reply(env, id, text) {
  const row = await getLine(env.DB, id);
  text = String(text ?? "").trim();
  if (row.status !== "question" || !text || text.length > 300) throw new UserError("There is no open question for this.");
  const history = [...JSON.parse(row.history), { question: JSON.parse(row.answer).question, answer: text }];
  await env.DB.prepare("UPDATE lines SET history = ?, status = 'new' WHERE id = ?").bind(JSON.stringify(history), row.id).run();
  await think(env, row.id);
}

export async function retry(env, id) {
  const row = await getLine(env.DB, id);
  if (!["waiting", "new"].includes(row.status)) throw new UserError("This line is not waiting.");
  await think(env, row.id);
}


// Danil's confirmation. He may change the fields; they are checked again here.
export async function confirm(env, id, edited) {
  const db = env.DB, row = await getLine(db, id);
  if (row.status !== "pending") return;
  const proposal = JSON.parse(row.answer);
  if (proposal.kind === "new_category") {
    const name = proposal.new_category.trim().slice(0, 40);
    const known = (await categoryList(db)).some((c) => c.toLowerCase() === name.toLowerCase());
    await db.batch([
      ...(known ? [] : [db.prepare("INSERT OR IGNORE INTO categories (name) VALUES (?)").bind(name)]),
      db.prepare("UPDATE lines SET status = 'saved' WHERE id = ?").bind(row.id),
    ]);
    return;
  }
  const categories = await categoryList(db);
  const entries = Array.isArray(edited) && edited.length === proposal.entries.length ? edited : proposal.entries;
  const clean = entries.map((e) => {
    const ok = ["expense", "income"].includes(e.type) && Number.isInteger(e.amount_cents) && e.amount_cents > 0 && e.amount_cents < 1e9
      && isDate(e.date) && e.date <= today() && (e.type === "income" || (e.category !== "Einkommen" && categories.includes(e.category)));
    if (!ok) throw new UserError("Please check amount, category and date (no future date).");
    return { type: e.type, amount_cents: e.amount_cents, shop: String(e.shop ?? "").trim().slice(0, 80),
      category: e.type === "income" ? "Einkommen" : e.category, date: e.date };
  });
  const changed = clean.some((e, i) => ["type", "amount_cents", "category", "date"].some((k) => e[k] !== proposal.entries[i][k]));
  const statements = clean.map((e) => db.prepare(
    `INSERT INTO entries (line_id, type, amount_cents, shop, category, date, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM lines WHERE id = ? AND status = 'pending')`,
  ).bind(row.id, e.type, e.amount_cents, e.shop, e.category, e.date, now(), row.id));
  clean.forEach((e, i) => {
    if (e.type === "expense" && e.shop && e.category !== proposal.entries[i].category)
      statements.push(db.prepare("INSERT INTO shop_memory (shop, category) VALUES (?, ?) ON CONFLICT(shop) DO UPDATE SET category = excluded.category")
        .bind(e.shop.toLowerCase(), e.category));
  });
  statements.push(db.prepare("UPDATE lines SET status = 'saved', corrected = ? WHERE id = ? AND status = 'pending'")
    .bind(changed ? JSON.stringify(clean) : null, row.id));
  await db.batch(statements);
}

export async function discard(env, id) {
  await env.DB.prepare("UPDATE lines SET status = 'discarded' WHERE id = ? AND status != 'saved'").bind(Number(id) || 0).run();
}

export async function removeEntry(env, id) {
  await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(Number(id) || 0).run();
}
