import assert from "node:assert/strict";
import test from "node:test";

import { getMemberBalance } from "./memberBalanceService.js";

const makeQuery = (value) => ({
  select() { return this; },
  sort() { return this; },
  async lean() { return structuredClone(value); },
});

test("summarizes member deposits, bill installments and remaining dues", async () => {
  const memberId = "000000000000000000000001";
  const reportId = "000000000000000000000002";
  const account = { isDemo: false, user: { _id: memberId } };
  const result = await getMemberBalance({
    account,
    now: new Date("2026-12-28T00:00:00.000Z"),
    DepositModel: {
      find: () => makeQuery([
        { _id: "d2", amount: 40, date: "2026-12-10" },
        { _id: "d1", amount: 60, date: "2026-11-10" },
      ]),
    },
    OverviewModel: {
      find: () => makeQuery([{
        _id: reportId,
        month: "2026-11",
        nextMonth: "2026-12",
        published: true,
        lockedAt: new Date("2026-12-27T00:00:00.000Z"),
        members: [{
          member: memberId,
          basicPayment: 100,
          mealBalance: -12,
          mealRate: 20,
          mealCount: 2,
          minimumMealCount: 3,
          countedMealCount: 3,
          mealCost: 60,
          mealDeposit: 48,
          riceConsumed: 1,
          riceDeposited: 2,
          riceBalance: 1,
          houseRent: 25,
          wifiAmount: 5,
          electricityAmount: 5,
          gasAmount: 0,
          khalaAmount: 5,
          otherAmount: 0,
          feastMealAmount: 0,
        }],
      }]),
    },
    CollectionModel: {
      find: () => makeQuery([
        { _id: "p1", overview: reportId, amount: 30, date: "2026-12-02" },
        { _id: "p2", overview: reportId, amount: 20, date: "2026-12-05" },
      ]),
    },
    UserModel: {},
    MealRecordModel: {},
    RiceContributionModel: {},
    MealExpenseModel: {},
    MealMarketModel: {},
    MealCheckInModel: {},
    BillingModel: {},
  });

  assert.equal(result.summary.totalDeposited, 100);
  assert.equal(result.summary.currentMonthDeposited, 40);
  assert.equal(result.summary.currentMonthDepositCount, 1);
  assert.equal(result.summary.mealBalance, -12);
  assert.equal(result.summary.totalBasicPaymentPaid, 50);
  assert.equal(result.summary.outstandingBasicPayment, 50);
  assert.equal(result.bills[0].payments.length, 2);
  assert.equal(result.bills[0].remaining, 50);
  assert.equal(result.deposits.length, 2);
});

test("keeps a January meal account separate from the December data used by its bill", async () => {
  const memberId = "000000000000000000000001";
  const reportId = "000000000000000000000002";
  const report = {
    _id: reportId,
    month: "2026-12",
    nextMonth: "2027-01",
    published: true,
    lockedAt: new Date("2027-01-01T00:00:00.000Z"),
    members: [{
      member: memberId,
      basicPayment: 100,
      mealDeposit: 1500,
      mealBalance: 1200,
      mealRate: 10,
      mealCount: 30,
      minimumMealCount: 0,
      countedMealCount: 30,
      mealCost: 300,
      riceConsumed: 0,
      riceDeposited: 0,
      riceBalance: 0,
      houseRent: 100,
    }],
  };
  const result = await getMemberBalance({
    account: { isDemo: false, user: { _id: memberId } },
    now: new Date("2027-01-01T06:00:00.000Z"),
    DepositModel: {
      find: () => makeQuery([
        { _id: "dec-deposit", amount: 1500, date: "2026-12-21" },
      ]),
    },
    OverviewModel: {
      find: () => makeQuery([report]),
    },
    CollectionModel: {
      find: () => makeQuery([]),
    },
  });

  assert.equal(result.meta.currentMonth, "2027-01");
  assert.equal(result.summary.currentMonthDeposited, 0);
  assert.deepEqual(result.mealDepositsByMonth, { "2026-12": 1500 });
  assert.equal(result.bills[0].sourceMonth, "2026-12");
  assert.equal(result.bills[0].mealDeposit, 1500);
});

test("requires a linked member profile", async () => {
  await assert.rejects(
    getMemberBalance({ account: { isDemo: false, user: null } }),
    { statusCode: 403 }
  );
});
