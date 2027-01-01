import assert from "node:assert/strict";
import test from "node:test";

import {
  createManagerMonthlyBasicPaymentCollection,
  getManagerMonthlyBasicPaymentCollection,
  getManagerMonthlyBasicPaymentMember,
} from "./monthlyBasicPaymentCollectionService.js";

const ACCOUNT = "000000000000000000000001";
const OTHER_ACCOUNT = "000000000000000000000002";
const REPORT = "000000000000000000000010";
const MEMBER_A = "0000000000000000000000a1";
const MEMBER_B = "0000000000000000000000b1";

const makeQuery = (getValue) => {
  const query = {
    select() { return this; },
    sort() { return this; },
    session() { return this; },
    async lean() { return structuredClone(getValue()); },
  };
  return query;
};

const createModels = () => {
  const state = {
    report: {
      _id: REPORT,
      month: "2026-12",
      nextMonth: "2027-01",
      published: true,
      publishedBy: ACCOUNT,
      isDemo: false,
      members: [
        {
          member: MEMBER_A,
          memberIdSnapshot: "A-001",
          nameSnapshot: "Member A",
          block: "A",
          roomSnapshot: "1",
          profileImageSnapshot: "",
          basicPayment: 100,
        },
        {
          member: MEMBER_B,
          memberIdSnapshot: "B-001",
          nameSnapshot: "Member B",
          block: "B",
          roomSnapshot: "2",
          profileImageSnapshot: "",
          basicPayment: 80,
        },
      ],
    },
    payments: [{
      _id: "000000000000000000000101",
      overview: REPORT,
      billingMonth: "2027-01",
      member: MEMBER_A,
      amount: 30,
      date: "2026-12-20",
      receivedBy: ACCOUNT,
      idempotencyKey: "existing-request-key",
      isDemo: false,
      createdAt: new Date("2026-12-20T08:00:00.000Z"),
    }],
  };
  let nextId = 200;
  const OverviewModel = {
    find(filter) {
      return makeQuery(() => filter.isDemo === state.report.isDemo &&
        filter.published && (!filter.month || filter.month === state.report.month)
        ? [state.report]
        : []);
    },
    findOne(filter) {
      return makeQuery(() => (
        filter.nextMonth === state.report.nextMonth &&
        filter.month === state.report.month &&
        filter.isDemo === state.report.isDemo &&
        filter.published === state.report.published
          ? state.report
          : null
      ));
    },
    async updateOne(filter) {
      return {
        matchedCount: filter._id === state.report._id && filter.published ? 1 : 0,
      };
    },
  };
  const CollectionModel = {
    find(filter) {
      return makeQuery(() => state.payments.filter((payment) => (
        payment.isDemo === filter.isDemo &&
        (filter.overview?.$in
          ? filter.overview.$in.includes(payment.overview)
          : payment.overview === filter.overview) &&
        (!filter.member || payment.member === filter.member)
      )));
    },
    findOne(filter) {
      return makeQuery(() => state.payments.find((payment) => (
        payment.overview === filter.overview &&
        payment.member === filter.member &&
        payment.isDemo === filter.isDemo &&
        (!filter.idempotencyKey || payment.idempotencyKey === filter.idempotencyKey)
      )) || null);
    },
    async create(docs) {
      const created = docs.map((doc) => {
        nextId += 1;
        const payment = {
          _id: nextId.toString(16).padStart(24, "0"),
          createdAt: new Date("2026-12-24T08:00:00.000Z"),
          ...doc,
        };
        state.payments.push(payment);
        return payment;
      });
      return created;
    },
  };
  const startSession = async () => ({
    async withTransaction(callback) { await callback(); },
    async endSession() {},
  });
  return { state, OverviewModel, CollectionModel, startSession };
};

const manager = (id = ACCOUNT) => ({
  _id: id,
  role: "manager",
  managerAssignmentStatus: "active",
  isDemo: false,
});

test("collection overview shows both blocks and computes each outstanding balance", async () => {
  const models = createModels();
  const result = await getManagerMonthlyBasicPaymentCollection({
    account: manager(),
    managerMonth: "2026-12",
    OverviewModel: models.OverviewModel,
    CollectionModel: models.CollectionModel,
  });

  assert.equal(result.months.length, 1);
  assert.equal(result.months[0].billingMonth, "2027-01");
  assert.equal(result.months[0].canCollect, true);
  assert.deepEqual(result.months[0].blocks.map(({ block }) => block), ["A", "B"]);
  assert.equal(result.months[0].blocks[0].members[0].remaining, 70);
  assert.equal(result.months[0].blocks[1].members[0].remaining, 80);
});

test("collection overview does not fall back to a report published by a prior manager month", async () => {
  const models = createModels();
  const result = await getManagerMonthlyBasicPaymentCollection({
    account: manager(),
    managerMonth: "2027-01",
    OverviewModel: models.OverviewModel,
    CollectionModel: models.CollectionModel,
  });

  assert.equal(result.managerMonth, "2027-01");
  assert.deepEqual(result.months, []);
});

test("only the publisher can record a payment and overpayment is rejected", async () => {
  const models = createModels();
  const params = {
    account: manager(),
    billingMonth: "2027-01",
    managerMonth: "2026-12",
    memberId: MEMBER_A,
    amount: 70,
    date: "2026-12-24",
    idempotencyKey: "collection-request-001",
    now: new Date("2026-12-24T00:00:00.000Z"),
    OverviewModel: models.OverviewModel,
    CollectionModel: models.CollectionModel,
    startSession: models.startSession,
  };
  const result = await createManagerMonthlyBasicPaymentCollection(params);
  assert.equal(result.duplicate, false);
  assert.equal(result.payment.amount, 70);

  await assert.rejects(
    createManagerMonthlyBasicPaymentCollection({
      ...params,
      amount: 0.01,
      idempotencyKey: "collection-request-002",
    }),
    { statusCode: 409 }
  );
  await assert.rejects(
    createManagerMonthlyBasicPaymentCollection({
      ...params,
      account: manager(OTHER_ACCOUNT),
      idempotencyKey: "collection-request-003",
    }),
    { statusCode: 403 }
  );
  await assert.rejects(
    createManagerMonthlyBasicPaymentCollection({
      ...params,
      account: { ...manager(), managerClosedMonths: ["2026-12"] },
      idempotencyKey: "collection-request-004",
    }),
    { statusCode: 409 }
  );
});

test("member details return dated installments and collector permission", async () => {
  const models = createModels();
  const result = await getManagerMonthlyBasicPaymentMember({
    account: manager(OTHER_ACCOUNT),
    billingMonth: "2027-01",
    managerMonth: "2026-12",
    memberId: MEMBER_A,
    OverviewModel: models.OverviewModel,
    CollectionModel: models.CollectionModel,
  });

  assert.equal(result.canCollect, false);
  assert.equal(result.member.totalPaid, 30);
  assert.equal(result.member.remaining, 70);
  assert.equal(result.payments[0].date, "2026-12-20");
  assert.equal(result.payments[0].amount, 30);

  await assert.rejects(
    getManagerMonthlyBasicPaymentMember({
      account: manager(OTHER_ACCOUNT),
      billingMonth: "2027-01",
      managerMonth: "2027-01",
      memberId: MEMBER_A,
      OverviewModel: models.OverviewModel,
      CollectionModel: models.CollectionModel,
    }),
    { statusCode: 404 }
  );
});
