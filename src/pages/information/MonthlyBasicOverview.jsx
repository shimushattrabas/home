import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, FileDown, ReceiptText } from "lucide-react";

import { apiRequest } from "../../api/client";
import styles from "../../css/MonthlyBasicOverview.module.css";

const formatMoney = (value) => `৳${Number(value || 0).toLocaleString("en-BD", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})}`;
const formatRice = (value) => Number(value || 0).toLocaleString("en-BD", { maximumFractionDigits: 4 });
const formatMonth = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1))
    .toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

function MonthlyPaymentDetails({ member, reduceMotion }) {
  const amounts = [
    ["House rent", formatMoney(member.houseRent)],
    ["WiFi", formatMoney(member.wifiAmount)],
    ["Electricity", formatMoney(member.electricityAmount)],
    ["Gas", formatMoney(member.gasAmount)],
    ["Khala", formatMoney(member.khalaAmount)],
    ["Other", formatMoney(member.otherAmount)],
    ["Minimum meals", member.minimumMealCount],
    ["Actual meals", member.mealCount],
    ["Counted meals", member.countedMealCount],
    ["Feast meal", formatMoney(member.feastMealAmount)],
    ["Meal cost", formatMoney(member.mealCost)],
    ["Rice consumed", formatRice(member.riceConsumed)],
    ["Rice deposited", formatRice(member.riceDeposited)],
    ["Rice remaining", formatRice(member.riceBalance)],
    ["Meal deposit", formatMoney(member.mealDeposit)],
    ["Meal remaining", formatMoney(member.mealBalance)],
    ["Meal rate", formatMoney(member.mealRate)],
    ["Basic payment", formatMoney(member.basicPayment)],
  ];

  return (
    <>
      <motion.header
        className={styles.header}
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
      >
        <div>
          <span className={styles.eyebrow}>MONTHLY BASIC PAYMENT</span>
          <h1>{member.nameSnapshot}</h1>
          <p>{member.memberIdSnapshot} · Block {member.block} · Room {member.roomSnapshot}</p>
        </div>
      </motion.header>
      <section className={styles.summaryGrid}>
        {amounts.map(([label, amount], index) => (
          <motion.article
            key={label}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.25) }}
          >
            <span>{label}</span><strong>{amount}</strong>
          </motion.article>
        ))}
      </section>
      <table className={styles.printBreakdown}>
        <tbody>
          {amounts.map(([label, amount]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function PublishedMonthlyBasicOverview({ onBack }) {
  const reduceMotion = useReducedMotion();
  const [months, setMonths] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [member, setMember] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const openPdfPrint = () => window.print();

  useEffect(() => {
    let active = true;
    apiRequest("/api/member/monthly-basic-overview")
      .then((result) => { if (active) setMonths(result.months || []); })
      .catch((loadError) => {
        if (active) setError(loadError?.data?.message || loadError.message || "Unable to load monthly payment history.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedMonth?.published) {
      setMember(null);
      setDetailError("");
      setDetailLoading(false);
      return undefined;
    }

    let active = true;
    setMember(null);
    setDetailError("");
    setDetailLoading(true);
    apiRequest(`/api/member/monthly-basic-overview/${encodeURIComponent(selectedMonth.month)}`)
      .then((result) => { if (active) setMember(result.member); })
      .catch((loadError) => {
        if (active) setDetailError(loadError?.data?.message || loadError.message || "Unable to load this monthly payment.");
      })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedMonth]);

  if (loading) return <section className={styles.page}><div className={styles.state}>Loading monthly payment history…</div></section>;
  if (error) {
    return (
      <section className={styles.page}>
        <motion.div
          className={styles.stateError}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <strong>Monthly payment history unavailable</strong>
          <span>{error}</span>
        </motion.div>
        <button type="button" className={styles.backButton} onClick={onBack}><ArrowLeft size={16} /> Information</button>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      {selectedMonth?.published && member && (
        <header className={styles.printHeader}>
          <strong>শিমু ছাত্রাবাস</strong>
          <h1>Monthly Basic Payment</h1>
          <span>
            {formatMonth(selectedMonth.month)} · {member.nameSnapshot} · Block {member.block} · Room {member.roomSnapshot}
          </span>
        </header>
      )}
      <motion.header
        className={styles.header}
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
      >
        <div>
          <span className={styles.eyebrow}>MONTHLY BASIC PAYMENT</span>
          <h1>{selectedMonth ? formatMonth(selectedMonth.month) : "Payment history"}</h1>
          <p>
            {selectedMonth
              ? `Calculated from ${formatMonth(selectedMonth.sourceMonth)} meal records.`
              : "Choose a month to view its published payment record."}
          </p>
        </div>
        <div className={styles.headerActions}>
          {selectedMonth?.published && member && (
            <motion.button
              type="button"
              className={styles.backButton}
              onClick={openPdfPrint}
              whileHover={reduceMotion ? undefined : { y: -1 }}
              whileTap={reduceMotion ? undefined : { scale: 0.98 }}
            >
              <FileDown size={16} /> Export PDF
            </motion.button>
          )}
          <motion.button
            type="button"
            className={styles.backButton}
            onClick={selectedMonth ? () => setSelectedMonth(null) : onBack}
            whileHover={reduceMotion ? undefined : { y: -1 }}
            whileTap={reduceMotion ? undefined : { scale: 0.98 }}
          >
            <ArrowLeft size={16} /> {selectedMonth ? "All months" : "Information"}
          </motion.button>
        </div>
      </motion.header>

      <AnimatePresence mode="wait" initial={false}>
        {!selectedMonth ? (
          <motion.section
            className={styles.monthList}
            aria-label="Monthly basic payment records"
            key="monthly-payment-list"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
          >
            {months.length ? months.map((item, index) => (
              <motion.button
                type="button"
                className={styles.monthCard}
                key={item.month}
                onClick={() => setSelectedMonth(item)}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                whileHover={reduceMotion ? undefined : { y: -2 }}
                whileTap={reduceMotion ? undefined : { scale: 0.99 }}
                transition={{ duration: 0.2, delay: reduceMotion ? 0 : Math.min(index * 0.04, 0.24) }}
              >
                <span className={styles.monthIcon}><ReceiptText size={20} /></span>
                <span className={styles.monthText}>
                  <strong>{formatMonth(item.month)} Monthly Basic Payment</strong>
                  <small>
                    {item.published
                      ? `Published · Calculated from ${formatMonth(item.sourceMonth)}`
                      : `Not published yet · Calculated from ${formatMonth(item.sourceMonth)}`}
                  </small>
                </span>
                <ArrowRight className={styles.monthArrow} size={18} />
              </motion.button>
            )) : (
              <motion.div
                className={styles.state}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                No monthly payment records are available yet.
              </motion.div>
            )}
          </motion.section>
        ) : !selectedMonth.published ? (
          <motion.section
            className={styles.pendingMonth}
            role="status"
            key={`pending-${selectedMonth.month}`}
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
          >
            <ReceiptText size={24} />
            <strong>This month’s payment has not been published yet.</strong>
            <p>The report will appear here after the manager completes and publishes the monthly calculations.</p>
          </motion.section>
        ) : detailLoading ? (
          <motion.div
            className={styles.state}
            key={`loading-${selectedMonth.month}`}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            Loading {formatMonth(selectedMonth.month)} payment…
          </motion.div>
        ) : detailError ? (
          <motion.div
            className={styles.stateError}
            role="alert"
            key={`error-${selectedMonth.month}`}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            {detailError}
          </motion.div>
        ) : member ? (
          <motion.div
            key={`details-${selectedMonth.month}`}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
          >
            <MonthlyPaymentDetails member={member} reduceMotion={reduceMotion} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
