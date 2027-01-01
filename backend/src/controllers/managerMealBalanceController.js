import {
  createManagerMemberDeposit,
  createManagerAdditionalMealIncome,
  deleteManagerMemberDeposit,
  deleteManagerAdditionalMealIncome,
  getManagerMealBalanceOverview,
  getManagerMemberMealBalance,
  updateManagerAdditionalMealIncome,
  updateManagerMemberDeposit,
} from "../services/managerMealBalanceService.js";

const serializeDeposit = (deposit) => ({
  id: String(deposit._id),
  amount: deposit.amount,
  date: deposit.date,
  createdAt: deposit.createdAt,
});

const handleBalanceError = (res, error, message) => {
  console.error(`${message}:`, error.message);
  const status = error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message: status === 500 ? message : error.message,
  });
};

export const getManagerMealBalance = async (req, res) => {
  try {
    const data = await getManagerMealBalanceOverview({
      account: req.account,
      managerMonth: req.query.month,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to load meal balances");
  }
};

export const getManagerMemberMealBalanceDetail = async (req, res) => {
  try {
    const data = await getManagerMemberMealBalance({
      account: req.account,
      memberId: req.params.memberId,
      managerMonth: req.query.month,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to load member meal balance");
  }
};

export const addManagerMemberDeposit = async (req, res) => {
  try {
    const result = await createManagerMemberDeposit({
      account: req.account,
      memberId: req.params.memberId,
      amount: req.body?.amount,
      date: req.body?.date,
      managerMonth: req.query.month,
      idempotencyKey: req.body?.idempotencyKey,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      deposit: serializeDeposit(result.deposit),
      duplicate: result.duplicate,
    });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to add member deposit");
  }
};

export const editManagerMemberDeposit = async (req, res) => {
  try {
    const deposit = await updateManagerMemberDeposit({
      account: req.account,
      memberId: req.params.memberId,
      depositId: req.params.depositId,
      amount: req.body?.amount,
      managerMonth: req.query.month,
    });
    return res.status(200).json({ success: true, deposit: serializeDeposit(deposit) });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to update member deposit");
  }
};

export const removeManagerMemberDeposit = async (req, res) => {
  try {
    const deposit = await deleteManagerMemberDeposit({
      account: req.account,
      memberId: req.params.memberId,
      depositId: req.params.depositId,
      managerMonth: req.query.month,
    });
    return res.status(200).json({ success: true, deposit: serializeDeposit(deposit) });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to delete member deposit");
  }
};

export const addManagerAdditionalMealIncome = async (req, res) => {
  try {
    const result = await createManagerAdditionalMealIncome({
      account: req.account,
      amount: req.body?.amount,
      date: req.body?.date,
      managerMonth: req.query.month,
      idempotencyKey: req.body?.idempotencyKey,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      income: serializeDeposit(result.income),
      duplicate: result.duplicate,
    });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to add additional meal funds");
  }
};

export const editManagerAdditionalMealIncome = async (req, res) => {
  try {
    const income = await updateManagerAdditionalMealIncome({
      account: req.account,
      incomeId: req.params.incomeId,
      amount: req.body?.amount,
      managerMonth: req.query.month,
    });
    return res.status(200).json({ success: true, income: serializeDeposit(income) });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to update additional meal funds");
  }
};

export const removeManagerAdditionalMealIncome = async (req, res) => {
  try {
    const income = await deleteManagerAdditionalMealIncome({
      account: req.account,
      incomeId: req.params.incomeId,
      managerMonth: req.query.month,
    });
    return res.status(200).json({ success: true, income: serializeDeposit(income) });
  } catch (error) {
    return handleBalanceError(res, error, "Unable to delete additional meal funds");
  }
};
