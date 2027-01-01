import mongoose from "mongoose";

import MonthlyBasicOverview from "../models/MonthlyBasicOverview.js";
import MonthlyBasicPaymentCollection from "../models/MonthlyBasicPaymentCollection.js";
import { getDateKeyInTimeZone } from "../utils/date.js";
import { hasManagerAccess } from "../utils/managerAccess.js";
import { getCurrentManagerMonth, isValidManagerMonth } from "../utils/managerAssignmentRules.js";

const BLOCKS = ["A", "B"];
const BUSINESS_TIME_ZONE = "Asia/Dhaka";
const roomCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const collectionError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const ensureCollectionAccess = (account) => {
  if ((account?.managerType || "main") === "sub") {
    throw collectionError("Main manager access required.", 403);
  }
  const allowed = hasManagerAccess(account) ||
    (account?.role === "admin" &&
      Boolean(account.hasManagerResponsibilities || account.managedBlocks?.length));
  if (!allowed) throw collectionError("Manager responsibility required.", 403);
};

const toMinorUnits = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw collectionError("A stored payment amount is invalid.", 500);
  }
  return Math.round(amount * 100);
};

const fromMinorUnits = (value) => Math.round(value) / 100;

const getCollectorPermission = (account, report) => (
  account?.role === "admin" ||
  String(report.publishedBy) === String(account?._id)
);

const ensureManagerMonth = (account, requestedMonth, { now = new Date(), forWrite = false } = {}) => {
  const month = requestedMonth || getCurrentManagerMonth(now);
  if (!isValidManagerMonth(month)) throw collectionError("Choose a valid manager month.");
  if (account?.managerMonths?.length && !account.managerMonths.includes(month)) {
    throw collectionError("The selected month is outside your manager assignment.", 403);
  }
  if (forWrite && account?.managerClosedMonths?.includes(month)) {
    throw collectionError("This manager month is closed; payment collection is read-only.", 409);
  }
  return month;
};

const getPublishedReport = async ({
  billingMonth,
  managerMonth,
  isDemo,
  OverviewModel,
  session,
}) => {
  if (typeof billingMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) {
    throw collectionError("Choose a valid payment month.");
  }
  if (!isValidManagerMonth(managerMonth)) throw collectionError("Choose a valid manager month.");
  let query = OverviewModel.findOne({
    nextMonth: billingMonth,
    month: managerMonth,
    isDemo,
    published: true,
  });
  if (session) query = query.session(session);
  const report = await query.lean();
  if (!report) throw collectionError("Published monthly payment not found.", 404);
  return report;
};

const getMemberInvoice = (report, memberId) => {
  const member = report.members.find((row) => String(row.member) === String(memberId));
  if (!member) throw collectionError("Member is not included in this published payment.", 404);
  const dueMinor = getDueMinor(member);
  return { member, dueMinor };
};

const getDueMinor = (member) => {
  const amount = Number(member.basicPayment);
  if (!Number.isFinite(amount)) {
    throw collectionError("A published member payment amount is invalid.", 500);
  }
  return Math.max(0, Math.round(amount * 100));
};

const formatPayment = (payment) => ({
  id: String(payment._id),
  amount: payment.amount,
  date: payment.date,
  createdAt: payment.createdAt || null,
});

export const validateMonthlyPaymentCollectionAmount = (value) => {
  const amount = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(amount * 100)) {
    throw collectionError("Enter a positive payment amount in BDT.");
  }
  const minorUnits = Math.round(amount * 100);
  if (Math.abs(amount * 100 - minorUnits) > 1e-7) {
    throw collectionError("Enter an amount with no more than two decimal places.");
  }
  return { amount: fromMinorUnits(minorUnits), minorUnits };
};

const validatePaymentDate = (value, now) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw collectionError("Choose a valid payment date.");
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw collectionError("Choose a valid payment date.");
  }
  if (value > getDateKeyInTimeZone(now, BUSINESS_TIME_ZONE)) {
    throw collectionError("Payment date cannot be in the future.");
  }
  return value;
};

const validateIdempotencyKey = (value) => {
  if (typeof value !== "string" || value.trim().length < 8 || value.trim().length > 128) {
    throw collectionError("Refresh the payment form and try again.");
  }
  return value.trim();
};

export const getManagerMonthlyBasicPaymentCollection = async ({
  account,
  managerMonth: requestedManagerMonth,
  now = new Date(),
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
}) => {
  ensureCollectionAccess(account);
  const managerMonth = ensureManagerMonth(account, requestedManagerMonth, { now });
  const isDemo = Boolean(account.isDemo);
  const reports = await OverviewModel.find({ isDemo, published: true, month: managerMonth })
    .select("_id month nextMonth publishedAt publishedBy members")
    .sort({ nextMonth: -1 })
    .lean();
  const payments = reports.length
    ? await CollectionModel.find({
      overview: { $in: reports.map((report) => report._id) },
      isDemo,
    }).select("overview member amount").lean()
    : [];
  const paidByInvoiceMember = new Map();
  for (const payment of payments) {
    const key = `${String(payment.overview)}:${String(payment.member)}`;
    paidByInvoiceMember.set(
      key,
      (paidByInvoiceMember.get(key) || 0) + toMinorUnits(payment.amount)
    );
  }

  return {
    success: true,
    managerMonth,
    months: reports.map((report) => {
      const reportId = String(report._id);
      const membersByBlock = new Map(BLOCKS.map((block) => [block, []]));
      for (const member of report.members) {
        if (!membersByBlock.has(member.block)) continue;
        const dueMinor = getDueMinor(member);
        const paidMinor = paidByInvoiceMember.get(`${reportId}:${String(member.member)}`) || 0;
        membersByBlock.get(member.block).push({
          member: String(member.member),
          memberId: member.memberIdSnapshot,
          name: member.nameSnapshot,
          block: member.block,
          room: member.roomSnapshot || "",
          profileImage: member.profileImageSnapshot || "",
          basicPayment: fromMinorUnits(dueMinor),
          totalPaid: fromMinorUnits(paidMinor),
          remaining: fromMinorUnits(Math.max(0, dueMinor - paidMinor)),
        });
      }
      const blocks = BLOCKS.map((block) => ({
        block,
        members: membersByBlock.get(block).sort((left, right) => (
          roomCollator.compare(left.room, right.room) ||
          roomCollator.compare(left.memberId || "", right.memberId || "") ||
          roomCollator.compare(left.name || "", right.name || "")
        )),
      }));
      return {
        billingMonth: report.nextMonth,
        sourceMonth: report.month,
        publishedAt: report.publishedAt || null,
        canCollect: getCollectorPermission(account, report),
        blocks,
      };
    }),
  };
};

export const getManagerMonthlyBasicPaymentMember = async ({
  account,
  billingMonth,
  managerMonth: requestedManagerMonth,
  now = new Date(),
  memberId,
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
}) => {
  ensureCollectionAccess(account);
  const managerMonth = ensureManagerMonth(account, requestedManagerMonth, { now });
  if (!mongoose.isObjectIdOrHexString(memberId)) {
    throw collectionError("Choose a valid member.", 400);
  }
  const report = await getPublishedReport({
    billingMonth,
    managerMonth,
    isDemo: Boolean(account.isDemo),
    OverviewModel,
  });
  const { member, dueMinor } = getMemberInvoice(report, memberId);
  const payments = await CollectionModel.find({
    overview: report._id,
    member: memberId,
    isDemo: Boolean(account.isDemo),
  }).select("_id amount date createdAt").sort({ date: -1, createdAt: -1, _id: -1 }).lean();
  const paidMinor = payments.reduce((total, payment) => total + toMinorUnits(payment.amount), 0);

  return {
    success: true,
    managerMonth,
    billingMonth: report.nextMonth,
    sourceMonth: report.month,
    canCollect: getCollectorPermission(account, report),
    member: {
      id: String(member.member),
      memberId: member.memberIdSnapshot,
      name: member.nameSnapshot,
      block: member.block,
      room: member.roomSnapshot || "",
      profileImage: member.profileImageSnapshot || "",
      basicPayment: fromMinorUnits(dueMinor),
      totalPaid: fromMinorUnits(paidMinor),
      remaining: fromMinorUnits(Math.max(0, dueMinor - paidMinor)),
    },
    payments: payments.map(formatPayment),
  };
};

export const createManagerMonthlyBasicPaymentCollection = async ({
  account,
  billingMonth,
  managerMonth: requestedManagerMonth,
  memberId,
  amount: rawAmount,
  date: rawDate,
  idempotencyKey: rawIdempotencyKey,
  now = new Date(),
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
  startSession = () => mongoose.startSession(),
}) => {
  ensureCollectionAccess(account);
  const managerMonth = ensureManagerMonth(account, requestedManagerMonth, { now, forWrite: true });
  if (!mongoose.isObjectIdOrHexString(memberId)) {
    throw collectionError("Choose a valid member.", 400);
  }
  const { amount, minorUnits } = validateMonthlyPaymentCollectionAmount(rawAmount);
  const date = validatePaymentDate(rawDate, now);
  const idempotencyKey = validateIdempotencyKey(rawIdempotencyKey);
  const isDemo = Boolean(account.isDemo);
  const session = await startSession();
  let result;

  try {
    await session.withTransaction(async () => {
      const report = await getPublishedReport({
        billingMonth,
        managerMonth,
        isDemo,
        OverviewModel,
        session,
      });
      if (!getCollectorPermission(account, report)) {
        throw collectionError("Only the manager who published this monthly payment can record collections.", 403);
      }
      const { member, dueMinor } = getMemberInvoice(report, memberId);
      const filter = {
        overview: report._id,
        member: member.member,
        isDemo,
        idempotencyKey,
      };
      const existing = await CollectionModel.findOne(filter).session(session).lean();
      if (existing) {
        if (
          toMinorUnits(existing.amount) !== minorUnits ||
          existing.date !== date
        ) {
          throw collectionError("This payment request was already used. Refresh and try again.", 409);
        }
        result = { payment: existing, duplicate: true };
        return;
      }

      const locked = await OverviewModel.updateOne(
        { _id: report._id, isDemo, published: true },
        { $inc: { __v: 1 } },
        { session, timestamps: false }
      );
      if (!locked.matchedCount) {
        throw collectionError("Published monthly payment changed. Reload and try again.", 409);
      }
      const previousPayments = await CollectionModel.find({
        overview: report._id,
        member: member.member,
        isDemo,
      }).select("amount").session(session).lean();
      const paidMinor = previousPayments.reduce(
        (total, payment) => total + toMinorUnits(payment.amount),
        0
      );
      const remainingMinor = Math.max(0, dueMinor - paidMinor);
      if (minorUnits > remainingMinor) {
        throw collectionError(
          `Payment exceeds the remaining amount of ৳${fromMinorUnits(remainingMinor).toFixed(2)}.`,
          409
        );
      }

      const [payment] = await CollectionModel.create([{
        overview: report._id,
        billingMonth: report.nextMonth,
        member: member.member,
        amount,
        date,
        receivedBy: account._id,
        isDemo,
        idempotencyKey,
      }], { session });
      result = { payment, duplicate: false };
    });
  } catch (error) {
    if (error?.code === 11000) {
      const duplicate = await CollectionModel.findOne({
        billingMonth,
        member: memberId,
        isDemo,
        idempotencyKey,
      }).lean();
      if (duplicate && toMinorUnits(duplicate.amount) === minorUnits && duplicate.date === date) {
        result = { payment: duplicate, duplicate: true };
      } else if (duplicate) {
        throw collectionError("This payment request was already used. Refresh and try again.", 409);
      } else {
        throw collectionError("This payment was recorded elsewhere. Reload the member history.", 409);
      }
    } else {
      throw error;
    }
  } finally {
    await session.endSession();
  }

  return result;
};
