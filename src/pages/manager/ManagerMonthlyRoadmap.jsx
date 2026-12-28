import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Circle, Flag, LockKeyhole, LogOut } from "lucide-react";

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
  const [retiring, setRetiring] = useState(false);
  const [error, setError] = useState("");

  const loadRoadmap = useCallback(async () => {
    setError("");
    setRoadmap(await apiRequest(`${apiBase}/manager-roadmap`));
  }, [apiBase]);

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

  const retire = async () => {
    if (!roadmap?.canRetire || retiring) return;
    const confirmed = window.confirm(
      `Retire from the ${formatMonth(roadmap.managerMonth)} manager term? This finalizes the ${formatMonth(roadmap.billingMonth)} bill and locks its calculations.`
    );
    if (!confirmed) return;

    setRetiring(true);
    setError("");
    try {
      const result = await apiRequest(`${apiBase}/manager-roadmap`, { method: "POST" });
      setRoadmap((current) => ({
        ...current,
        canRetire: false,
        retired: true,
        lockedAt: result.lockedAt,
      }));
    } catch (retireError) {
      const message = retireError?.data?.message || retireError.message || "Unable to complete manager retirement.";
      try {
        await loadRoadmap();
        setError(message);
      } catch (refreshError) {
        setError(`${message} Roadmap refresh failed: ${refreshError.message || "unknown error"}`);
      }
    } finally {
      setRetiring(false);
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
          <h1>{formatMonth(roadmap.managerMonth)} Manager Tasks</h1>
          <p>Complete every task before finalizing the {formatMonth(roadmap.billingMonth)} Monthly Basic Payment.</p>
        </div>
        {!roadmap.retired && (
          <button type="button" className={styles.backButton} onClick={onBack}>
            <ArrowLeft size={16} /> Manager menu
          </button>
        )}
        {roadmap.retired && (
          <button type="button" className={styles.backButton} onClick={onRetired}>
            <ArrowLeft size={16} /> Dashboard
          </button>
        )}
      </header>

      <section className={`${styles.progressCard} ${roadmap.canRetire || roadmap.retired ? styles.complete : ""}`}>
        <span className={styles.progressIcon}>
          {roadmap.retired ? <LockKeyhole size={21} /> : <Flag size={21} />}
        </span>
        <div>
          <strong>
            {roadmap.retired
              ? "Manager retirement complete"
              : roadmap.canRetire
                ? "All monthly tasks complete"
                : "Monthly work in progress"}
          </strong>
          <p>
            {roadmap.retired
              ? "This month's published calculation is final and locked."
              : `${roadmap.tasks.filter((task) => task.completed).length} of ${roadmap.tasks.length} tasks completed.`}
          </p>
        </div>
      </section>

      <section className={styles.taskList} aria-label="Monthly manager tasks">
        {roadmap.tasks.map((task, index) => (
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
              {task.id === "collect-monthly-basic" && (
                <small>
                  {task.completedCount} / {task.totalCount} members paid
                  {task.outstanding > 0 ? ` · ${formatMoney(task.outstanding)} remaining` : ""}
                </small>
              )}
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

      {error && <p className={styles.error} role="alert">{error}</p>}

      <footer className={styles.retirementBar}>
        <div>
          <LogOut size={18} />
          <span>
            {roadmap.retired
              ? "Your manager assignment has ended."
              : "Retiring locks this published bill and ends your manager assignment."}
          </span>
        </div>
        <button
          type="button"
          disabled={!roadmap.canRetire || retiring || roadmap.retired}
          onClick={retire}
        >
          <LockKeyhole size={17} />
          {roadmap.retired ? "Retired" : retiring ? "Retiring…" : "Retire from Manager"}
        </button>
      </footer>
    </motion.section>
  );
}

export default ManagerMonthlyRoadmap;
