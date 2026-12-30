// Runs the real Worker and a local database; only the AI is a stand-in.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeApi } from "./fake-api.mjs";

const API = 8931, APP = 8932, BASE = `http://127.0.0.1:${APP}`, PASSWORD = "test-password-123";
const { server, state: ai } = await fakeApi(API);
const env = { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
for (const k of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) delete env[k];
const wrangler = spawn("npx", ["wrangler", "dev", "--port", String(APP), "--ip", "127.0.0.1", "--persist-to", mkdtempSync(join(tmpdir(), "ft-")),
  "--var", `APP_PASSWORD:${PASSWORD}`, "--var", "ANTHROPIC_API_KEY:test", "--var", `API_URL:http://127.0.0.1:${API}`], { env, detached: true, stdio: "ignore" });

let cookie = "";
async function call(name, body, headers = {}) {
  const res = await fetch(`${BASE}/api/${name}`, body
    ? { method: "POST", headers: { "content-type": "application/json", cookie, ...headers }, body: JSON.stringify(body) }
    : { headers: { cookie } });
  return { status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie") };
}
const send = async (text) => (await call("line", { text })).data;

try {
  for (let i = 0; ; i++) {
    try { await fetch(BASE); break; } catch { assert(i < 60, "wrangler dev did not start"); await new Promise((r) => setTimeout(r, 500)); }
  }
  assert.equal((await call("state")).status, 401, "no login, no data");
  assert.equal((await call("line", { text: "REWE 4,4" })).status, 401);
  assert.equal((await call("login", { password: "wrong" })).status, 401);
  const ok = await call("login", { password: PASSWORD });
  assert.equal(ok.status, 200);
  cookie = ok.cookie.split(";")[0];
  assert.equal((await call("line", { text: "REWE 4,4" }, { origin: "https://evil.example" })).status, 403, "other site blocked");

  // clear line: shown first, saved only after confirm, once
  let s = await send("REWE 4,4");
  assert.equal(s.spent, 0);
  const first = s.open[0];
  assert.equal(first.kind, "entries");
  await call("confirm", { id: first.id }); s = (await call("confirm", { id: first.id })).data;
  assert.equal(s.spent, 440); assert.equal(s.entries.length, 1); assert.equal(s.open.length, 0);

  // question and answer
  s = await send("rewe");
  assert.equal(s.open[0].status, "question");
  s = (await call("answer", { id: s.open[0].id, text: "12,30" })).data;
  assert.equal(s.open[0].entries[0].amount_cents, 1230);
  s = (await call("confirm", { id: s.open[0].id })).data;
  assert.equal(s.spent, 1670);

  // wrong amount from the AI is stopped by the code check
  s = await send("kino 9");
  assert.equal(s.open[0].status, "question"); assert.match(s.open[0].question, /not in the line/);
  s = (await call("discard", { id: s.open[0].id })).data;

  // correction is remembered for the shop
  s = await send("Bäcker 2");
  const bad = await call("confirm", { id: s.open[0].id, entries: [{ ...s.open[0].entries[0], amount_cents: -5 }] });
  assert.equal(bad.status, 400);
  await call("confirm", { id: s.open[0].id, entries: [{ ...s.open[0].entries[0], category: "Auswärts essen" }] });
  s = await send("Bäcker 2");
  assert.equal(s.open[0].entries[0].category, "Auswärts essen");
  assert.equal(s.open[0].entries[0].duplicate, true);
  await call("discard", { id: s.open[0].id });

  // new category
  s = await send("trip Prag");
  s = (await call("confirm", { id: s.open[0].id })).data;
  assert(s.categories.includes("Prag"));

  // AI down: the line is kept and can be sent again
  ai.down = true;
  s = await send("Bäcker 2 ");
  s = await send("<img src=x onerror=alert(1)> 3");
  assert.equal(s.open[0].status, "waiting"); assert.match(s.open[0].error, /credit balance/);
  ai.down = false;
  s = (await call("retry", { id: s.open[0].id })).data;
  assert.equal(s.open[0].status, "pending");

  // delete
  const before = s.entries.length;
  s = (await call("delete", { entry_id: s.entries[0].id })).data;
  assert.equal(s.entries.length, before - 1);

  // fixed costs book themselves once, and stay deleted
  const spentBefore = s.spent, variable = s.budget.spent;
  s = (await call("recurring", { name: "Spotify", cents: 1099, category: "Abos", day: 1, thisMonth: true })).data;
  s = (await call("state")).data; s = (await call("state")).data;
  assert.equal(s.entries.filter((e) => e.shop === "Spotify").length, 1);
  assert.equal(s.spent, spentBefore + 1099);
  assert.equal(s.budget.spent, variable, "fixed costs do not count for the limit");
  s = (await call("delete", { entry_id: s.entries.find((e) => e.shop === "Spotify").id })).data;
  s = (await call("state")).data;
  assert.equal(s.spent, spentBefore, "a deleted booking does not come back");
  s = (await call("recurring", { name: "REWE", cents: 500, category: "Abos", day: 1, thisMonth: false })).data;
  assert.equal(s.spent, spentBefore, "starts next month");
  s = await send("REWE 4,4");
  assert.equal(s.open[0].entries[0].bookedAs, "REWE");
  await call("discard", { id: s.open[0].id });
  assert.equal((await call("recurring", { name: "x", cents: 100, category: "Hobby", day: 1 })).status, 400);
  for (const r of s.recurring) s = (await call("recurring-delete", { id: r.id })).data;
  assert.equal(s.recurring.length, 0);

  // limit and periods
  s = (await call("limit", { cents: 100 })).data;
  assert.equal(s.budget.level, "over");
  s = (await call("limit", { cents: null })).data;
  assert.equal(s.budget.limit, null);
  for (const period of ["day", "week", "year"]) {
    const p = (await call(`state?period=${period}`)).data;
    assert.equal(p.period, period); assert.equal(p.spent, s.spent);
  }
  const old = (await call("state?period=month&date=2020-01-15")).data;
  assert.equal(old.spent, 0); assert.equal(old.months.length, 12);
  assert.equal(old.months.at(-1).spent, s.spent);
  s = (await call("state?period=nonsense&date=<x>")).data;
  assert.equal(s.period, "month");

  // lock after wrong passwords
  let status;
  for (let i = 0; i < 7; i++) status = (await call("login", { password: "wrong" })).status;
  assert.equal(status, 429);
  console.log("All app tests passed.");
} finally {
  process.kill(-wrangler.pid);
  server.close();
}
