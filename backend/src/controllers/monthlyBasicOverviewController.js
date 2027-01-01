import {
  getMonthlyBasicOverview,
  getMonthlyBasicOverviewMonthsForMember,
  getPublishedMonthlyOverviewForMember,
  publishMonthlyBasicOverview,
} from "../services/monthlyBasicOverviewService.js";

const respondWithError = (res, error, fallbackMessage) => {
  console.error(`${fallbackMessage}:`, error);
  const status = error.statusCode || 500;
  return res.status(status).json({
    success: false,
    message: status === 500 && process.env.NODE_ENV === "production"
      ? fallbackMessage
      : error.message || fallbackMessage,
  });
};

export const getMonthlyBasicOverviewController = async (req, res) => {
  try {
    const data = await getMonthlyBasicOverview({
      account: req.account,
      sourceMonth: req.query.month,
    });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to load monthly basic overview");
  }
};

export const publishMonthlyBasicOverviewController = async (req, res) => {
  try {
    const data = await publishMonthlyBasicOverview({
      account: req.account,
      sourceMonth: req.query.month,
    });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to publish monthly basic overview");
  }
};

export const getPublishedMonthlyOverviewForMemberController = async (req, res) => {
  try {
    const data = await getPublishedMonthlyOverviewForMember({
      account: req.account,
      billingMonth: req.params.billingMonth,
    });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to load published monthly overview");
  }
};

export const getMonthlyBasicOverviewMonthsForMemberController = async (req, res) => {
  try {
    const data = await getMonthlyBasicOverviewMonthsForMember({ account: req.account });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to load monthly overview history");
  }
};
