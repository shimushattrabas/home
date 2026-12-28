import {
  getManagerMonthlyRoadmap,
  retireManagerForMonth,
} from "../services/managerMonthlyRoadmapService.js";

const respondWithError = (res, error, fallbackMessage) => {
  const status = error.statusCode || 500;
  if (status === 500) console.error(`${fallbackMessage}:`, error.message);
  return res.status(status).json({
    success: false,
    message: status === 500 ? fallbackMessage : error.message,
  });
};

export const getManagerMonthlyRoadmapController = async (req, res) => {
  try {
    const data = await getManagerMonthlyRoadmap({ account: req.account });
    return res.status(200).json(data);
  } catch (error) {
    return respondWithError(res, error, "Unable to load manager monthly roadmap");
  }
};

export const retireManagerForMonthController = async (req, res) => {
  try {
    const result = await retireManagerForMonth({ account: req.account });
    return res.status(200).json(result);
  } catch (error) {
    return respondWithError(res, error, "Unable to retire manager for this month");
  }
};
