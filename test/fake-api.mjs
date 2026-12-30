// Stands in for the Claude API in tests. It is not a model: it answers a few known lines.
import http from "node:http";

const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const entry = (amount_cents, shop, category, type = "expense") => ({ type, amount_cents, shop, category, date: today() });
const reply = (kind, extra = {}) => ({ kind, entries: [], question: null, new_category: null, ...extra });

function answer(messages) {
  const line = JSON.parse(messages[0].content.slice("Line: ".length));
  const last = messages.at(-1).content;
  if (line === "REWE 4,4") return reply("entries", { entries: [entry(440, "REWE", "Lebensmittel")] });
  if (line === "Bäcker 2") return reply("entries", { entries: [entry(200, "Bäcker", "Lebensmittel")] });
  if (line === "rewe") return messages.length === 1 ? reply("question", { question: "Wie viel bei REWE?" })
    : reply("entries", { entries: [entry(Math.round(Number(JSON.parse(last.slice(8)).replace(",", ".")) * 100), "REWE", "Lebensmittel")] });
  if (line === "kino 9") return reply("entries", { entries: [entry(9000, "Kino", "Entertainment")] });
  if (line === "trip Prag") return reply("new_category", { new_category: "Prag" });
  if (line === "<img src=x onerror=alert(1)> 3") return reply("entries", { entries: [entry(300, "<img src=x onerror=alert(1)>", "Sonstiges")] });
  return reply("unsupported");
}

export function fakeApi(port, state = { down: false, calls: 0 }) {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      state.calls++;
      if (state.down) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: "credit balance is too low" } })); }
      const { messages } = JSON.parse(body);
      res.end(JSON.stringify({ stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 20 }, content: [{ type: "text", text: JSON.stringify(answer(messages)) }] }));
    });
  });
  return new Promise((done) => server.listen(port, "127.0.0.1", () => done({ server, state })));
}
