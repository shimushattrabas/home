import mongoose from "mongoose";

import Account from "../models/Account.js";
import ManagerAssignment from "../models/ManagerAssignment.js";
import MonthlyBasicOverview from "../models/MonthlyBasicOverview.js";
import MonthlyBasicPaymentCollection from "../models/MonthlyBasicPaymentCollection.js";
import MealCreditPayment from "../models/MealCreditPayment.js";
import MealExpense from "../models/MealExpense.js";
import MealMarket from "../models/MealMarket.js";
import NextMonthBilling from "../models/NextMonthBilling.js";
import MealCheckIn from "../models/MealCheckIn.js";
import RiceContribution from "../models/RiceContribution.js";
import User from "../models/User.js";
import { activateDueAssignments } from "./managerAssignmentService.js";
import { getCurrentManagerMonth } from "../utils/managerAssignmentRules.js";
import { hasManagerAccess } from "../utils/managerAccess.js";
import { getDaysInCalendarMonth } from "../utils/date.js";
import { getMealCreditPaymentSummary } from "./managerMealCreditPaymentService.js";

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

const getAssignmentManagerType = (assignment, month, fallback = "main") => (
  assignment?.managerTypeByMonth?.find((entry) => entry.month === month)?.managerType ||
  assignment?.managerType ||
  fallback
);

const getRoadmapMonthRange = (startMonth, endMonth) => {
  const months = [];
  for (let month = startMonth; month <= endMonth;) {
    months.push(month);
    month = nextMonthOf(month);
  }
  return months;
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
  managerMonth: requestedManagerMonth,
  AssignmentModel,
  UserModel,
  BillingModel,
  OverviewModel,
  CollectionModel,
  ExpenseModel,
  MarketModel,
  CreditPaymentModel,
  session,
  MealCheckInModel = MealCheckIn,
  RiceContributionModel = RiceContribution,
}) => {
  ensureManagerAccess(account);
  const currentMonth = getCurrentManagerMonth(now);
  const assignment = await getOpenAssignment({ account, AssignmentModel, session });
  if (assignment && (!assignment.activatedAt || assignment.startMonth > currentMonth)) {
    throw roadmapError("Your manager assignment has not started yet.", 403);
  }
  const assignmentEndMonth = assignment?.endMonth || assignment?.startMonth || null;
  const managerMonth = requestedManagerMonth || assignment?.startMonth || currentMonth;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(managerMonth)) {
    throw roadmapError("Choose a valid manager month.", 400);
  }
  if (assignment && (
    managerMonth < assignment.startMonth ||
    (assignmentEndMonth && managerMonth > assignmentEndMonth)
  )) {
    throw roadmapError("The selected month is outside your manager assignment.", 403);
  }
  const billingMonth = nextMonthOf(managerMonth);
  const isDemo = Boolean(account.isDemo);
  const creditSummary = await getMealCreditPaymentSummary({
    isDemo,
    month: managerMonth,
    ExpenseModel,
    MarketModel,
    PaymentModel: CreditPaymentModel,
    session,
  });
  const managerType = getAssignmentManagerType(
    assignment,
    managerMonth,
    account.managerType || "main"
  );

  let membersQuery = UserModel.find({
    status: "active",
    isDemo,
    block: { $in: BLOCKS },
  }).select("_id block");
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
  const monthClosed = Boolean(
    assignment?.closedMonths?.some((entry) => entry.month === managerMonth) ||
    (managerType !== "sub" && report?.lockedAt)
  );

  let tasks;
  if (managerType === "sub") {
    const block = assignment?.block || account.managerAssignmentBlock;
    const end = `${managerMonth}-${String(getDaysInCalendarMonth(managerMonth)).padStart(2, "0")}`;
    const [checkIns, riceContributions] = await Promise.all([
      MealCheckInModel.find({
        isDemo,
        date: end,
        mealSlot: "dinner",
        block,
        status: "confirmed",
      }).select("_id").lean(),
      RiceContributionModel.find({
        isDemo,
        date: { $gte: `${managerMonth}-01`, $lte: end },
      }).select("_id member").lean(),
    ]);
    const subMembers = activeMembers.filter((member) => !block || !member.block || member.block === block);
    const reportMembers = report?.published ? (report.members || []).filter(
      (member) => !block || member.block === block
    ) : [];
    const subPaidByMember = new Map();
    if (report?.published) {
      let subPaymentsQuery = CollectionModel.find({ overview: report._id, isDemo }).select("member amount");
      subPaymentsQuery = attachSession(subPaymentsQuery, session);
      const subPayments = await subPaymentsQuery.lean();
      for (const payment of subPayments) {
        const memberId = String(payment.member);
        subPaidByMember.set(
          memberId,
          (subPaidByMember.get(memberId) || 0) + paymentInMinorUnits(payment.amount)
        );
      }
    }
    let subOutstandingMinor = 0;
    let subPaidMemberCount = 0;
    for (const member of reportMembers) {
      const dueMinor = amountInMinorUnits(member.basicPayment);
      const paidMinor = subPaidByMember.get(String(member.member)) || 0;
      const remaining = Math.max(0, dueMinor - paidMinor);
      subOutstandingMinor += remaining;
      if (remaining === 0) subPaidMemberCount += 1;
    }
    tasks = [
      {
        id: "manage-meals",
        title: `Complete ${managerMonth} meal management`,
        description: `Confirm month-end meal check-ins for Block ${block || "A or B"}.`,
        completed: checkIns.length > 0,
        completedCount: checkIns.length,
        totalCount: 1,
      },
      {
        id: "manage-rice",
        title: `Complete ${managerMonth} rice management`,
        description: `Record and review rice contributions for Block ${block || "A or B"}.`,
        completed: riceContributions.length > 0,
        completedCount: riceContributions.length,
        totalCount: Math.max(1, subMembers.length),
      },
      {
        id: "settle-outstanding-payment",
        title: `Pay remaining ${billingMonth} basic payment`,
        description: "Record every remaining member payment for the block.",
        completed: reportMembers.length > 0 &&
          subPaidMemberCount === reportMembers.length &&
          subOutstandingMinor === 0,
        completedCount: subPaidMemberCount,
        totalCount: reportMembers.length,
        outstanding: subOutstandingMinor / 100,
      },
      {
        id: "settle-credit-payment",
        title: `Settle ${managerMonth} market credit`,
        description: "Pay this month's outstanding meal-market credit before closing the manager account.",
        completed: creditSummary.totalOutstanding === 0,
        outstanding: creditSummary.totalOutstanding,
      },
    ];
  } else {
    tasks = [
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
    {
      id: "settle-credit-payment",
      title: `Settle ${managerMonth} market credit`,
      description: "Pay this month's outstanding meal-market credit before closing the manager account.",
      completed: creditSummary.totalOutstanding === 0,
      outstanding: creditSummary.totalOutstanding,
    },
    ];
  }
  const assignmentReady = !assignment || (
    Boolean(assignment.activatedAt) &&
    assignment.startMonth <= currentMonth
  );
  const canCloseMonth = assignmentReady &&
    !monthClosed &&
    tasks.every((task) => task.completed) &&
    (managerType === "sub" || (reportPublishedByManager && !report.lockedAt));

  return {
    overview: {
      success: true,
      managerMonth,
      billingMonth,
      assignmentBlock: assignment?.block || account.managerAssignmentBlock || null,
      managerType,
      availableMonths: assignment
        ? getRoadmapMonthRange(assignment.startMonth, assignment.endMonth || assignment.startMonth)
        : [managerMonth],
      tasks,
      canCloseMonth,
      canRetire: canCloseMonth,
      monthClosed,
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
  managerMonth,
  AssignmentModel = ManagerAssignment,
  UserModel = User,
  BillingModel = NextMonthBilling,
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
  ExpenseModel = MealExpense,
  MarketModel = MealMarket,
  CreditPaymentModel = MealCreditPayment,
  MealCheckInModel = MealCheckIn,
  RiceContributionModel = RiceContribution,
}) => {
  const dependencies = {
    account,
    now,
    AssignmentModel,
    UserModel,
    BillingModel,
    OverviewModel,
    CollectionModel,
    ExpenseModel,
    MarketModel,
    CreditPaymentModel,
    MealCheckInModel,
    RiceContributionModel,
  };
  const { overview, assignment } = await buildRoadmap({
    account,
    now,
    managerMonth,
    AssignmentModel,
    UserModel,
    BillingModel,
    OverviewModel,
    CollectionModel,
    ExpenseModel,
    MarketModel,
    CreditPaymentModel,
    MealCheckInModel,
    RiceContributionModel,
  });
  const monthlyRoadmaps = assignment
    ? await Promise.all(overview.availableMonths.map(async (month) => (
      month === overview.managerMonth
        ? overview
        : (await buildRoadmap({ ...dependencies, managerMonth: month })).overview
    )))
    : [overview];
  return { ...overview, monthlyRoadmaps };
};

export const retireManagerForMonth = async ({
  account,
  now = new Date(),
  managerMonth,
  AssignmentModel = ManagerAssignment,
  AccountModel = Account,
  UserModel = User,
  BillingModel = NextMonthBilling,
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
  ExpenseModel = MealExpense,
  MarketModel = MealMarket,
  CreditPaymentModel = MealCreditPayment,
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
        managerMonth,
        AssignmentModel,
        UserModel,
        BillingModel,
        OverviewModel,
        CollectionModel,
        ExpenseModel,
        MarketModel,
        CreditPaymentModel,
        session,
      });
      if (!roadmap.overview.canCloseMonth) {
        throw roadmapError("Complete every task before closing this month's account.", 409);
      }

      if ((roadmap.overview.managerType || account.managerType || "main") !== "sub") {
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
      }

      if (roadmap.assignment) {
        const closedMonth = await AssignmentModel.updateOne(
          {
            _id: roadmap.assignment._id,
            account: account._id,
            settledAt: null,
            "closedMonths.month": { $ne: roadmap.overview.managerMonth },
          },
          {
            $push: {
              closedMonths: {
                month: roadmap.overview.managerMonth,
                closedAt: now,
                closedBy: account._id,
              },
            },
          },
          { session }
        );
        if (!closedMonth.matchedCount) {
          throw roadmapError("This month's account has already been closed.", 409);
        }

        const endMonth = roadmap.assignment.endMonth || roadmap.assignment.startMonth;
        if (roadmap.overview.managerMonth === endMonth) {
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
      }

      const finalMonth = roadmap.assignment
        ? (roadmap.assignment.endMonth || roadmap.assignment.startMonth)
        : roadmap.overview.managerMonth;
      const isFinalMonth = roadmap.overview.managerMonth === finalMonth;
      const accountUpdate = await AccountModel.updateOne(
        { _id: account._id, isActive: true },
        {
          $set: {
            ...(isFinalMonth && account.role === "manager" ? { role: "member" } : {}),
            ...(isFinalMonth ? { managedBlocks: [], managerType: "main" } : {}),
          },
        },
        { session }
      );
      if (!accountUpdate.matchedCount) {
        throw roadmapError("Your manager account could not be retired.", 409);
      }

      const assignmentEnded = roadmap.overview.managerMonth === finalMonth;
      result = {
        success: true,
        retired: assignmentEnded,
        monthClosed: true,
        assignmentEnded,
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
