import { getMealCreditPaymentSummary } from "./managerMealCreditPaymentService.js";
import { getMealExpenseDashboardData } from "./managerMealExpenseService.js";
import { ensureSharedInformationAccess } from "../utils/sharedInformationAccess.js";
import { getCurrentManagerMonth } from "../utils/managerAssignmentRules.js";

export const getMemberMealMarketInformation = async ({
  account,
  month,
  now,
  UserModel,
  DepositModel,
  IncomeModel,
  ExpenseModel,
  MarketModel,
  PaymentModel,
}) => {
  ensureSharedInformationAccess(account);

  const isDemo = Boolean(account.isDemo);
  const selectedMonth = typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ? month
    : getCurrentManagerMonth(now);
  const modelOptions = {
    ...(UserModel ? { UserModel } : {}),
    ...(DepositModel ? { DepositModel } : {}),
    ...(IncomeModel ? { IncomeModel } : {}),
    ...(ExpenseModel ? { ExpenseModel } : {}),
    ...(MarketModel ? { MarketModel } : {}),
    ...(PaymentModel ? { PaymentModel } : {}),
  };
  const [expenseData, creditSummary] = await Promise.all([
    getMealExpenseDashboardData({ isDemo, month: selectedMonth, ...modelOptions }),
    getMealCreditPaymentSummary({
      isDemo,
      month: selectedMonth,
      ...(ExpenseModel ? { ExpenseModel } : {}),
      ...(MarketModel ? { MarketModel } : {}),
      ...(PaymentModel ? { PaymentModel } : {}),
    }),
  ]);

  return {
    success: true,
    summary: {
      totalDeposited: expenseData.summary.totalDeposited,
      totalMealExpenses: expenseData.summary.totalMealExpenses,
      remainingExpenses: creditSummary.totalOutstanding,
      remainingMealFundBalance: expenseData.summary.currentMealBalance,
    },
    categories: expenseData.categories,
    markets: expenseData.markets,
    selectedMonth: expenseData.selectedMonth,
    availableMonths: [...new Set([
      ...(expenseData.availableMonths || []),
      getCurrentManagerMonth(now),
    ])].sort((left, right) => right.localeCompare(left)),
  };
};
