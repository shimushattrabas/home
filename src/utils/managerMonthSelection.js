export const getCurrentManagerMonth = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return year && month ? `${year}-${month}` : "";
};

export const getPreferredManagerMonth = (months = [], now = new Date()) => {
  const currentMonth = getCurrentManagerMonth(now);
  return months.find((month) => month === currentMonth) ||
    months.filter((month) => month <= currentMonth).at(-1) ||
    months[0] ||
    "";
};
