import DepositRecord from "../models/DepositRecord.js";
import MealExpense from "../models/MealExpense.js";
import MealMarket from "../models/MealMarket.js";
import MonthlyBasicOverview from "../models/MonthlyBasicOverview.js";
import MonthlyBasicPaymentCollection from "../models/MonthlyBasicPaymentCollection.js";
import NextMonthBilling from "../models/NextMonthBilling.js";
import RiceContribution from "../models/RiceContribution.js";
import MealCheckIn from "../models/MealCheckIn.js";
import User from "../models/User.js";
import { getDateKeyInTimeZone, getAppTimeZone } from "../utils/date.js";
import {
  getMonthlyBasicOverviewMonthsForMember,
  getPublishedMonthlyOverviewForMember,
} from "./monthlyBasicOverviewService.js";

const balanceError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const toMinorUnits = (value, label) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw balanceError(`A stored ${label} amount is invalid.`, 500);
  }
  return Math.round(amount * 100);
};

const fromMinorUnits = (value) => Math.round(value) / 100;

const formatPaymentDate = (date) => {
  if (!date) return null;
  return date;
};

export const getMemberBalance = async ({
  account,
  now = new Date(),
  DepositModel = DepositRecord,
  OverviewModel = MonthlyBasicOverview,
  CollectionModel = MonthlyBasicPaymentCollection,
  UserModel = User,
  MealRecordModel,
  RiceContributionModel = RiceContribution,
  MealExpenseModel = MealExpense,
  MealMarketModel = MealMarket,
  MealCheckInModel = MealCheckIn,
  BillingModel = NextMonthBilling,
}) => {
  const memberId = account?.user?._id;
  if (!memberId) throw balanceError("An active member profile is required.", 403);

  const isDemo = Boolean(account.isDemo);
  const currentDate = getDateKeyInTimeZone(now, getAppTimeZone());
  const currentMonth = currentDate.slice(0, 7);
  const [deposits, reports, monthOptions] = await Promise.all([
    DepositModel.find({ user: memberId, isDemo })
      .select("_id amount date createdAt")
      .sort({ date: -1, createdAt: -1, _id: -1 })
      .lean(),
    OverviewModel.find({ isDemo, published: true })
      .select("_id month nextMonth publishedAt lockedAt members")
      .sort({ nextMonth: -1 })
      .lean(),
    getMonthlyBasicOverviewMonthsForMember({ account, now, OverviewModel }),
  ]);
  const reportIds = reports.map((report) => report._id);
  const payments = reportIds.length
    ? await CollectionModel.find({
      overview: { $in: reportIds },
      member: memberId,
      isDemo,
    })
      .select("_id overview amount date createdAt")
      .sort({ date: -1, createdAt: -1, _id: -1 })
      .lean()
    : [];
  const paymentsByReport = new Map();
  for (const payment of payments) {
    const reportId = String(payment.overview);
    paymentsByReport.set(reportId, [...(paymentsByReport.get(reportId) || []), payment]);
  }

  const bills = [];
  for (const report of reports) {
    const snapshot = report.members.find((row) => String(row.member) === String(memberId));
    if (!snapshot) continue;

    let member = snapshot;
    if (!report.lockedAt) {
      const currentOverview = await getPublishedMonthlyOverviewForMember({
        account,
        billingMonth: report.nextMonth,
        now,
        OverviewModel,
        UserModel,
        MealRecordModel,
        DepositModel,
        RiceContributionModel,
        MealExpenseModel,
        MealMarketModel,
        MealCheckInModel,
        BillingModel,
      });
      member = currentOverview.member;
    }

    const reportPayments = paymentsByReport.get(String(report._id)) || [];
    const dueMinor = Math.max(0, toMinorUnits(member.basicPayment, "monthly payment"));
    const paidMinor = reportPayments.reduce(
      (total, payment) => total + Math.max(0, toMinorUnits(payment.amount, "payment")),
      0
    );
    bills.push({
      billingMonth: report.nextMonth,
      sourceMonth: report.month,
      publishedAt: report.publishedAt || null,
      lockedAt: report.lockedAt || null,
      basicPayment: fromMinorUnits(dueMinor),
      totalPaid: fromMinorUnits(paidMinor),
      remaining: fromMinorUnits(Math.max(0, dueMinor - paidMinor)),
      mealRate: member.mealRate,
      mealCount: member.mealCount,
      minimumMealCount: member.minimumMealCount,
      countedMealCount: member.countedMealCount,
      mealCost: member.mealCost,
      mealDeposit: member.mealDeposit,
      mealBalance: member.mealBalance,
      riceConsumed: member.riceConsumed,
      riceDeposited: member.riceDeposited,
      riceBalance: member.riceBalance,
      breakdown: {
        houseRent: member.houseRent,
        wifiAmount: member.wifiAmount,
        electricityAmount: member.electricityAmount,
        gasAmount: member.gasAmount,
        khalaAmount: member.khalaAmount,
        otherAmount: member.otherAmount,
        feastMealAmount: member.feastMealAmount,
      },
      payments: reportPayments.map((payment) => ({
        id: String(payment._id),
        amount: payment.amount,
        date: formatPaymentDate(payment.date),
      })),
    });
  }

  const totalDepositedMinor = deposits.reduce(
    (total, deposit) => total + Math.max(0, toMinorUnits(deposit.amount, "deposit")),
    0
  );
  const mealDepositsByMonthMinor = new Map();
  for (const deposit of deposits) {
    if (typeof deposit.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deposit.date)) continue;
    const month = deposit.date.slice(0, 7);
    mealDepositsByMonthMinor.set(
      month,
      (mealDepositsByMonthMinor.get(month) || 0) +
        Math.max(0, toMinorUnits(deposit.amount, "deposit"))
    );
  }
  const currentMonthDepositedMinor = deposits.reduce(
    (total, deposit) => (
      deposit.date?.startsWith(`${currentMonth}-`)
        ? total + Math.max(0, toMinorUnits(deposit.amount, "deposit"))
        : total
    ),
    0
  );
  const currentMonthDepositCount = deposits.filter(
    (deposit) => deposit.date?.startsWith(`${currentMonth}-`)
  ).length;
  const newestBill = bills[0] || null;
  const outstandingMinor = bills.reduce(
    (total, bill) => total + toMinorUnits(bill.remaining, "outstanding payment"),
    0
  );
  const paidMinor = bills.reduce(
    (total, bill) => total + toMinorUnits(bill.totalPaid, "payment"),
    0
  );
  const pendingBill = monthOptions.months.find((month) => !month.published) || null;

  return {
    success: true,
    meta: { currentDate, currentMonth },
    summary: {
      totalDeposited: fromMinorUnits(totalDepositedMinor),
      currentMonthDeposited: fromMinorUnits(currentMonthDepositedMinor),
      currentMonthDepositCount,
      depositCount: deposits.length,
      mealBalance: newestBill?.mealBalance ?? null,
      mealBalanceSourceMonth: newestBill?.sourceMonth || null,
      totalBasicPaymentPaid: fromMinorUnits(paidMinor),
      outstandingBasicPayment: fromMinorUnits(outstandingMinor),
      publishedBillCount: bills.length,
    },
    mealDepositsByMonth: Object.fromEntries(
      [...mealDepositsByMonthMinor].map(([month, amount]) => [month, fromMinorUnits(amount)])
    ),
    pendingBill,
    bills,
    deposits: deposits.slice(0, 30).map((deposit) => ({
      id: String(deposit._id),
      amount: deposit.amount,
      date: deposit.date,
      createdAt: deposit.createdAt || null,
    })),
  };
};
