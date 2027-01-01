import assert from "node:assert/strict";
import test from "node:test";

import {
  getMealCheckInDetails,
  getPendingMealCheckIns,
  updateMealCheckIn,
} from "./mealCheckInService.js";

const ACCOUNT_ID = "000000000000000000000001";

const makeQuery = (getValue) => ({
  sort() { return this; },
  async lean() { return getValue(); },
});

const account = {
  _id: ACCOUNT_ID,
  role: "manager",
  managerAssignmentStatus: "active",
  managerMonths: ["2026-12", "2027-01"],
  managedBlocks: ["A"],
  isDemo: false,
};

const checkIn = (date) => ({
  _id: `${date}-check-in`,
  date,
  mealSlot: "dinner",
  block: "A",
  activityType: "meal",
  status: "pending",
  entries: [],
});

test("lists pending check-ins only for the selected assigned month", async () => {
  let queriedFilter;
  const CheckInModel = {
    find(filter) {
      queriedFilter = filter;
      return makeQuery(() => [
        checkIn("2026-12-31"),
        checkIn("2027-01-01"),
      ].filter((entry) => (
        entry.status === filter.status &&
        filter.block.$in.includes(entry.block) &&
        entry.date >= filter.date.$gte &&
        entry.date <= filter.date.$lte
      )));
    },
  };

  const result = await getPendingMealCheckIns({
    account,
    managerMonth: "2026-12",
    now: new Date("2027-01-15T10:00:00.000Z"),
    CheckInModel,
  });

  assert.equal(queriedFilter.date.$gte, "2026-12-01");
  assert.equal(queriedFilter.date.$lte, "2026-12-31");
  assert.deepEqual(result.map((entry) => entry.date), ["2026-12-31"]);
});

test("rejects check-in requests for months outside the manager assignment", async () => {
  await assert.rejects(
    getPendingMealCheckIns({
      account,
      managerMonth: "2027-02",
      CheckInModel: { find() { throw new Error("should not query"); } },
    }),
    { statusCode: 403 }
  );
});

test("closed manager months stay readable but cannot be edited", async () => {
  const closedAccount = {
    ...account,
    managerClosedMonths: ["2026-12"],
  };
  const storedCheckIn = checkIn("2026-12-31");
  storedCheckIn._id = "000000000000000000000001";
  storedCheckIn.updatedAt = new Date("2026-12-31T12:00:00.000Z");
  const CheckInModel = {
    findOne() { return storedCheckIn; },
  };

  const details = await getMealCheckInDetails({
    account: closedAccount,
    id: storedCheckIn._id,
    managerMonth: "2026-12",
    CheckInModel,
    UserModel: { find() { return makeQuery(() => []); } },
  });
  assert.equal(details.date, "2026-12-31");

  await assert.rejects(
    updateMealCheckIn({
      account: closedAccount,
      id: storedCheckIn._id,
      managerMonth: "2026-12",
      entries: [],
      CheckInModel,
    }),
    { statusCode: 409 }
  );
});
