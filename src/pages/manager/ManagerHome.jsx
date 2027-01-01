import { motion } from "framer-motion";
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  ClipboardCheck,
  ChevronDown,
  CookingPot,
  CreditCard,
  FileCheck2,
  HandCoins,
  ListChecks,
  ReceiptText,
  WalletCards,
  Utensils,
} from "lucide-react";

import styles from "../../css/ManagerMealManagement.module.css";
import { getRiceManagementText } from "../../i18n/riceManagement.js";

const riceText = getRiceManagementText();

const formatManagerMonth = (month) => {
  if (!month) return "";
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1))
    .toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

function ManagerHome({
  isSubManager = false,
  managerMonths = [],
  selectedManagerMonth = "",
  onManagerMonthChange,
  onOpenMealManagement,
  onOpenCheckIns,
  onOpenMealBalance,
  onOpenRiceManagement,
  onOpenMealExpenses,
  onOpenCreditPayments,
  onOpenNextMonthBilling,
  onOpenMonthlyBasicOverview,
  onOpenMonthlyBasicPayments,
  onOpenMonthlyRoadmap,
}) {
  return (
    <motion.section
      className={styles.page}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22 }}
    >
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleRow}>
          <span className={styles.pageIcon}><BriefcaseBusiness size={21} /></span>
          <div>
            <span className={styles.eyebrow}>MANAGER</span>
            <h1>Manager Dashboard</h1>
            <p>Your management workspace and meal tools.</p>
          </div>
        </div>
      </header>

      {managerMonths.length > 1 && (
        <section className={styles.managerMonthCard} aria-label="Manager month selection">
          <div className={styles.managerMonthIntro}>
            <span className={styles.managerMonthIcon} aria-hidden="true">
              <CalendarDays size={18} />
            </span>
            <span className={styles.managerMonthCopy}>
              <span className={styles.managerMonthEyebrow}>ASSIGNED PERIOD</span>
              <strong>Manager month</strong>
              <small>Choose the month for your manager tools.</small>
            </span>
          </div>
          <label className={styles.managerMonthSelect}>
            <span className={styles.visuallyHidden}>Select manager month</span>
            <select
              value={selectedManagerMonth || managerMonths[0]}
              onChange={(event) => onManagerMonthChange?.(event.target.value)}
            >
              {managerMonths.map((month) => (
                <option key={month} value={month}>{formatManagerMonth(month)}</option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </label>
        </section>
      )}

      <div className={styles.optionList}>
        <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenCheckIns}
        >
          <span className={styles.optionIcon}><ClipboardCheck size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Meal Check-ins</strong>
            <small>Review member requests, record meals served, and confirm actuals.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>
        <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenMealManagement}
        >
          <span className={styles.optionIcon}><Utensils size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Meal Management</strong>
            <small>Manage personal meal information and view member meal records.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>
        <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenRiceManagement}
        >
          <span className={styles.optionIcon}><CookingPot size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>{riceText.menuTitle}</strong>
            <small>{riceText.menuDescription}</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>
        {!isSubManager && <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenMealBalance}
        >
          <span className={styles.optionIcon}><HandCoins size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Meal Balance</strong>
            <small>Review member deposits and manage meal funds.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>}
        {!isSubManager && <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenMealExpenses}
        >
          <span className={styles.optionIcon}><ReceiptText size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Meal Expenses</strong>
            <small>Record market purchases, outstanding credit, and current meal funds.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>}
        <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenCreditPayments}
        >
          <span
            className={`${styles.optionIcon} ${styles.bottomManagerIcon}`}
            style={{ color: "#f2763a" }}
          >
            <CreditCard size={21} style={{ color: "#f2763a", stroke: "#f2763a" }} />
          </span>
          <span className={styles.optionCopy}>
            <strong>Credit Payments</strong>
            <small>Record payments and review outstanding market credit.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>
        {!isSubManager && <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenNextMonthBilling}
        >
          <span
            className={`${styles.optionIcon} ${styles.bottomManagerIcon}`}
            style={{ color: "#f2763a" }}
          >
            <WalletCards size={21} style={{ color: "#f2763a", stroke: "#f2763a" }} />
          </span>
          <span className={styles.optionCopy}>
            <strong>Next Month Billing</strong>
            <small>Prepare and save upcoming member-wise WiFi, electricity, gas, and Khala charges.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>}
        {!isSubManager && <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenMonthlyBasicOverview}
        >
          <span className={styles.optionIcon}><FileCheck2 size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Monthly Basic Payment Preview</strong>
            <small>Review meal rates, rice balances, member additions, and publish the monthly overview.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>}
        {!isSubManager && <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenMonthlyBasicPayments}
        >
          <span className={styles.optionIcon}><HandCoins size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Monthly Basic Payment Collection</strong>
            <small>Track published bills, record member payments, and review outstanding amounts.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>}
        <button
          className={`${styles.optionCard} ${styles.managerDashboardCard}`}
          type="button"
          onClick={onOpenMonthlyRoadmap}
        >
          <span className={styles.optionIcon}><ListChecks size={21} /></span>
          <span className={styles.optionCopy}>
            <strong>Manager Roadmap</strong>
            <small>Track each assigned month's tasks and close its account when complete.</small>
          </span>
          <ArrowRight size={19} className={styles.optionArrow} />
        </button>
      </div>
    </motion.section>
  );
}

export default ManagerHome;
