// Compares what would be saved with what is expected.
export function score(c, a, problemList) {
  const r = { line: c.line, problems: problemList };
  // An answer that fails a check is never saved; Danil gets a question instead.
  const kind = problemList.length ? "question" : a.kind;
  r.got = problemList.length ? `stopped: ${problemList.join(", ")}` : kind === "entries"
    ? a.entries.map((x) => `${x.type} ${x.amount_cents / 100} ${x.category} ${x.date}`).join(" + ") : `${kind}: ${a.question ?? a.new_category ?? ""}`;
  r.kind = kind === c.kind;
  if (c.kind !== "entries") {
    r.money = r.kind; r.wronglySaved = kind === "entries";
    return r;
  }
  const left = kind === "entries" ? [...a.entries] : [];
  const pairs = c.entries.map((x) => {
    const i = left.findIndex((y) => y.amount_cents === x.amount_cents && y.type === x.type);
    return [x, i < 0 ? null : left.splice(i, 1)[0]];
  });
  r.money = r.kind && !left.length && pairs.every(([, y]) => y);
  r.category = pairs.every(([x, y]) => y && x.category.includes(y.category));
  r.date = pairs.every(([x, y]) => y && x.date === y.date);
  r.wronglySaved = kind === "entries" && !r.money;
  return r;
}

export function summary(rs) {
  const n = (k) => rs.filter((r) => r[k]).length, of = (k) => rs.filter((r) => k in r).length;
  const catOk = n("category") / of("category") >= 0.9;
  return {
    text: [
      `Amount, type and reaction right: ${n("money")} of ${rs.length} (healthy: all)`,
      `Category right: ${n("category")} of ${of("category")} (healthy: 90%)`,
      `Date right: ${n("date")} of ${of("date")}`,
      `Wrong money that would have been saved: ${n("wronglySaved")} (healthy: 0)`,
    ].join("\n"),
    healthy: n("money") === rs.length && catOk && n("wronglySaved") === 0,
  };
}
