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

const createModels = ({ allPaymentsCollected = true, completeBilling = true } = {}) => {
  const state = {
    account: { _id: ACCOUNT_ID, role: "manager", managedBlocks: ["A"] },
    assignment: {
      _id: ASSIGNMENT_ID,
      account: ACCOUNT_ID,
      startMonth: "2026-12",
      block: "A",
      activatedAt: new Date("2026-12-01T00:00:00.000Z"),
      settledAt: null,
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
      Object.assign(state.assignment, update.$set);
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
  assert.equal(complete.tasks.length, 3);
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
