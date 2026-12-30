import page from "./page.html";
import { setup } from "./db.mjs";
import { configured, loggedIn, login, logoutCookie } from "./auth.mjs";
import { newLine, reply, retry, confirm, discard, removeEntry, UserError } from "./lines.mjs";
import { addRecurring, removeRecurring, setLimit } from "./budget.mjs";
import { state } from "./state.mjs";

const ACTIONS = {
  line: (env, b) => newLine(env, b.text),
  answer: (env, b) => reply(env, b.id, b.text),
  retry: (env, b) => retry(env, b.id),
  confirm: (env, b) => confirm(env, b.id, b.entries),
  discard: (env, b) => discard(env, b.id),
  delete: (env, b) => removeEntry(env, b.entry_id),
  recurring: (env, b) => addRecurring(env, b),
  "recurring-delete": (env, b) => removeRecurring(env, b.id),
  limit: (env, b) => setLimit(env, b.cents),
};

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/") {
      const nonce = crypto.randomUUID();
      return new Response(page.replaceAll("__NONCE__", nonce), { headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      } });
    }
    if (!url.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
    if (!configured(env)) return json({ error: "Set the two secrets APP_PASSWORD (12 characters or more) and ANTHROPIC_API_KEY in Cloudflare." }, 503);
    await setup(env.DB);

    const name = url.pathname.slice(5);
    let body = {};
    if (request.method === "POST") {
      const origin = request.headers.get("origin");
      if ((origin && origin !== url.origin) || !request.headers.get("content-type")?.startsWith("application/json"))
        return json({ error: "Not allowed." }, 403);
      body = (await request.json().catch(() => null)) ?? {};
    }
    if (name === "login" && request.method === "POST") {
      const r = await login(request, env, body.password);
      if (r.status === 200) return json({}, 200, { "set-cookie": r.cookie });
      return json({ error: r.status === 429 ? "Too many tries. Wait 15 minutes." : "Wrong password." }, r.status);
    }
    if (!(await loggedIn(request, env))) return json({ error: "Please log in." }, 401);
    try {
      if (name === "state" && request.method === "GET") return json(await state(env, url.searchParams));
      if (name === "logout" && request.method === "POST") return json({}, 200, { "set-cookie": logoutCookie });
      if (request.method !== "POST" || !Object.hasOwn(ACTIONS, name)) return json({ error: "Not found." }, 404);
      await ACTIONS[name](env, body);
      return json(await state(env, url.searchParams));
    } catch (e) {
      if (e instanceof UserError) return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: "Something went wrong. Nothing new was saved." }, 500);
    }
  },
};
