// Dates are plain "YYYY-MM-DD" strings in Berlin time.
export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;

const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const parts = (s) => [Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))];

export const daysInMonth = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
export const addMonths = (month, n) => iso(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1).slice(0, 7);

// First and last day of the day, week (Monday first), month or year around a date, and the neighbours.
export function range(period, date) {
  const [y, m, d] = parts(date);
  if (period === "day") return { from: date, to: date, prev: iso(y, m, d - 1), next: iso(y, m, d + 1) };
  if (period === "week") {
    const monday = d - ((new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7);
    return { from: iso(y, m, monday), to: iso(y, m, monday + 6), prev: iso(y, m, monday - 7), next: iso(y, m, monday + 7) };
  }
  if (period === "year") return { from: `${y}-01-01`, to: `${y}-12-31`, prev: `${y - 1}-01-01`, next: `${y + 1}-01-01` };
  return { from: iso(y, m, 1), to: iso(y, m + 1, 0), prev: iso(y, m - 1, 1), next: iso(y, m + 1, 1) };
}
