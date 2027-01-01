import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  LockKeyhole,
  RefreshCw,
  ReceiptText,
  Utensils,
  Wallet,
} from "lucide-react";

import { apiRequest } from "../api/client";
import styles from "../css/Balance.module.css";

const formatMoney = (value) => `৳${Number(value || 0).toLocaleString("en-BD", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})}`;

const formatMonth = (month) => {
  if (!month) return "Monthly payment";
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1))
    .toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

const formatDate = (date) => {
  if (!date) return "Date not recorded";
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day))
    .toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

const BILL_ITEMS = [
  ["House rent", "houseRent"],
  ["Wi-Fi", "wifiAmount"],
  ["Electricity", "electricityAmount"],
  ["Gas", "gasAmount"],
  ["Khala", "khalaAmount"],
  ["Other", "otherAmount"],
  ["Feast meal", "feastMealAmount"],
];

function SummaryCard({ icon: Icon, label, value, note, tone = "default", reduceMotion, index }) {
  const toneClass = tone === "warning"
    ? styles.summaryWarning
    : tone === "success"
      ? styles.summarySuccess
      : "";
  return (
    <motion.article
      className={`${styles.summaryCard} ${toneClass}`}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: reduceMotion ? 0 : index * 0.05 }}
    >
      <span className={styles.summaryIcon}><Icon size={19} /></span>
      <span className={styles.summaryLabel}>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </motion.article>
  );
}

function BillCard({ bill, expanded, onToggle, reduceMotion }) {
  const status = bill.remaining <= 0
    ? "Paid"
    : bill.totalPaid > 0
      ? "Partially paid"
      : "Due";
  const StatusIcon = status === "Paid" ? CheckCircle2 : Clock3;

  return (
    <motion.article
      layout
      className={`${styles.billCard} ${expanded ? styles.billExpanded : ""}`}
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <button
        type="button"
        className={styles.billButton}
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <span className={styles.billIcon}><ReceiptText size={20} /></span>
        <span className={styles.billHeading}>
          <strong>{formatMonth(bill.billingMonth)}</strong>
          <small>Calculated from {formatMonth(bill.sourceMonth)}</small>
        </span>
        <span className={`${styles.billStatus} ${status === "Paid" ? styles.statusPaid : status === "Due" ? styles.statusDue : styles.statusPartial}`}>
          <StatusIcon size={14} />{status}
        </span>
        <span className={styles.billAmount}>
          <strong>{formatMoney(bill.remaining)}</strong>
          <small>remaining</small>
        </span>
        <ChevronDown className={`${styles.billChevron} ${expanded ? styles.rotated : ""}`} size={18} />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            className={styles.billDetails}
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.12 : 0.2 }}
          >
            <div className={styles.billTotals}>
              <div><span>Total bill</span><strong>{formatMoney(bill.basicPayment)}</strong></div>
              <div><span>Paid so far</span><strong>{formatMoney(bill.totalPaid)}</strong></div>
              <div className={styles.billRemaining}><span>Still due</span><strong>{formatMoney(bill.remaining)}</strong></div>
            </div>

            <div className={styles.detailSection}>
              <h3>Bill breakdown</h3>
              {BILL_ITEMS.map(([label, key]) => (
                <div className={styles.detailRow} key={key}>
                  <span>{label}</span><strong>{formatMoney(bill.breakdown?.[key])}</strong>
                </div>
              ))}
              <div className={styles.detailRow}>
                <span>Meal rate</span>
                <strong>{formatMoney(bill.mealRate)}</strong>
              </div>
              <div className={styles.detailRow}>
                <span>Meals · actual / minimum / counted</span>
                <strong>{bill.mealCount} / {bill.minimumMealCount} / {bill.countedMealCount}</strong>
              </div>
              <div className={styles.detailRow}>
                <span>Meal deposit · {formatMonth(bill.sourceMonth)}</span>
                <strong>{formatMoney(bill.mealDeposit)}</strong>
              </div>
              <div className={styles.detailRow}>
                <span>Meal balance · {formatMonth(bill.sourceMonth)}</span>
                <strong>{formatMoney(bill.mealBalance)}</strong>
              </div>
              <div className={styles.detailRow}>
                <span>Rice remaining</span>
                <strong>{Number(bill.riceBalance || 0).toLocaleString("en-BD", { maximumFractionDigits: 4 })} pots</strong>
              </div>
            </div>

            <div className={styles.paymentHistory}>
              <h3>Recorded payments</h3>
              {bill.payments.length ? bill.payments.map((payment) => (
                <div className={styles.paymentRow} key={payment.id}>
                  <span><ArrowDownLeft size={15} />{formatDate(payment.date)}</span>
                  <strong>{formatMoney(payment.amount)}</strong>
                </div>
              )) : (
                <p>No payments have been recorded for this bill yet.</p>
              )}
              {bill.lockedAt && <small className={styles.lockedNote}><LockKeyhole size={13} /> Finalized bill</small>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

export default function Balance() {
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState(null);
  const [selectedBalanceMonth, setSelectedBalanceMonth] = useState(
    () => new URLSearchParams(window.location.search).get("month") || ""
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedBill, setExpandedBill] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    apiRequest("/api/member/balance")
      .then((result) => {
        if (!active) return;
        setData(result);
        const availableMonths = new Set([
          result.meta?.currentMonth,
          ...Object.keys(result.mealDepositsByMonth || {}),
          ...(result.bills || []).map((bill) => bill.sourceMonth),
        ].filter(Boolean));
        const requestedMonth = new URLSearchParams(window.location.search).get("month");
        setSelectedBalanceMonth(
          availableMonths.has(requestedMonth)
            ? requestedMonth
            : result.meta?.currentMonth || result.bills?.[0]?.billingMonth || ""
        );
      })
      .catch((loadError) => {
        if (active) setError(loadError?.data?.message || loadError.message || "Unable to load your balance.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  if (loading) {
    return (
      <section className={styles.pageState}>
        <span className={styles.stateSpinner}><RefreshCw size={21} /></span>
        <strong>Loading your balance</strong>
        <p>Gathering deposits and published monthly bills…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className={styles.pageState}>
        <span className={`${styles.stateSpinner} ${styles.stateError}`}><Wallet size={21} /></span>
        <strong>Balance unavailable</strong>
        <p>{error}</p>
        <button type="button" className={styles.retryButton} onClick={() => setAttempt((value) => value + 1)}>
          <RefreshCw size={16} /> Try again
        </button>
      </section>
    );
  }

  const { summary, bills, deposits, pendingBill } = data;
  const availableBalanceMonths = [...new Set([
    data.meta.currentMonth,
    ...Object.keys(data.mealDepositsByMonth || {}),
    ...bills.map((bill) => bill.sourceMonth),
  ].filter(Boolean))].sort((left, right) => right.localeCompare(left));
  const selectedBill = bills.find((bill) => bill.sourceMonth === selectedBalanceMonth) || null;
  const mealAccountMonth = selectedBalanceMonth || data.meta.currentMonth;
  const mealAccountDeposits = data.mealDepositsByMonth?.[mealAccountMonth] ??
    (mealAccountMonth === data.meta.currentMonth ? summary.currentMonthDeposited : 0);

  return (
    <motion.main
      className={styles.balancePage}
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
    >
      <header className={styles.pageHeader}>
        <div>
          <span className={styles.eyebrow}>PERSONAL FINANCES</span>
          <h1>Your Balance</h1>
          <p>Deposits, meal account and Monthly Basic Payment at a glance.</p>
        </div>
        <span className={styles.headerIcon}><Wallet size={23} /></span>
      </header>

      <motion.section
        className={styles.balanceHero}
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
      >
        <div className={styles.heroTop}>
          <span><CalendarDays size={17} /> MONTHLY PERSONAL TOTALS</span>
          {availableBalanceMonths.length > 1 && (
            <label className={styles.monthPicker}>
              <span className={styles.visuallyHidden}>Choose a balance month</span>
              <select
                value={mealAccountMonth}
                onChange={(event) => setSelectedBalanceMonth(event.target.value)}
                aria-label="Choose a balance month"
              >
                {availableBalanceMonths.map((month) => (
                  <option value={month} key={month}>
                    {formatMonth(month)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {selectedBill ? (
          <>
            <p className={styles.calculationCaption}>
              {formatMonth(mealAccountMonth)} meal account · {formatMonth(selectedBill.billingMonth)} Monthly Basic Payment
              {" "}(calculated from {formatMonth(selectedBill.sourceMonth)})
            </p>
            <div className={styles.monthAmounts}>
              <div>
                <span><Utensils size={15} /> Meals deposited</span>
                <strong>{formatMoney(mealAccountDeposits)}</strong>
                <small>During {formatMonth(mealAccountMonth)}</small>
              </div>
              <div>
                <span><ArrowUpRight size={15} /> Monthly Basic paid</span>
                <strong>{formatMoney(selectedBill.totalPaid)}</strong>
                <small>Of {formatMoney(selectedBill.basicPayment)} total bill</small>
              </div>
            </div>
          </>
        ) : (
          <>
            <p className={styles.calculationCaption}>No published monthly calculation is available yet.</p>
            <div className={styles.monthAmounts}>
              <div>
                <span><Utensils size={15} /> Meals deposited this month</span>
                <strong>{formatMoney(mealAccountDeposits)}</strong>
                <small>During {formatMonth(mealAccountMonth)}</small>
              </div>
              <div>
                <span><ArrowUpRight size={15} /> Monthly Basic paid</span>
                <strong>—</strong>
                <small>Shown after the bill is published</small>
              </div>
            </div>
          </>
        )}
        <div className={styles.heroBottom}>
          <span><ArrowDownLeft size={15} /> {formatMoney(summary.totalDeposited)} all-time meal deposits</span>
          <span><CircleDollarSign size={15} /> {formatMoney(selectedBill?.remaining ?? summary.outstandingBasicPayment)} {selectedBill ? "remaining on this bill" : "total bill due"}</span>
        </div>
      </motion.section>

      <section className={styles.summaryGrid} aria-label="Balance summary">
        <SummaryCard
          icon={Wallet}
          label="Deposited this month"
          value={formatMoney(summary.currentMonthDeposited)}
          note={`${summary.currentMonthDepositCount} deposits this month`}
          reduceMotion={reduceMotion}
          index={0}
        />
        <SummaryCard
          icon={ReceiptText}
          label="Monthly Basic Payment due"
          value={formatMoney(summary.outstandingBasicPayment)}
          note={`${summary.publishedBillCount} published bills`}
          tone={summary.outstandingBasicPayment > 0 ? "warning" : "success"}
          reduceMotion={reduceMotion}
          index={1}
        />
        <SummaryCard
          icon={ArrowUpRight}
          label="Monthly bill payments"
          value={formatMoney(summary.totalBasicPaymentPaid)}
          note="Collected by your manager"
          reduceMotion={reduceMotion}
          index={2}
        />
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHeading}>
          <div>
            <span className={styles.eyebrow}>MONTHLY ACCOUNT</span>
            <h2>Monthly Basic Payment</h2>
            <p>Published bills and payment progress</p>
          </div>
          <span className={styles.sectionIcon}><ReceiptText size={19} /></span>
        </div>

        {pendingBill && (
          <motion.div
            className={styles.pendingBill}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <span className={styles.pendingIcon}><Clock3 size={18} /></span>
            <div>
              <strong>{formatMonth(pendingBill.month)} bill not published</strong>
              <p>It will appear here after the manager publishes the completed calculation.</p>
            </div>
          </motion.div>
        )}

        {bills.length ? (
          <div className={styles.billList}>
            {bills.map((bill) => (
              <BillCard
                key={bill.billingMonth}
                bill={bill}
                expanded={expandedBill === bill.billingMonth}
                onToggle={() => setExpandedBill(
                  expandedBill === bill.billingMonth ? null : bill.billingMonth
                )}
                reduceMotion={reduceMotion}
              />
            ))}
          </div>
        ) : !pendingBill ? (
          <div className={styles.emptyState}>
            <ReceiptText size={22} />
            <strong>No published monthly bills yet</strong>
            <p>Published bills and any remaining amount will show up here.</p>
          </div>
        ) : null}
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHeading}>
          <div>
            <span className={styles.eyebrow}>MEAL FUND</span>
            <h2>Deposit history</h2>
            <p>Your 30 most recent meal deposits</p>
          </div>
          <span className={styles.sectionIcon}><CalendarDays size={19} /></span>
        </div>

        {deposits.length ? (
          <div className={styles.depositList}>
            {deposits.map((deposit, index) => (
              <motion.article
                className={styles.depositRow}
                key={deposit.id}
                initial={reduceMotion ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.18, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.2) }}
              >
                <span className={styles.depositIcon}><ArrowDownLeft size={17} /></span>
                <span className={styles.depositCopy}>
                  <strong>Meal deposit</strong>
                  <small>{formatDate(deposit.date)}</small>
                </span>
                <strong className={styles.depositAmount}>{formatMoney(deposit.amount)}</strong>
              </motion.article>
            ))}
          </div>
        ) : (
          <div className={styles.emptyState}>
            <Utensils size={22} />
            <strong>No meal deposits recorded</strong>
            <p>Once a deposit is recorded by the manager, it will appear here.</p>
          </div>
        )}
        {deposits.length > 0 && (
          <p className={styles.historyFootnote}>
            Showing {deposits.length} of {summary.depositCount} deposits.
          </p>
        )}
      </section>

      <div className={styles.bottomSpace} />
    </motion.main>
  );
}
