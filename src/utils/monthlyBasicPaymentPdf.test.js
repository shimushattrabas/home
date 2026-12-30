import assert from "node:assert/strict";
import test from "node:test";

import { toPdfBasicPaymentWholeUnits } from "./monthlyBasicPaymentPdf.js";

test("ignores PDF basic payment fractions below 30 paisa and rounds 30 paisa or more up", () => {
  assert.equal(toPdfBasicPaymentWholeUnits(123.29), 123);
  assert.equal(toPdfBasicPaymentWholeUnits(123.3), 124);
  assert.equal(toPdfBasicPaymentWholeUnits(123.99), 124);
  assert.equal(toPdfBasicPaymentWholeUnits(123), 123);
});
