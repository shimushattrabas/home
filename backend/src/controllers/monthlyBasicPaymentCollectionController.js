import {
  createManagerMonthlyBasicPaymentCollection,
  getManagerMonthlyBasicPaymentCollection,
  getManagerMonthlyBasicPaymentMember,
} from "../services/monthlyBasicPaymentCollectionService.js";

const respondWithError = (res, error, fallbackMessage) => {
  const status = error.statusCode || 500;
  if (status === 500) console.error(`${fallbackMessage}:`, error.message);
  return res.status(status).json({
    success: false,
    message: status === 500 ? fallbackMessage : error.message,
  });
};

const serializePayment = (payment) => ({
  id: String(payment._id),
  amount: payment.amount,
  date: payment.date,
  createdAt: payment.createdAt || null,
});

export const getManagerMonthlyBasicPaymentCollectionController = async (req, res) => {
  try {
    const data = await getManagerMonthlyBasicPaymentCollection({
      account: req.account,
      managerMonth: req.query.month,
    });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to load monthly payment collection");
  }
};

export const getManagerMonthlyBasicPaymentMemberController = async (req, res) => {
  try {
    const data = await getManagerMonthlyBasicPaymentMember({
      account: req.account,
      billingMonth: req.params.billingMonth,
      managerMonth: req.query.month,
      memberId: req.params.memberId,
    });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to load monthly payment history");
  }
};

export const addManagerMonthlyBasicPaymentCollectionController = async (req, res) => {
  try {
    const result = await createManagerMonthlyBasicPaymentCollection({
      account: req.account,
      billingMonth: req.params.billingMonth,
      managerMonth: req.query.month,
      memberId: req.params.memberId,
      amount: req.body?.amount,
      date: req.body?.date,
      idempotencyKey: req.body?.idempotencyKey,
    });
    return res.status(result.duplicate ? 200 : 201).json({
      success: true,
      payment: serializePayment(result.payment),
      duplicate: result.duplicate,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to record monthly payment collection");
  }
};
