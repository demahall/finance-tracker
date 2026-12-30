// One user, one password (a Cloudflare secret), a signed cookie, and a lock after wrong tries.
const enc = new TextEncoder();
const DAYS = 30;

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(value)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The API key is part of the signing secret, so a stolen cookie cannot be used to guess the password.
const signingSecret = (env) => `${env.APP_PASSWORD}|${env.ANTHROPIC_API_KEY}`;
export const configured = (env) => (env.APP_PASSWORD?.length ?? 0) >= 12 && !!env.ANTHROPIC_API_KEY;

export async function loggedIn(request, env) {
  const m = /(?:^|; )s=(\d+)\.([0-9a-f]+)/.exec(request.headers.get("cookie") ?? "");
  if (!m || Number(m[1]) < Date.now()) return false;
  return same(m[2], await hmac(signingSecret(env), m[1]));
}

export async function login(request, env, password) {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const since = Date.now() - 15 * 60 * 1000;
  // Count the try before checking it, so parallel tries cannot slip past the limit.
  await env.DB.prepare("INSERT INTO logins (ip, at) VALUES (?, ?)").bind(ip, Date.now()).run();
  const n = await env.DB.prepare("SELECT SUM(ip = ?) AS mine, COUNT(*) AS total FROM logins WHERE at > ?").bind(ip, since).first();
  if (n.mine > 5 || n.total > 50) return { status: 429 };
  const [given, wanted] = await Promise.all([hmac("pw", String(password)), hmac("pw", env.APP_PASSWORD)]);
  if (!same(given, wanted)) return { status: 401 };
  await env.DB.prepare("DELETE FROM logins WHERE ip = ? OR at <= ?").bind(ip, since).run();
  const until = String(Date.now() + DAYS * 864e5);
  return { status: 200, cookie: `s=${until}.${await hmac(signingSecret(env), until)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DAYS * 86400}` };
}

export const logoutCookie = "s=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0";
