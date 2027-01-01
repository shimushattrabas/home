import MonthlyBasicOverview from "../models/MonthlyBasicOverview.js";
import User from "../models/User.js";
import MealRecord from "../models/MealRecord.js";
import DepositRecord from "../models/DepositRecord.js";
import RiceContribution from "../models/RiceContribution.js";
import MealExpense from "../models/MealExpense.js";
import MealMarket from "../models/MealMarket.js";
import MealCheckIn from "../models/MealCheckIn.js";
import NextMonthBilling from "../models/NextMonthBilling.js";
import ManagerAssignment from "../models/ManagerAssignment.js";
import { getDateKeyInTimeZone, getAppTimeZone, getDaysInCalendarMonth } from "../utils/date.js";
import { hasManagerAccess } from "../utils/managerAccess.js";
import { resolveStoredImagePath } from "../utils/profileImage.js";

const BLOCKS = ["A", "B"];

const overviewError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const ensureManagerAccess = async (account, month, AssignmentModel) => {
  if (!hasManagerAccess(account) && !(account?.role === "admin")) {
    throw overviewError("Manager responsibility required.", 403);
  }
  if (account?.managerMonths?.length && !account.managerMonths.includes(month)) {
    throw overviewError("The selected month is outside your manager assignment.", 403);
  }
  let managerType = account?.managerType || "main";
  if (account?.managerMonths?.length > 1 && account?._id) {
    const assignment = await AssignmentModel.findOne({
      account: account._id,
      settledAt: null,
    }).select("managerType managerTypeByMonth").lean();
    managerType = assignment?.managerTypeByMonth?.find((entry) => entry.month === month)?.managerType ||
      assignment?.managerType ||
      managerType;
  }
  if (managerType === "sub") throw overviewError("Main manager access required.", 403);
};

const getMonthBounds = (month) => ({
  start: `${month}-01`,
  end: `${month}-${String(getDaysInCalendarMonth(month)).padStart(2, "0")}`,
});

const getCurrentAndNextMonth = (now) => {
  const current = getDateKeyInTimeZone(now, getAppTimeZone()).slice(0, 7);
  const [year, month] = current.split("-").map(Number);
  const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  return { current, next };
};

const toMinorUnits = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return Math.round(amount * 100);
};

const fromMinorUnits = (units) => Math.round(units) / 100;

const sumMealRecords = (records) => {
  let mealCount = 0;
  let riceConsumed = 0;
  for (const record of records) {
    for (const slotName of ["breakfast", "lunch", "dinner"]) {
      const slot = record[slotName];
      if (slot?.status === "verified") {
        mealCount += Number(slot.mealCount || 0);
        riceConsumed += Number(slot.riceCount || 0);
      }
    }
  }
  return { mealCount, riceConsumed: Math.round(riceConsumed * 10000) / 10000 };
};

const getNextMonth = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
};

const calculateMonthlyBasicOverview = async ({
  account,
  now = new Date(),
  sourceMonth,
  UserModel = User,
  MealRecordModel = MealRecord,
  DepositModel = DepositRecord,
  RiceContributionModel = RiceContribution,
  MealExpenseModel = MealExpense,
  MealMarketModel = MealMarket,
  MealCheckInModel = MealCheckIn,
  BillingModel = NextMonthBilling,
  OverviewModel = MonthlyBasicOverview,
  AssignmentModel = ManagerAssignment,
}, requireManagerAccess = true) => {
  const month = sourceMonth || getCurrentAndNextMonth(now).current;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw overviewError("Choose a valid overview month.");
  }
  if (requireManagerAccess) await ensureManagerAccess(account, month, AssignmentModel);
  const nextMonth = getNextMonth(month);
  const { start, end } = getMonthBounds(month);
  const isDemo = Boolean(account.isDemo);

  const [members, mealRecords, deposits, riceContributions, mealExpenses, mealMarkets, nextBillings, checkIns, published] =
    await Promise.all([
      UserModel.find({ status: "active", isDemo, block: { $in: BLOCKS } })
        .select("_id memberId name block room profileImage updatedAt monthlyRent")
        .lean(),
      MealRecordModel.find({ isDemo, date: { $gte: start, $lte: end } })
        .select("user date breakfast lunch dinner")
        .lean(),
      DepositModel.find({ isDemo, date: { $gte: start, $lte: end } })
        .select("user amount")
        .lean(),
      RiceContributionModel.find({ isDemo, date: { $gte: start, $lte: end } })
        .select("member quantity")
        .lean(),
      MealExpenseModel.find({ isDemo, date: { $gte: start, $lte: end } })
        .select("cashAmount creditAmount")
        .lean(),
      MealMarketModel.find({ isDemo, date: { $gte: start, $lte: end } })
        .select("items")
        .lean(),
      BillingModel.find({ billingMonth: nextMonth, isDemo })
        .select("member wifiAmount electricityAmount gasAmount khalaAmount otherAmount feastMealAmount minimumMealCount")
        .lean(),
      MealCheckInModel.find({
        isDemo,
        date: end,
        mealSlot: "dinner",
        block: { $in: BLOCKS },
      }).select("block status").lean(),
      OverviewModel.findOne({ month, isDemo }).lean(),
    ]);

  const mealExpenseMinor = mealExpenses.reduce(
    (sum, expense) => sum + toMinorUnits(expense.cashAmount) + toMinorUnits(expense.creditAmount),
    0
  ) + mealMarkets.reduce((sum, market) => sum + market.items.reduce(
    (marketSum, item) => marketSum + toMinorUnits(item.cashAmount) + toMinorUnits(item.creditAmount),
    0
  ), 0);
  const mealRecordsByMember = new Map();
  for (const record of mealRecords) {
    const id = String(record.user);
    mealRecordsByMember.set(id, [...(mealRecordsByMember.get(id) || []), record]);
  }
  const depositsByMember = new Map();
  for (const deposit of deposits) {
    const id = String(deposit.user);
    depositsByMember.set(id, (depositsByMember.get(id) || 0) + toMinorUnits(deposit.amount));
  }
  const riceByMember = new Map();
  for (const contribution of riceContributions) {
    const id = String(contribution.member);
    const quantityUnits = Math.round(Number(contribution.quantity || 0) * 10000);
    riceByMember.set(id, (riceByMember.get(id) || 0) + quantityUnits);
  }

  const billingByMember = new Map(nextBillings.map((item) => [String(item.member), item]));
  let totalMealCount = 0;
  for (const member of members) {
    const id = String(member._id);
    const actualMealCount = sumMealRecords(mealRecordsByMember.get(id) || []).mealCount;
    const minimumMealCount = Number(billingByMember.get(id)?.minimumMealCount || 0);
    totalMealCount += Math.max(actualMealCount, minimumMealCount);
  }
  const mealExpenseTotal = fromMinorUnits(mealExpenseMinor);
  const mealRateMinor = totalMealCount > 0
    ? Math.round(mealExpenseMinor / totalMealCount)
    : 0;
  const mealRate = fromMinorUnits(mealRateMinor);

  const memberRows = members.map((member) => {
    const id = String(member._id);
    const mealTotals = sumMealRecords(mealRecordsByMember.get(id) || []);
    const billing = billingByMember.get(id);
    const minimumMealCount = Number(billing?.minimumMealCount || 0);
    const countedMealCount = Math.max(mealTotals.mealCount, minimumMealCount);
    const mealCostMinor = mealRateMinor * countedMealCount;
    const minimumMealPaymentMinor = mealRateMinor * countedMealCount;
    const mealDepositMinor = depositsByMember.get(id) || 0;
    const mealBalanceMinor = mealDepositMinor - mealCostMinor;
    const riceConsumedUnits = Math.round(mealTotals.riceConsumed * 10000);
    const riceDepositedUnits = riceByMember.get(id) || 0;
    const riceBalanceUnits = riceDepositedUnits - riceConsumedUnits;
    const rentMinor = toMinorUnits(member.monthlyRent);
    const additionalMinor = [
      billing?.wifiAmount,
      billing?.electricityAmount,
      billing?.gasAmount,
      billing?.khalaAmount,
      billing?.otherAmount,
      billing?.feastMealAmount,
    ].reduce((sum, value) => sum + toMinorUnits(value), 0);
    const basicPaymentMinor =
      rentMinor +
      additionalMinor +
      minimumMealPaymentMinor -
      mealDepositMinor;

    return {
      member: member._id,
      memberIdSnapshot: member.memberId,
      nameSnapshot: member.name,
      block: member.block,
      roomSnapshot: member.room || "",
      profileImageSnapshot: resolveStoredImagePath(
        member.profileImage || "",
        member.updatedAt ? String(new Date(member.updatedAt).getTime()) : ""
      ),
      houseRent: fromMinorUnits(rentMinor),
      wifiAmount: fromMinorUnits(toMinorUnits(billing?.wifiAmount)),
      electricityAmount: fromMinorUnits(toMinorUnits(billing?.electricityAmount)),
      gasAmount: fromMinorUnits(toMinorUnits(billing?.gasAmount)),
      khalaAmount: fromMinorUnits(toMinorUnits(billing?.khalaAmount)),
      otherAmount: fromMinorUnits(toMinorUnits(billing?.otherAmount)),
      feastMealAmount: fromMinorUnits(toMinorUnits(billing?.feastMealAmount)),
      minimumMealCount,
      countedMealCount,
      mealRate,
      mealCount: mealTotals.mealCount,
      mealCost: fromMinorUnits(mealCostMinor),
      minimumMealPayment: fromMinorUnits(minimumMealPaymentMinor),
      mealDeposit: fromMinorUnits(mealDepositMinor),
      mealBalance: fromMinorUnits(mealBalanceMinor),
      riceConsumed: riceConsumedUnits / 10000,
      riceDeposited: riceDepositedUnits / 10000,
      riceBalance: riceBalanceUnits / 10000,
      basicPayment: fromMinorUnits(basicPaymentMinor),
    };
  }).sort((a, b) => (
    a.block.localeCompare(b.block) ||
    a.roomSnapshot.localeCompare(b.roomSnapshot, undefined, { numeric: true }) ||
    a.nameSnapshot.localeCompare(b.nameSnapshot)
  ));

  const confirmedBlocks = new Set(checkIns.filter((item) => item.status === "confirmed").map((item) => item.block));
  const missingPublishBlocks = BLOCKS.filter((block) => !confirmedBlocks.has(block));
  const lockedAt = published?.lockedAt || null;
  const canPublish = missingPublishBlocks.length === 0 && !lockedAt;

  return {
    success: true,
    month,
    nextMonth,
    monthEnd: end,
    mealExpenseTotal,
    totalMealCount,
    mealRate,
    canPublish,
    missingPublishBlocks,
    published: Boolean(published?.published),
    publishedAt: published?.publishedAt || null,
    lockedAt,
    members: memberRows,
  };
};

export const getMonthlyBasicOverview = (params) => calculateMonthlyBasicOverview(params);

export const publishMonthlyBasicOverview = async (params) => {
  const preview = await getMonthlyBasicOverview(params);
  if (preview.lockedAt) {
    throw overviewError("This monthly overview is locked after manager retirement.", 409);
  }
  if (!preview.canPublish) {
    throw overviewError(`Publishing is available after dinner check-in is confirmed for ${preview.missingPublishBlocks.join(" and ")}.`);
  }
  const { account, OverviewModel = MonthlyBasicOverview } = params;
  let saved;
  try {
    saved = await OverviewModel.findOneAndUpdate(
      { month: preview.month, isDemo: Boolean(account.isDemo), lockedAt: null },
      {
        $set: {
          nextMonth: preview.nextMonth,
          published: true,
          publishedAt: new Date(),
          publishedBy: account._id,
          mealExpenseTotal: preview.mealExpenseTotal,
          totalMealCount: preview.totalMealCount,
          mealRate: preview.mealRate,
          members: preview.members,
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
  } catch (error) {
    if (error?.code === 11000) {
      throw overviewError("This monthly overview was locked or updated by another manager. Reload before continuing.", 409);
    }
    throw error;
  }
  if (!saved) {
    throw overviewError("This monthly overview was locked or updated by another manager. Reload before continuing.", 409);
  }
  return { success: true, published: true, month: preview.month, overview: saved };
};

export const getPublishedMonthlyOverviewForMember = async ({
  account,
  billingMonth,
  now = new Date(),
  OverviewModel = MonthlyBasicOverview,
  UserModel = User,
  MealRecordModel = MealRecord,
  DepositModel = DepositRecord,
  RiceContributionModel = RiceContribution,
  MealExpenseModel = MealExpense,
  MealMarketModel = MealMarket,
  MealCheckInModel = MealCheckIn,
  BillingModel = NextMonthBilling,
}) => {
  if (!account?.user?._id) throw overviewError("Member profile required.", 403);
  if (typeof billingMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) {
    throw overviewError("Choose a valid payment month.");
  }
  const published = await OverviewModel.findOne({
    nextMonth: billingMonth,
    isDemo: Boolean(account.isDemo),
    published: true,
  }).lean();
  if (!published) throw overviewError("Monthly basic payment overview is not published yet.", 404);
  const publishedMember = published.members.find((row) => String(row.member) === String(account.user._id));
  if (!publishedMember) throw overviewError("Your monthly overview is unavailable.", 404);
  let member = publishedMember;
  if (!published.lockedAt) {
    const overview = await calculateMonthlyBasicOverview({
      account,
      now,
      sourceMonth: published.month,
      OverviewModel,
      UserModel,
      MealRecordModel,
      DepositModel,
      RiceContributionModel,
      MealExpenseModel,
      MealMarketModel,
      MealCheckInModel,
      BillingModel,
    }, false);
    member = overview.members.find((row) => String(row.member) === String(account.user._id)) || publishedMember;
  }
  if (!member) throw overviewError("Your monthly overview is unavailable.", 404);
  return {
    success: true,
    month: billingMonth,
    sourceMonth: published.month,
    publishedAt: published.publishedAt,
    member,
  };
};

export const getMonthlyBasicOverviewMonthsForMember = async ({
  account,
  now = new Date(),
  OverviewModel = MonthlyBasicOverview,
}) => {
  if (!account?.user?._id) throw overviewError("Member profile required.", 403);
  const isDemo = Boolean(account.isDemo);
  const published = await OverviewModel.find({ isDemo, published: true })
    .select("month nextMonth publishedAt")
    .lean();
  const monthsByPaymentMonth = new Map(published.map((overview) => [
    overview.nextMonth,
    {
      month: overview.nextMonth,
      sourceMonth: overview.month,
      published: true,
      publishedAt: overview.publishedAt || null,
    },
  ]));

  const today = getDateKeyInTimeZone(now, getAppTimeZone());
  if (Number(today.slice(-2)) >= 25) {
    const { next } = getCurrentAndNextMonth(now);
    if (!monthsByPaymentMonth.has(next)) {
      const sourceMonth = today.slice(0, 7);
      monthsByPaymentMonth.set(next, {
        month: next,
        sourceMonth,
        published: false,
        publishedAt: null,
      });
    }
  }

  return {
    success: true,
    months: [...monthsByPaymentMonth.values()].sort((left, right) => right.month.localeCompare(left.month)),
  };
};
