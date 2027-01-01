import assert from "node:assert/strict";
import test from "node:test";

import {
  getManagerMonthlyRoadmap,
  retireManagerForMonth,
} from "./managerMonthlyRoadmapService.js";

const ACCOUNT_ID = "000000000000000000000001";
const OTHER_ACCOUNT_ID = "000000000000000000000002";
const ASSIGNMENT_ID = "000000000000000000000010";
const REPORT_ID = "000000000000000000000020";
const MEMBER_A = "0000000000000000000000a1";
const MEMBER_B = "0000000000000000000000b1";
const NOW = new Date("2026-12-28T00:00:00.000Z");

const makeQuery = (getValue) => {
  const query = {
    select() { return this; },
    sort() { return this; },
    session() { return this; },
    async lean() { return structuredClone(getValue()); },
  };
  return query;
};

const createModels = ({
  allPaymentsCollected = true,
  completeBilling = true,
  creditExpenses = [],
  creditMarkets = [],
  creditPayments = [],
} = {}) => {
  const state = {
    account: { _id: ACCOUNT_ID, role: "manager", managedBlocks: ["A"] },
    assignment: {
      _id: ASSIGNMENT_ID,
      account: ACCOUNT_ID,
      startMonth: "2026-12",
      endMonth: null,
      block: "A",
      managerType: "main",
      managerTypeByMonth: [],
      activatedAt: new Date("2026-12-01T00:00:00.000Z"),
      settledAt: null,
      closedMonths: [],
    },
    report: {
      _id: REPORT_ID,
      month: "2026-12",
      nextMonth: "2027-01",
      published: true,
      publishedBy: ACCOUNT_ID,
      lockedAt: null,
      isDemo: false,
      members: [
        { member: MEMBER_A, block: "A", basicPayment: 100 },
        { member: MEMBER_B, block: "B", basicPayment: 80 },
      ],
    },
    creditExpenses,
    creditMarkets,
    creditPayments,
  };
  const AccountModel = {
    async updateOne(filter, update) {
      if (filter._id !== ACCOUNT_ID || !state.account) return { matchedCount: 0 };
      Object.assign(state.account, update.$set);
      return { matchedCount: 1 };
    },
    findById() {
      return makeQuery(() => null);
    },
  };
  const AssignmentModel = {
    find(filter) {
      return makeQuery(() => (
        state.assignment &&
        state.assignment.settledAt == null &&
        state.assignment.block === filter.block &&
        state.assignment.startMonth <= filter.startMonth.$lte
          ? [state.assignment]
          : []
      ));
    },
    findOne(filter) {
      return makeQuery(() => {
        if (filter.account) {
          return state.assignment && state.assignment.settledAt == null &&
            state.assignment.account === filter.account
            ? state.assignment
            : null;
        }
        return null;
      });
    },
    async updateOne(filter, update) {
      if (filter._id !== ASSIGNMENT_ID || state.assignment?.settledAt != null) {
        return { matchedCount: 0 };
      }
      if (update.$set) Object.assign(state.assignment, update.$set);
      if (update.$push?.closedMonths) state.assignment.closedMonths.push(update.$push.closedMonths);
      return { matchedCount: 1 };
    },
  };
  const OverviewModel = {
    findOne(filter) {
      return makeQuery(() => (
        filter.month === state.report.month && filter.isDemo === false
          ? state.report
          : null
      ));
    },
    async updateOne(filter, update) {
      if (
        filter._id !== REPORT_ID ||
        filter.publishedBy !== ACCOUNT_ID ||
        (filter.lockedAt === null && state.report.lockedAt !== null)
      ) return { matchedCount: 0 };
      Object.assign(state.report, update.$set);
      return { matchedCount: 1 };
    },
  };
  const UserModel = {
    find() {
      return makeQuery(() => [{ _id: MEMBER_A }, { _id: MEMBER_B }]);
    },
  };
  const BillingModel = {
    find() {
      return makeQuery(() => (
        completeBilling
          ? [{ member: MEMBER_A }, { member: MEMBER_B }]
          : [{ member: MEMBER_A }]
      ));
    },
  };
  const CollectionModel = {
    find() {
      return makeQuery(() => (
        allPaymentsCollected
          ? [{ member: MEMBER_A, amount: 100 }, { member: MEMBER_B, amount: 80 }]
          : [{ member: MEMBER_A, amount: 100 }]
      ));
    },
  };
  const ExpenseModel = {
    find() {
      return makeQuery(() => state.creditExpenses);
    },
  };
  const MarketModel = {
    find() {
      return makeQuery(() => state.creditMarkets);
    },
  };
  const CreditPaymentModel = {
    find() {
      return makeQuery(() => state.creditPayments);
    },
  };
  const emptyListModel = {
    find() {
      return {
        select() { return this; },
        async lean() { return []; },
      };
    },
  };
  const startSession = async () => ({
    async withTransaction(callback) { await callback(); },
    async endSession() {},
  });

  return {
    state,
    AccountModel,
    AssignmentModel,
    OverviewModel,
    UserModel,
    BillingModel,
    CollectionModel,
    ExpenseModel,
    MarketModel,
    CreditPaymentModel,
    MealCheckInModel: emptyListModel,
    RiceContributionModel: emptyListModel,
    startSession,
  };
};

const manager = (id = ACCOUNT_ID) => ({
  _id: id,
  role: "manager",
  managerAssignmentStatus: "active",
  managerAssignmentBlock: "A",
  isDemo: false,
});

const modelsAsParams = (models) => ({
  AssignmentModel: models.AssignmentModel,
  AccountModel: models.AccountModel,
  OverviewModel: models.OverviewModel,
  UserModel: models.UserModel,
  BillingModel: models.BillingModel,
  CollectionModel: models.CollectionModel,
  ExpenseModel: models.ExpenseModel,
  MarketModel: models.MarketModel,
  CreditPaymentModel: models.CreditPaymentModel,
  MealCheckInModel: models.MealCheckInModel,
  RiceContributionModel: models.RiceContributionModel,
  startSession: models.startSession,
});

test("roadmap completes only when next billing, publication and all collections are complete", async () => {
  const completeModels = createModels();
  const complete = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(completeModels),
  });
  assert.equal(complete.managerMonth, "2026-12");
  assert.equal(complete.billingMonth, "2027-01");
  assert.equal(complete.tasks.length, 4);
  assert.equal(complete.canRetire, true);

  const incompleteModels = createModels({ allPaymentsCollected: false });
  const incomplete = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(incompleteModels),
  });
  assert.equal(incomplete.tasks[2].completed, false);
  assert.equal(incomplete.tasks[2].outstanding, 80);
  assert.equal(incomplete.canRetire, false);
});

test("roadmap includes a task list for every consecutive assigned month", async () => {
  const models = createModels();
  models.state.assignment.endMonth = "2027-01";
  const result = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });

  assert.deepEqual(result.availableMonths, ["2026-12", "2027-01"]);
  assert.deepEqual(
    result.monthlyRoadmaps.map((month) => month.managerMonth),
    ["2026-12", "2027-01"]
  );
  assert.equal(result.monthlyRoadmaps[0].tasks.length, 4);
  assert.equal(result.monthlyRoadmaps[1].tasks.length, 4);
});

test("roadmap tasks and manager type follow each assigned month's Main/Sub role", async () => {
  const models = createModels();
  models.state.assignment.endMonth = "2027-01";
  models.state.assignment.managerTypeByMonth = [
    { month: "2026-12", managerType: "main" },
    { month: "2027-01", managerType: "sub" },
  ];
  const result = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });

  assert.equal(result.monthlyRoadmaps[0].managerType, "main");
  assert.equal(result.monthlyRoadmaps[1].managerType, "sub");
  assert.equal(result.monthlyRoadmaps[0].tasks[0].id, "next-month-billing");
  assert.equal(result.monthlyRoadmaps[1].tasks[0].id, "manage-meals");
  assert.deepEqual(
    result.monthlyRoadmaps[1].tasks.map((task) => task.id),
    ["manage-meals", "manage-rice"]
  );
});

test("sub-manager can close after their tasks without collecting every bill or market credit", async () => {
  const models = createModels({
    allPaymentsCollected: false,
    creditExpenses: [{
      category: "raw-market",
      creditAmount: 45,
      date: "2026-12-20",
    }],
  });
  models.state.assignment.managerTypeByMonth = [
    { month: "2026-12", managerType: "sub" },
  ];
  models.MealCheckInModel = {
    find: () => makeQuery(() => [{ _id: "check-in" }]),
  };
  models.RiceContributionModel = {
    find: () => makeQuery(() => [
      { _id: "rice-a", member: MEMBER_A },
      { _id: "rice-b", member: MEMBER_B },
    ]),
  };

  const roadmap = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });
  assert.deepEqual(roadmap.tasks.map((task) => task.id), ["manage-meals", "manage-rice"]);
  assert.equal(roadmap.canCloseMonth, true);

  const result = await retireManagerForMonth({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });
  assert.equal(result.monthClosed, true);
  assert.equal(models.state.report.lockedAt, null);
});

test("closing an intermediate month locks it without ending the manager assignment", async () => {
  const models = createModels();
  models.state.assignment.endMonth = "2027-01";
  const result = await retireManagerForMonth({
    account: manager(),
    now: NOW,
    managerMonth: "2026-12",
    ...modelsAsParams(models),
  });

  assert.equal(result.monthClosed, true);
  assert.equal(result.assignmentEnded, false);
  assert.equal(models.state.report.lockedAt, NOW);
  assert.deepEqual(models.state.assignment.closedMonths.map(({ month }) => month), ["2026-12"]);
  assert.equal(models.state.assignment.settledAt, null);
  assert.equal(models.state.account.role, "manager");

  const closedRoadmap = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    managerMonth: "2026-12",
    ...modelsAsParams(models),
  });
  assert.equal(closedRoadmap.monthClosed, true);
  assert.equal(closedRoadmap.canRetire, false);
});

test("retirement atomically locks the bill, settles assignment and removes manager role", async () => {
  const models = createModels();
  const result = await retireManagerForMonth({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });

  assert.equal(result.retired, true);
  assert.equal(models.state.report.lockedAt, NOW);
  assert.equal(models.state.report.lockedBy, ACCOUNT_ID);
  assert.equal(models.state.assignment.closureReason, "settled");
  assert.equal(models.state.assignment.settledBy, ACCOUNT_ID);
  assert.equal(models.state.account.role, "member");
  assert.deepEqual(models.state.account.managedBlocks, []);
});

test("cannot retire until all payments are collected", async () => {
  const models = createModels({ allPaymentsCollected: false });
  await assert.rejects(
    retireManagerForMonth({
      account: manager(),
      now: NOW,
      ...modelsAsParams(models),
    }),
    { statusCode: 409 }
  );
  assert.equal(models.state.report.lockedAt, null);
  assert.equal(models.state.assignment.settledAt, null);
});

test("cannot close a manager month until that month's market credit is settled", async () => {
  const models = createModels({
    creditExpenses: [{
      category: "raw-market",
      creditAmount: 45,
      date: "2026-12-20",
    }],
  });
  const roadmap = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });
  const creditTask = roadmap.tasks.find((task) => task.id === "settle-credit-payment");

  assert.equal(creditTask.completed, false);
  assert.equal(creditTask.outstanding, 45);
  assert.equal(roadmap.canCloseMonth, false);
  await assert.rejects(
    retireManagerForMonth({
      account: manager(),
      now: NOW,
      ...modelsAsParams(models),
    }),
    { statusCode: 409 }
  );

  const settledModels = createModels({
    creditExpenses: [{
      category: "raw-market",
      creditAmount: 45,
      date: "2026-12-20",
    }],
    creditPayments: [{
      category: "raw-market",
      date: "2027-01-03",
      managerMonth: "2026-12",
      amount: 45,
      isDemo: false,
    }],
  });
  const settledRoadmap = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(settledModels),
  });
  assert.equal(
    settledRoadmap.tasks.find((task) => task.id === "settle-credit-payment").completed,
    true
  );
  assert.equal(settledRoadmap.canCloseMonth, true);
});

test("a manager cannot retire another publisher's monthly bill", async () => {
  const models = createModels();
  models.state.report.publishedBy = OTHER_ACCOUNT_ID;
  const notPublisher = await getManagerMonthlyRoadmap({
    account: manager(),
    now: NOW,
    ...modelsAsParams(models),
  });
  assert.equal(notPublisher.canRetire, false);
  assert.equal(notPublisher.tasks[1].completed, false);
});
