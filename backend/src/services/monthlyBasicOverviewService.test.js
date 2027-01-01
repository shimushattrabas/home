import assert from "node:assert/strict";
import test from "node:test";

import {
  getMonthlyBasicOverview,
  getMonthlyBasicOverviewMonthsForMember,
  getPublishedMonthlyOverviewForMember,
  publishMonthlyBasicOverview,
} from "./monthlyBasicOverviewService.js";
import MonthlyBasicOverview from "../models/MonthlyBasicOverview.js";

const makeQuery = (value) => ({
  select() { return this; },
  async lean() { return structuredClone(value); },
});

test("uses total member counted meals for the monthly meal rate", async () => {
  const memberA = "000000000000000000000001";
  const memberB = "000000000000000000000002";

  const UserModel = {
    find() {
      return makeQuery([
        { _id: memberA, memberId: "M-A", name: "Member A", block: "A", room: "1", monthlyRent: 1000 },
        { _id: memberB, memberId: "M-B", name: "Member B", block: "B", room: "2", monthlyRent: 1000 },
      ]);
    },
  };
  const MealRecordModel = {
    find() {
      return makeQuery([
        {
          user: memberA,
          breakfast: { status: "verified", mealCount: 3, riceCount: 1 },
          lunch: { status: "verified", mealCount: 0, riceCount: 0 },
          dinner: { status: "verified", mealCount: 0, riceCount: 0 },
        },
        {
          user: memberB,
          breakfast: { status: "verified", mealCount: 8, riceCount: 2 },
          lunch: { status: "verified", mealCount: 0, riceCount: 0 },
          dinner: { status: "verified", mealCount: 0, riceCount: 0 },
        },
      ]);
    },
  };
  const EmptyQueryModel = {
    find() { return makeQuery([]); },
  };
  const MealExpenseModel = {
    find() {
      return makeQuery([
        { cashAmount: 600, creditAmount: 0 },
        { cashAmount: 400, creditAmount: 0 },
      ]);
    },
  };
  const MealCheckInModel = {
    find() {
      return makeQuery([
        { block: "A", status: "confirmed" },
        { block: "B", status: "confirmed" },
      ]);
    },
  };
  const BillingModel = {
    find() {
      return makeQuery([
        { member: memberA, minimumMealCount: 5 },
        { member: memberB, minimumMealCount: 5 },
      ]);
    },
  };
  const OverviewModel = {
    findOne() { return makeQuery(null); },
  };

  const result = await getMonthlyBasicOverview({
    account: { _id: "000000000000000000000099", role: "admin", isDemo: false },
    now: new Date("2026-12-24T00:00:00.000Z"),
    UserModel,
    MealRecordModel,
    DepositModel: EmptyQueryModel,
    RiceContributionModel: EmptyQueryModel,
    MealExpenseModel,
    MealMarketModel: EmptyQueryModel,
    MealCheckInModel,
    BillingModel,
    OverviewModel,
  });

  assert.equal(result.totalMealCount, 13);
  assert.equal(result.mealRate, 76.92);
  assert.equal(result.members[0].mealCount, 3);
  assert.equal(result.members[0].countedMealCount, 5);
  assert.equal(result.members[1].mealCount, 8);
  assert.equal(result.members[1].countedMealCount, 8);
  assert.equal(result.members[0].minimumMealPayment, 384.6);
  assert.equal(result.members[1].minimumMealPayment, 615.36);
  assert.equal(result.members[0].basicPayment, 1384.6);
  assert.equal(result.members[1].basicPayment, 1615.36);
});

test("uses the selected manager month's role and rejects other assignment months", async () => {
  const emptyModel = { find() { return makeQuery([]); } };
  const AssignmentModel = {
    findOne() {
      return {
        select() {
          return makeQuery({
            managerType: "sub",
            managerTypeByMonth: [
              { month: "2026-12", managerType: "main" },
              { month: "2027-01", managerType: "sub" },
            ],
          });
        },
      };
    },
  };
  const params = {
    account: {
      _id: "000000000000000000000099",
      role: "manager",
      managerType: "sub",
      managerMonths: ["2026-12", "2027-01"],
    },
    now: new Date("2027-01-03T00:00:00.000Z"),
    sourceMonth: "2026-12",
    UserModel: emptyModel,
    MealRecordModel: emptyModel,
    DepositModel: emptyModel,
    RiceContributionModel: emptyModel,
    MealExpenseModel: emptyModel,
    MealMarketModel: emptyModel,
    MealCheckInModel: emptyModel,
    BillingModel: emptyModel,
    OverviewModel: { findOne() { return makeQuery(null); } },
    AssignmentModel,
  };

  const previousMonth = await getMonthlyBasicOverview(params);
  assert.equal(previousMonth.month, "2026-12");

  await assert.rejects(
    getMonthlyBasicOverview({ ...params, sourceMonth: "2027-01" }),
    { statusCode: 403 }
  );
  await assert.rejects(
    getMonthlyBasicOverview({ ...params, sourceMonth: "2026-11" }),
    { statusCode: 403 }
  );
});

test("allows a negative net rice contribution in a publishable monthly overview", async () => {
  const memberId = "000000000000000000000001";
  const modelWith = (value) => ({ find() { return makeQuery(value); } });
  const result = await getMonthlyBasicOverview({
    account: { _id: "000000000000000000000099", role: "admin", isDemo: false },
    sourceMonth: "2026-12",
    UserModel: modelWith([{
      _id: memberId,
      memberId: "M-A",
      name: "Member A",
      block: "A",
      room: "1",
      monthlyRent: 1000,
    }]),
    MealRecordModel: modelWith([]),
    DepositModel: modelWith([]),
    RiceContributionModel: modelWith([{ member: memberId, quantity: -21 }]),
    MealExpenseModel: modelWith([]),
    MealMarketModel: modelWith([]),
    MealCheckInModel: modelWith([
      { block: "A", status: "confirmed" },
      { block: "B", status: "confirmed" },
    ]),
    BillingModel: modelWith([]),
    OverviewModel: { findOne() { return makeQuery(null); } },
  });

  assert.equal(result.canPublish, true);
  assert.equal(result.members[0].riceDeposited, -21);

  const report = new MonthlyBasicOverview({
    month: result.month,
    nextMonth: result.nextMonth,
    isDemo: false,
    published: true,
    mealExpenseTotal: result.mealExpenseTotal,
    totalMealCount: result.totalMealCount,
    mealRate: result.mealRate,
    members: result.members,
  });
  await report.validate();
});

test("lists published payment months and adds next month from the 25th", async () => {
  const OverviewModel = {
    find() {
      return makeQuery([
        { month: "2026-11", nextMonth: "2026-12", publishedAt: new Date("2026-12-01") },
      ]);
    },
  };
  const params = {
    account: { user: { _id: "000000000000000000000001" }, isDemo: false },
    OverviewModel,
  };

  const beforeCutoff = await getMonthlyBasicOverviewMonthsForMember({
    ...params,
    now: new Date("2026-12-24T00:00:00.000Z"),
  });
  assert.deepEqual(beforeCutoff.months.map(({ month, published }) => [month, published]), [
    ["2026-12", true],
  ]);

  const afterCutoff = await getMonthlyBasicOverviewMonthsForMember({
    ...params,
    now: new Date("2026-12-25T00:00:00.000Z"),
  });
  assert.deepEqual(afterCutoff.months.map(({ month, published }) => [month, published]), [
    ["2027-01", false],
    ["2026-12", true],
  ]);
});

test("refreshes a published member overview from the source-month data", async () => {
  const memberId = "000000000000000000000001";
  const published = {
    month: "2026-12",
    nextMonth: "2027-01",
    published: true,
    members: [{ member: memberId, basicPayment: 9999 }],
  };
  const OverviewModel = {
    findOne() { return makeQuery(published); },
  };
  const modelWith = (value) => ({ find() { return makeQuery(value); } });
  const result = await getPublishedMonthlyOverviewForMember({
    account: { user: { _id: memberId }, isDemo: false },
    billingMonth: "2027-01",
    now: new Date("2027-01-03T00:00:00.000Z"),
    OverviewModel,
    UserModel: modelWith([
      { _id: memberId, memberId: "M-A", name: "Member A", block: "A", room: "1", monthlyRent: 1000 },
    ]),
    MealRecordModel: modelWith([{
      user: memberId,
      breakfast: { status: "verified", mealCount: 2, riceCount: 0 },
    }]),
    DepositModel: modelWith([]),
    RiceContributionModel: modelWith([]),
    MealExpenseModel: modelWith([{ cashAmount: 600, creditAmount: 0 }]),
    MealMarketModel: modelWith([]),
    MealCheckInModel: modelWith([]),
    BillingModel: modelWith([{ member: memberId, minimumMealCount: 3 }]),
  });

  assert.equal(result.month, "2027-01");
  assert.equal(result.sourceMonth, "2026-12");
  assert.equal(result.member.mealRate, 200);
  assert.equal(result.member.mealCount, 2);
  assert.equal(result.member.countedMealCount, 3);
  assert.notEqual(result.member.basicPayment, 9999);
});

test("locked published member overview stays on the finalized snapshot", async () => {
  const memberId = "000000000000000000000001";
  const snapshot = { member: memberId, basicPayment: 125, mealRate: 42 };
  const OverviewModel = {
    findOne() {
      return makeQuery({
        month: "2026-12",
        nextMonth: "2027-01",
        published: true,
        lockedAt: new Date("2026-12-28T00:00:00.000Z"),
        members: [snapshot],
      });
    },
  };
  const result = await getPublishedMonthlyOverviewForMember({
    account: { user: { _id: memberId }, isDemo: false },
    billingMonth: "2027-01",
    OverviewModel,
  });
  assert.deepEqual(result.member, snapshot);
});

test("cannot republish a monthly calculation after its manager retires", async () => {
  let attemptedWrite = false;
  const emptyModel = { find() { return makeQuery([]); } };
  const OverviewModel = {
    findOne() {
      return makeQuery({
        published: true,
        lockedAt: new Date("2026-12-28T00:00:00.000Z"),
      });
    },
    findOneAndUpdate() {
      attemptedWrite = true;
      return makeQuery(null);
    },
  };

  await assert.rejects(
    publishMonthlyBasicOverview({
      account: { role: "admin", isDemo: false, _id: "000000000000000000000099" },
      now: new Date("2026-12-28T00:00:00.000Z"),
      UserModel: emptyModel,
      MealRecordModel: emptyModel,
      DepositModel: emptyModel,
      RiceContributionModel: emptyModel,
      MealExpenseModel: emptyModel,
      MealMarketModel: emptyModel,
      MealCheckInModel: emptyModel,
      BillingModel: emptyModel,
      OverviewModel,
    }),
    { statusCode: 409 }
  );
  assert.equal(attemptedWrite, false);
});
