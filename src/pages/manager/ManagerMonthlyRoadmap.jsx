import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Circle, Flag, LockKeyhole } from "lucide-react";

import { apiRequest } from "../../api/client";
import styles from "../../css/ManagerMonthlyRoadmap.module.css";

const formatMoney = (value) => `৳${Number(value || 0).toLocaleString("en-BD", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})}`;

const formatMonth = (month) => {
  if (!month) return "";
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1))
    .toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

function ManagerMonthlyRoadmap({ apiBase = "/api/manager", onBack, onRetired }) {
  const reduceMotion = useReducedMotion();
  const [roadmap, setRoadmap] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retiringMonth, setRetiringMonth] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedMonth] = useState(
    () => new URLSearchParams(window.location.search).get("month") || ""
  );

  const loadRoadmap = useCallback(async () => {
    setError("");
    const query = selectedMonth ? `?month=${encodeURIComponent(selectedMonth)}` : "";
    const nextRoadmap = await apiRequest(`${apiBase}/manager-roadmap${query}`);
    setRoadmap(nextRoadmap);
  }, [apiBase, selectedMonth]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadRoadmap()
      .catch((loadError) => {
        if (active) setError(loadError?.data?.message || loadError.message || "Unable to load your manager roadmap.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadRoadmap]);

  const closeMonth = async (monthRoadmap) => {
    if (!monthRoadmap?.canCloseMonth || retiringMonth) return;
    const finalMonth = monthRoadmap.managerMonth === monthRoadmap.availableMonths?.at(-1);
    const confirmed = window.confirm(
      finalMonth
        ? `Close the ${formatMonth(monthRoadmap.managerMonth)} account? This locks its calculations and ends your manager assignment.`
        : `Close the ${formatMonth(monthRoadmap.managerMonth)} account? This locks its calculations; your next month's manager assignment will remain active.`
    );
    if (!confirmed) return;

    setRetiringMonth(monthRoadmap.managerMonth);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest(`${apiBase}/manager-roadmap`, {
        method: "POST",
        body: { month: monthRoadmap.managerMonth },
      });
      if (result.assignmentEnded) {
        onRetired?.();
        return;
      }
      setNotice(`${formatMonth(monthRoadmap.managerMonth)} account closed. Your next manager month remains active.`);
      await loadRoadmap();
    } catch (retireError) {
      const message = retireError?.data?.message || retireError.message || "Unable to close this month's account.";
      try {
        await loadRoadmap();
        setError(message);
      } catch (refreshError) {
        setError(`${message} Roadmap refresh failed: ${refreshError.message || "unknown error"}`);
      }
    } finally {
      setRetiringMonth("");
    }
  };

  if (loading) {
    return <section className={styles.page}><div className={styles.state}>Loading manager roadmap…</div></section>;
  }
  if (error && !roadmap) {
    return (
      <section className={styles.page}>
        <div className={styles.error} role="alert">{error}</div>
        <button type="button" className={styles.backButton} onClick={onBack}><ArrowLeft size={16} /> Manager menu</button>
      </section>
    );
  }

  return (
    <motion.section
      className={styles.page}
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0.12 : 0.22 }}
    >
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>MANAGER ROADMAP</span>
          <h1>Manager Roadmap</h1>
          <p>
            Complete the tasks for each assigned month, then close that month's account.
          </p>
        </div>
        {!roadmap.retired ? (
          <button type="button" className={styles.backButton} onClick={onBack}>
            <ArrowLeft size={16} /> Manager menu
          </button>
        ) : (
          <button type="button" className={styles.backButton} onClick={onRetired}>
            <ArrowLeft size={16} /> Dashboard
          </button>
        )}
      </header>

      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}

      {(roadmap.monthlyRoadmaps || [roadmap]).map((monthRoadmap) => (
        <section className={styles.monthSection} key={monthRoadmap.managerMonth}>
          <h2>{formatMonth(monthRoadmap.managerMonth)} {monthRoadmap.managerType === "sub" ? "Sub " : ""}Manager Tasks</h2>
          <section className={`${styles.progressCard} ${monthRoadmap.canCloseMonth || monthRoadmap.monthClosed ? styles.complete : ""}`}>
            <span className={styles.progressIcon}>
              {monthRoadmap.monthClosed ? <LockKeyhole size={21} /> : <Flag size={21} />}
            </span>
            <div>
              <strong>
                {monthRoadmap.monthClosed
                  ? "This month's account is closed"
                  : monthRoadmap.canCloseMonth
                    ? "All monthly tasks complete"
                    : "Monthly work in progress"}
              </strong>
              <p>
                {monthRoadmap.monthClosed
                  ? "This month's calculations are final and locked."
                  : `${monthRoadmap.tasks.filter((task) => task.completed).length} of ${monthRoadmap.tasks.length} tasks completed.`}
              </p>
            </div>
          </section>

          <section className={styles.taskList} aria-label={`${formatMonth(monthRoadmap.managerMonth)} manager tasks`}>
            {monthRoadmap.tasks.map((task, index) => (
              <motion.article
                className={`${styles.taskCard} ${task.completed ? styles.taskComplete : ""}`}
                key={task.id}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: reduceMotion ? 0 : index * 0.06 }}
              >
                <span className={styles.taskStatus}>
                  {task.completed
                    ? <CheckCircle2 size={21} />
                    : <Circle size={21} />}
                </span>
                <div className={styles.taskCopy}>
                  <strong>{task.title}</strong>
                  <p>{task.description}</p>
                  {task.id === "settle-credit-payment" ? (
                    <small>
                      {task.outstanding > 0
                        ? `${formatMoney(task.outstanding)} remaining`
                        : "All market credit for this month is settled."}
                    </small>
                  ) : ["collect-monthly-basic", "settle-outstanding-payment"].includes(task.id) ? (
                    <small>
                      {task.completedCount} / {task.totalCount} members paid
                      {task.outstanding > 0 ? ` · ${formatMoney(task.outstanding)} remaining` : ""}
                    </small>
                  ) : null}
                  {task.id === "next-month-billing" && (
                    <small>{task.completedCount} / {task.totalCount} member billing rows saved</small>
                  )}
                </div>
                <span className={`${styles.taskBadge} ${task.completed ? styles.badgeComplete : ""}`}>
                  {task.completed ? "Complete" : "Pending"}
                </span>
              </motion.article>
            ))}
          </section>

          <footer className={styles.retirementBar}>
            <div>
              <LockKeyhole size={18} />
              <span>
                {monthRoadmap.monthClosed
                  ? "This month's manager tasks are finalized."
                  : monthRoadmap.managerMonth === monthRoadmap.availableMonths?.at(-1)
                    ? "Closing this final month ends your manager assignment."
                    : "Closing this month locks its bill and keeps later manager months active."}
              </span>
            </div>
            <button
              type="button"
              disabled={!monthRoadmap.canCloseMonth || Boolean(retiringMonth)}
              onClick={() => closeMonth(monthRoadmap)}
            >
              <LockKeyhole size={17} />
              {monthRoadmap.monthClosed
                ? "Month Closed"
                : retiringMonth === monthRoadmap.managerMonth
                  ? "Closing…"
                  : "Close This Month's Account"}
            </button>
          </footer>
        </section>
      ))}
    </motion.section>
  );
}

export default ManagerMonthlyRoadmap;
