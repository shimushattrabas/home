import mongoose from "mongoose";

import Account from "../models/Account.js";
import ManagerAssignment from "../models/ManagerAssignment.js";
import MonthlyBasicOverview from "../models/MonthlyBasicOverview.js";
import MonthlyBasicPaymentCollection from "../models/MonthlyBasicPaymentCollection.js";
import NextMonthBilling from "../models/NextMonthBilling.js";
import User from "../models/User.js";
import { activateDueAssignments } from "./managerAssignmentService.js";
import { getCurrentManagerMonth } from "../utils/managerAssignmentRules.js";
import { hasManagerAccess } from "../utils/managerAccess.js";

const BLOCKS = ["A", "B"];

const roadmapError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const ensureManagerAccess = (account) => {
  const allowed = hasManagerAccess(account) ||
    (account?.role === "admin" &&
      Boolean(account.hasManagerResponsibilities || account.managedBlocks?.length));
  if (!allowed) throw roadmapError("Manager responsibility required.", 403);
};

const nextMonthOf = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
};

const attachSession = (query, session) => (session ? query.session(session) : query);

const getOpenAssignment = async ({ account, AssignmentModel, session }) => {
  let query = AssignmentModel.findOne({ account: account._id, settledAt: null })
    .sort({ startMonth: -1 });
  query = attachSession(query, session);
  return query.lean();
};

const amountInMinorUnits = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) throw roadmapError("A published member payment amount is invalid.", 500);
  return Math.max(0, Math.round(amount * 100));
};

const paymentInMinorUnits = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw roadmapError("A recorded payment amount is invalid.", 500);
  }
  return Math.round(amount * 100);
};

const buildRoadmap = async ({
  account,
  now,
  AssignmentModel,
  UserModel,
  BillingModel,
  OverviewModel,
  CollectionModel,
  session,
}) => {
  ensureManagerAccess(account);
  const currentMonth = getCurrentManagerMonth(now);
  const assignment = await getOpenAssignment({ account, AssignmentModel, session });
  if (assignment && (!assignment.activatedAt || assignment.startMonth > currentMonth)) {
    throw roadmapError("Your manager assignment has not started yet.", 403);
  }
  const managerMonth = assignment?.startMonth || currentMonth;
  const billingMonth = nextMonthOf(managerMonth);
  const isDemo = Boolean(account.isDemo);

  let membersQuery = UserModel.find({
    status: "active",
    isDemo,
    block: { $in: BLOCKS },
  }).select("_id");
  membersQuery = attachSession(membersQuery, session);
  const activeMembers = await membersQuery.lean();
  let billingQuery = BillingModel.find({ billingMonth, isDemo }).select("member updatedAt createdAt");
  billingQuery = attachSession(billingQuery, session);
  const billingRows = await billingQuery.lean();
  const savedBillingMembers = new Set(billingRows.map((row) => String(row.member)));
  const missingBillingCount = activeMembers.filter(
    (member) => !savedBillingMembers.has(String(member._id))
  ).length;

  let reportQuery = OverviewModel.findOne({ month: managerMonth, isDemo });
  reportQuery = attachSession(reportQuery, session);
  const report = await reportQuery.lean();
  const reportPublishedByManager = Boolean(
    report?.published && String(report.publishedBy) === String(account._id)
  );
  const reportPublishedAt = report?.publishedAt ? new Date(report.publishedAt).getTime() : 0;
  const billingChangedAfterPublish = reportPublishedByManager && billingRows.some((row) => {
    const updatedAt = new Date(row.updatedAt || row.createdAt || 0).getTime();
    return updatedAt > reportPublishedAt;
  });
  const publicationTaskComplete = reportPublishedByManager && !billingChangedAfterPublish;
  const taskMembers = reportPublishedByManager ? report.members || [] : [];
  let payments = [];
  if (reportPublishedByManager) {
    let paymentsQuery = CollectionModel.find({ overview: report._id, isDemo }).select("member amount");
    paymentsQuery = attachSession(paymentsQuery, session);
    payments = await paymentsQuery.lean();
  }
  const paidByMember = new Map();
  for (const payment of payments) {
    const memberId = String(payment.member);
    paidByMember.set(
      memberId,
      (paidByMember.get(memberId) || 0) + paymentInMinorUnits(payment.amount)
    );
  }
  let paidMemberCount = 0;
  let outstandingMinor = 0;
  for (const member of taskMembers) {
    const dueMinor = amountInMinorUnits(member.basicPayment);
    const paidMinor = paidByMember.get(String(member.member)) || 0;
    const remaining = Math.max(0, dueMinor - paidMinor);
    if (remaining === 0) paidMemberCount += 1;
    outstandingMinor += remaining;
  }
  const allPaymentsCollected = publicationTaskComplete &&
    paidMemberCount === taskMembers.length &&
    outstandingMinor === 0;

  const tasks = [
    {
      id: "next-month-billing",
      title: `Complete ${billingMonth} Next Month Billing`,
      description: "Save a billing row for every active member in Blocks A and B.",
      completed: activeMembers.length === 0 || missingBillingCount === 0,
      completedCount: activeMembers.length - missingBillingCount,
      totalCount: activeMembers.length,
    },
    {
      id: "publish-monthly-basic",
      title: `Publish ${billingMonth} Monthly Basic Payment`,
      description: billingChangedAfterPublish
        ? "Next Month Billing changed after publication; update and republish the monthly calculation."
        : "Publish this manager month's completed calculation.",
      completed: publicationTaskComplete,
      completedCount: publicationTaskComplete ? 1 : 0,
      totalCount: 1,
    },
    {
      id: "collect-monthly-basic",
      title: `Collect all ${billingMonth} payments`,
      description: publicationTaskComplete
        ? "Record full payment from every member included in the published A+B bill."
        : "Publish or update the monthly calculation before collection can be finalized.",
      completed: allPaymentsCollected,
      completedCount: paidMemberCount,
      totalCount: reportPublishedByManager ? taskMembers.length : activeMembers.length,
      outstanding: outstandingMinor / 100,
    },
  ];
  const assignmentReady = !assignment || (
    Boolean(assignment.activatedAt) &&
    assignment.startMonth <= currentMonth
  );
  const canRetire = assignmentReady &&
    tasks.every((task) => task.completed) &&
    reportPublishedByManager &&
    !report.lockedAt;

  return {
    overview: {
      success: true,
      managerMonth,
      billingMonth,
      assignmentBlock: assignment?.block || account.managerAssignmentBlock || null,
      tasks,
      canRetire,
      retired: false,
      lockedAt: report?.lockedAt || null,
    },
    assignment,
    report,
  };
};

export const getManagerMonthlyRoadmap = async ({
  account,
  now = new Date(),
  AssignmentModel = ManagerAssignment,
  UserModel = User,
  BillingModel = NextMonthBilling,
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
}) => {
  const { overview } = await buildRoadmap({
    account,
    now,
    AssignmentModel,
    UserModel,
    BillingModel,
    OverviewModel,
    CollectionModel,
  });
  return overview;
};

export const retireManagerForMonth = async ({
  account,
  now = new Date(),
  AssignmentModel = ManagerAssignment,
  AccountModel = Account,
  UserModel = User,
  BillingModel = NextMonthBilling,
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
  startSession = () => mongoose.startSession(),
}) => {
  ensureManagerAccess(account);
  const session = await startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const roadmap = await buildRoadmap({
        account,
        now,
        AssignmentModel,
        UserModel,
        BillingModel,
        OverviewModel,
        CollectionModel,
        session,
      });
      if (!roadmap.overview.canRetire) {
        throw roadmapError("Complete every roadmap task before retiring.", 409);
      }

      const locked = await OverviewModel.updateOne(
        {
          _id: roadmap.report._id,
          isDemo: Boolean(account.isDemo),
          published: true,
          publishedBy: account._id,
          lockedAt: null,
        },
        { $set: { lockedAt: now, lockedBy: account._id } },
        { session, timestamps: false }
      );
      if (!locked.matchedCount) {
        throw roadmapError("The monthly bill changed. Reload the roadmap and try again.", 409);
      }

      if (roadmap.assignment) {
        const closed = await AssignmentModel.updateOne(
          { _id: roadmap.assignment._id, account: account._id, settledAt: null },
          {
            $set: {
              settledAt: now,
              settledBy: account._id,
              closureReason: "settled",
            },
          },
          { session }
        );
        if (!closed.matchedCount) {
          throw roadmapError("Your manager assignment has already changed.", 409);
        }
      }

      const accountUpdate = await AccountModel.updateOne(
        { _id: account._id, isActive: true },
        {
          $set: {
            ...(account.role === "manager" ? { role: "member" } : {}),
            managedBlocks: [],
          },
        },
        { session }
      );
      if (!accountUpdate.matchedCount) {
        throw roadmapError("Your manager account could not be retired.", 409);
      }

      result = {
        success: true,
        retired: true,
        managerMonth: roadmap.overview.managerMonth,
        billingMonth: roadmap.overview.billingMonth,
        lockedAt: now,
      };
    });
  } finally {
    await session.endSession();
  }

  await activateDueAssignments(now, { AccountModel, AssignmentModel });
  return result;
};
