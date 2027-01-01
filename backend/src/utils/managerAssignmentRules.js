import { getDateKeyInTimeZone } from "./date.js";

export const getCurrentManagerMonth = (date = new Date()) =>
  getDateKeyInTimeZone(date, "Asia/Dhaka").slice(0, 7);

export const isValidManagerMonth = (month) => {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 1, 1));
  return date.getUTCFullYear() === year && date.getUTCMonth() === value - 1;
};

export const getManagerAssignmentStatus = ({ assignment, currentMonth }) => {
  if (assignment.settledAt) {
    return assignment.closureReason === "replaced" ? "replaced" : "completed";
  }
  if (!assignment.activatedAt || currentMonth < assignment.startMonth) return "scheduled";

  const activationMonth = getDateKeyInTimeZone(assignment.activatedAt, "Asia/Dhaka").slice(0, 7);
  const endMonth = assignment.endMonth || assignment.startMonth || activationMonth;
  return currentMonth > endMonth ? "awaiting_settlement" : "active";
};

export const getRoleAfterManagerActivation = (role) => (
  role === "member" ? "manager" : role
);
