import { getMemberBalance } from "../services/memberBalanceService.js";

export const getMemberBalanceController = async (req, res) => {
  try {
    const data = await getMemberBalance({ account: req.account });
    return res.status(200).json(data);
  } catch (error) {
    const status = error.statusCode || 500;
    if (status === 500) console.error("Unable to load member balance:", error.message);
    return res.status(status).json({
      success: false,
      message: status === 500 ? "Unable to load member balance" : error.message,
    });
  }
};
