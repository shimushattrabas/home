import assert from "node:assert/strict";
import test from "node:test";

import { getPreferredManagerMonth } from "./managerMonthSelection.js";

test("prefers the current assigned manager month", () => {
  assert.equal(
    getPreferredManagerMonth(["2026-12", "2027-01"], new Date("2027-01-01T00:00:00.000Z")),
    "2027-01"
  );
});

test("falls back to the latest assigned month when current month is outside the assignment", () => {
  assert.equal(
    getPreferredManagerMonth(["2026-11", "2026-12"], new Date("2027-01-01T00:00:00.000Z")),
    "2026-12"
  );
});

test("falls back to the first upcoming assigned month", () => {
  assert.equal(
    getPreferredManagerMonth(["2027-02", "2027-03"], new Date("2027-01-31T12:00:00.000Z")),
    "2027-02"
  );
});
