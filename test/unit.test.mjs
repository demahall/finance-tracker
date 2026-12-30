import assert from "node:assert/strict";
import { range, addMonths, daysInMonth } from "../src/dates.mjs";
import { outlook } from "../src/budget.mjs";

assert.deepEqual(range("week", "2027-01-01"), { from: "2026-12-28", to: "2027-01-03", prev: "2026-12-21", next: "2027-01-04" });
assert.equal(range("week", "2027-01-03").from, "2026-12-28", "Sunday belongs to the week before");
assert.equal(range("month", "2027-02-14").to, "2027-02-28");
assert.equal(range("day", "2027-03-01").prev, "2027-02-28");
assert.equal(range("year", "2027-06-06").from, "2027-01-01");
assert.equal(addMonths("2026-12", 1), "2027-01");
assert.equal(daysInMonth("2028-02"), 29);

assert.equal(outlook(40000, 10000, "2027-01-20").level, "ok");
assert.equal(outlook(40000, 32000, "2027-01-30").level, "warning", "80% used");
assert.equal(outlook(40000, 20000, "2027-01-10").level, "warning", "forecast over the limit");
assert.equal(outlook(40000, 20000, "2027-01-03").level, "ok", "no forecast warning in the first week");
assert.equal(outlook(40000, 40001, "2027-01-03").level, "over");
assert.equal(outlook(null, 99999, "2027-01-30").level, "ok");
console.log("All unit tests passed.");
