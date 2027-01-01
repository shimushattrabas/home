import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronRight,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";

import { apiRequest } from "../../api/client";
import defaultProfileImage from "../../assets/profile.png";
import styles from "../../css/AdminManagerManagement.module.css";

const STATUS_LABELS = {
  scheduled: "Scheduled",
  active: "Active",
  awaiting_settlement: "Awaiting Monthly Settlement",
};

const formatMonth = (month) => {
  if (!month) return "Not recorded";
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

const formatPersonMeta = (person) => [
  person.memberId,
  person.block ? `Block ${person.block}` : "",
  person.room ? `Room ${person.room}` : "",
].filter(Boolean).join(" · ");

const nextMonth = (month) => {
  if (!month) return "";
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value, 1)).toISOString().slice(0, 7);
};

const resolveImageUrl = (value) => {
  if (!value || typeof value !== "string") return "";
  if (/^https?:\/\//i.test(value) || value.startsWith("data:") || value.startsWith("blob:")) return value;
  const apiBase = (
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV ? "http://localhost:5000" : "")
  ).replace(/\/+$/, "");
  return apiBase ? `${apiBase}${value.startsWith("/") ? "" : "/"}${value}` : value;
};

function PersonAvatar({ person, className }) {
  const [failed, setFailed] = useState(false);
  const image = resolveImageUrl(person.profileImage);
  useEffect(() => setFailed(false), [image]);

  return (
    <span className={className}>
      {image && !failed ? (
        <img src={image} alt="" onError={() => setFailed(true)} />
      ) : (
        <img src={defaultProfileImage} alt="" />
      )}
    </span>
  );
}

function ManagerManagement({ onBack, onAssignmentSaved }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [startMonth, setStartMonth] = useState("");
  const [endMonth, setEndMonth] = useState("");
  const [selectedBlock, setSelectedBlock] = useState("A");
  const [selectedManagerType, setSelectedManagerType] = useState("main");
  const [viewMonth, setViewMonth] = useState("");
  const [replacingAssignment, setReplacingAssignment] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest("/api/admin/manager-assignments");
      setData(result);
      setStartMonth((current) => current || result.currentMonth || "");
      setEndMonth((current) => current || result.currentMonth || "");
      setViewMonth((current) => current || result.currentMonth || "");
    } catch (err) {
      setError(err?.data?.message || err.message || "Unable to load manager assignments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const candidates = data?.candidates || [];
  const canExtendCandidate = (candidate) => (
    !replacingAssignment &&
    candidate.existingAssignmentBlock === selectedBlock &&
    startMonth === nextMonth(candidate.existingAssignmentEndMonth)
  );
  const eligibleCandidates = candidates.filter((candidate) => (
    candidate.eligible &&
    (!candidate.assigned || (
      canExtendCandidate(candidate)
    )) &&
    (candidate.role === "admin"
      ? !candidate.block || candidate.block === selectedBlock
      : candidate.block === selectedBlock)
  ));
  const selectedPerson = useMemo(
    () => eligibleCandidates.find((candidate) => candidate.accountId === selectedAccountId) || null,
    [eligibleCandidates, selectedAccountId]
  );
  const visibleManagers = useMemo(
    () => (data?.managers || []).filter((manager) => (
      (manager.startMonth <= viewMonth &&
        (manager.endMonth || manager.startMonth) >= viewMonth) ||
      (manager.legacy && viewMonth === data?.currentMonth)
    )),
    [data, viewMonth]
  );
  const managerTypeForMonth = (manager) => (
    manager.managerTypeByMonth?.find((entry) => entry.month === viewMonth)?.managerType ||
    manager.managerType ||
    "main"
  );
  const expectedStatus = startMonth && data?.currentMonth
    ? replacingAssignment
      ? replacingAssignment.status === "active" ? "Active" : "Scheduled"
      : selectedPerson?.assigned
        ? STATUS_LABELS[selectedPerson.existingAssignmentStatus] || "Active"
        : startMonth === data.currentMonth &&
          selectedPerson?.canStartCurrentMonthByBlock?.[selectedBlock]
          ? "Active"
          : "Scheduled"
    : "";

  const openAddDialog = () => {
    setSelectedAccountId("");
    setStartMonth(data?.currentMonth || "");
    setEndMonth(data?.currentMonth || "");
    setSelectedBlock("A");
    setSelectedManagerType("main");
    setReplacingAssignment(null);
    setReviewing(false);
    setFormError("");
    setShowAddDialog(true);
  };

  const closeAddDialog = () => {
    if (saving) return;
    setShowAddDialog(false);
    setReviewing(false);
    setReplacingAssignment(null);
    setFormError("");
  };

  const openReplaceDialog = (assignment) => {
    setSelectedAccountId("");
    setStartMonth(assignment.startMonth);
    setEndMonth(assignment.endMonth || assignment.startMonth);
    setSelectedBlock(assignment.assignmentBlock);
    setSelectedManagerType(managerTypeForMonth(assignment));
    setReplacingAssignment(assignment);
    setReviewing(false);
    setFormError("");
    setShowAddDialog(true);
  };

  const reviewAssignment = (event) => {
    event.preventDefault();
    setFormError("");
    if (
      !selectedPerson ||
      !selectedPerson.eligible ||
      (selectedPerson.assigned && !canExtendCandidate(selectedPerson))
    ) {
      setFormError("Select an eligible person who does not already have an unsettled assignment.");
      return;
    }
    if (!startMonth || startMonth < data.currentMonth) {
      setFormError("Choose the current month or a future month.");
      return;
    }
    if (replacingAssignment && (!endMonth || endMonth < startMonth)) {
      setFormError("End month must be the start month or a later month.");
      return;
    }
    if (!["A", "B"].includes(selectedBlock)) {
      setFormError("Choose Block A or Block B.");
      return;
    }
    const occupiedSlot = (data?.managers || []).some((manager) => (
      manager.assignmentId !== replacingAssignment?.assignmentId &&
      manager.assignmentBlock === selectedBlock &&
      manager.startMonth <= startMonth &&
      (manager.endMonth || manager.startMonth) >= startMonth
    ));
    if (occupiedSlot) {
      setFormError(`Block ${selectedBlock} already has a manager for this month. Replace that assignment instead.`);
      return;
    }
    setReviewing(true);
  };

  const saveAssignment = async () => {
    if (!selectedPerson || !startMonth) return;
    setSaving(true);
    setFormError("");
    try {
      const result = replacingAssignment
        ? await apiRequest(`/api/admin/manager-assignments/${encodeURIComponent(replacingAssignment.assignmentId)}/replace`, {
            method: "PUT",
            body: { accountId: selectedPerson.accountId, managerType: selectedManagerType, endMonth },
          })
        : await apiRequest("/api/admin/manager-assignments", {
            method: "POST",
            body: {
              accountId: selectedPerson.accountId,
              startMonth,
              endMonth: startMonth,
              block: selectedBlock,
              managerType: selectedManagerType,
            },
          });
      setShowAddDialog(false);
      setReviewing(false);
      setViewMonth(startMonth);
      setReplacingAssignment(null);
      const savedStatus = STATUS_LABELS[result.assignment.status] || "Scheduled";
      setNotice(
        `${selectedPerson.name} is ${savedStatus.toLowerCase()} as ${selectedManagerType === "sub" ? "Sub" : "Main"} Manager for Block ${selectedBlock} in ${formatMonth(startMonth)}${result.assignment.extended ? " (consecutive assignment extended)" : ""}.`
      );
      await loadData();
      try {
        await onAssignmentSaved?.();
      } catch (refreshError) {
        setNotice(
          `Manager assignment saved, but dashboard access could not be refreshed. Reload the page. ${refreshError?.message || ""}`
        );
      }
    } catch (err) {
      setFormError(err?.data?.message || err.message || "Unable to save this manager assignment.");
      setReviewing(false);
    } finally {
      setSaving(false);
    }
  };

  const changeManagerType = async (manager, managerType) => {
    if (!manager.assignmentId || managerTypeForMonth(manager) === managerType) return;
    setSaving(true);
    setFormError("");
    setNotice("");
    try {
      await apiRequest(`/api/admin/manager-assignments/${encodeURIComponent(manager.assignmentId)}/type`, {
        method: "PATCH",
        body: { managerType, month: viewMonth },
      });
      setNotice(`${manager.name} is now a ${managerType === "sub" ? "Sub" : "Main"} Manager for ${formatMonth(viewMonth)}.`);
      await loadData();
    } catch (err) {
      setNotice(err?.data?.message || err.message || "Unable to change manager type.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.section
      className={styles.page}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.24 }}
    >
      <header className={styles.header}>
        <button type="button" className={styles.backButton} onClick={onBack}>
          <ArrowLeft size={16} />
          Admin
        </button>
        <div className={styles.headingRow}>
          <div className={styles.headingIcon}><BriefcaseBusiness size={22} /></div>
          <div className={styles.headingCopy}>
            <span className={styles.eyebrow}>ADMIN CONTROLS</span>
            <h1>Manager Management</h1>
            <p>Assign and review who is responsible for hostel management.</p>
          </div>
          <button type="button" className={styles.addButton} onClick={openAddDialog} aria-label="Add manager" title="Add manager">
            <Plus size={19} />
          </button>
        </div>
      </header>

      {notice && (
        <div className={styles.notice} role="status">
          <Check size={17} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"><X size={16} /></button>
        </div>
      )}

      {loading && <div className={styles.stateCard}>Loading manager assignments...</div>}
      {!loading && error && (
        <div className={styles.stateCardError} role="alert">
          <p>{error}</p>
          <button type="button" className={styles.retryButton} onClick={loadData}>Try again</button>
        </div>
      )}
      {!loading && !error && (
        <>
          <label className={styles.viewMonth}>
            <span><CalendarDays size={15} /> Assignments for</span>
            <input
              type="month"
              value={viewMonth}
              onChange={(event) => setViewMonth(event.target.value)}
            />
          </label>

          {visibleManagers.length > 0 ? (
            <div className={styles.managerList}>
              {visibleManagers.map((manager) => (
                <article className={styles.managerCard} key={manager.assignmentId || manager.accountId}>
                <PersonAvatar person={manager} className={styles.personIcon} />
                  <div className={styles.managerCopy}>
                    <strong>{manager.name}</strong>
                    <span className={styles.personMeta}>
                      {formatPersonMeta(manager) || (manager.role === "admin" ? manager.loginId : "Member details unavailable")}
                    </span>
                    <span className={styles.assignmentMeta}>
                      {manager.assignmentBlock
                        ? `Block ${manager.assignmentBlock} · ${formatMonth(manager.startMonth)} to ${formatMonth(manager.endMonth || manager.startMonth)}`
                        : "Existing manager · start month not recorded"}
                      {manager.waitingForSettlement ? " · Waiting for previous settlement" : ""}
                      {" "}· {managerTypeForMonth(manager) === "sub" ? "Sub Manager" : "Main Manager"}
                    </span>
                  </div>
                  {manager.assignmentId && (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      disabled={saving}
                      onClick={() => changeManagerType(
                        manager,
                        managerTypeForMonth(manager) === "sub" ? "main" : "sub"
                      )}
                    >
                      Make {managerTypeForMonth(manager) === "sub" ? "Main" : "Sub"}
                    </button>
                  )}
                  {manager.assignmentId && manager.startMonth >= (data?.currentMonth || "") && (
                    <button
                      type="button"
                      className={`${styles.secondaryButton} ${styles.replaceButton}`}
                      onClick={() => openReplaceDialog(manager)}
                    >
                      Replace
                    </button>
                  )}
                  <span className={`${styles.statusBadge} ${styles[`status_${manager.status}`] || ""}`}>
                    {STATUS_LABELS[manager.status] || "Active"}
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <div className={styles.stateCard}>
              <BriefcaseBusiness size={22} />
              <strong>No assignments for {formatMonth(viewMonth)}</strong>
              <span>Use Add Manager to assign an existing member or administrator to either block.</span>
            </div>
          )}
        </>
      )}

      {showAddDialog && (
        <div className={styles.dialogBackdrop} onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeAddDialog();
        }}>
          <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="add-manager-title">
            <header className={styles.dialogHeader}>
              <div>
                <span className={styles.eyebrow}>{replacingAssignment ? "REPLACE ASSIGNMENT" : "NEW ASSIGNMENT"}</span>
                <h2 id="add-manager-title">{replacingAssignment ? "Replace Manager" : "Add Manager"}</h2>
              </div>
              <button type="button" className={styles.closeButton} onClick={closeAddDialog} aria-label="Close dialog" disabled={saving}>
                <X size={19} />
              </button>
            </header>

            {!reviewing ? (
              <form onSubmit={reviewAssignment} className={styles.assignmentForm}>
                <section className={styles.formSection}>
                  <h3><span>1</span> Choose a block</h3>
                  <label className={styles.monthField}>
                    <span>Manager responsibility</span>
                    <select
                      value={selectedBlock}
                      onChange={(event) => setSelectedBlock(event.target.value)}
                      disabled={Boolean(replacingAssignment)}
                    >
                      <option value="A">Block A Manager</option>
                      <option value="B">Block B Manager</option>
                    </select>
                  </label>
                  {replacingAssignment && (
                    <p className={styles.helpText}>Replacement keeps the original block and start month.</p>
                  )}
                  <label className={styles.monthField}>
                    <span>Manager type</span>
                    <select
                      value={selectedManagerType}
                      onChange={(event) => setSelectedManagerType(event.target.value)}
                    >
                      <option value="main">Main Manager</option>
                      <option value="sub">Sub Manager</option>
                    </select>
                  </label>
                </section>

                <section className={styles.formSection}>
                  <h3><span>2</span> Appointment month</h3>
                  <label className={styles.monthField}>
                    <span><CalendarDays size={16} /> Select the manager month</span>
                    <input
                      type="month"
                      value={startMonth}
                      min={data?.currentMonth}
                      onChange={(event) => {
                        setStartMonth(event.target.value);
                        setSelectedAccountId("");
                      }}
                      disabled={Boolean(replacingAssignment)}
                      required
                    />
                  </label>
                  {replacingAssignment && (
                    <label className={styles.monthField}>
                      <span><CalendarDays size={16} /> Assignment through month</span>
                      <input
                        type="month"
                        value={endMonth}
                        min={startMonth || data?.currentMonth}
                        onChange={(event) => setEndMonth(event.target.value)}
                        required
                      />
                    </label>
                  )}
                  <p className={styles.helpText}>
                    Months follow Asia/Dhaka. Assigning the same person to the next consecutive month extends their roadmap.
                  </p>
                </section>

                <section className={styles.formSection}>
                  <h3><span>3</span> Select a person</h3>
                  <p className={styles.helpText}>
                    Choose an eligible existing account in the selected block.
                  </p>
                  <div className={styles.candidateList}>
                    {eligibleCandidates.map((candidate) => {
                      const canExtend = canExtendCandidate(candidate);
                      const disabled = !candidate.eligible || (candidate.assigned && !canExtend);
                      const selected = candidate.accountId === selectedAccountId;
                      return (
                        <button
                          type="button"
                          className={`${styles.candidate} ${selected ? styles.candidateSelected : ""}`}
                          key={candidate.accountId}
                          onClick={() => setSelectedAccountId(candidate.accountId)}
                          disabled={disabled}
                          aria-pressed={selected}
                        >
                          <PersonAvatar person={candidate} className={styles.candidateIcon} />
                          <span className={styles.candidateCopy}>
                            <strong>{candidate.name}</strong>
                            <small>{formatPersonMeta(candidate) || (candidate.role === "admin" ? candidate.loginId : candidate.role)}</small>
                            {candidate.role === "admin" && <small className={styles.adminNote}>Admin access will remain unchanged.</small>}
                            {candidate.assigned && (
                              <small>
                                {canExtend
                                  ? "This consecutive month will extend their current assignment."
                                  : "This person already has an unsettled assignment."}
                              </small>
                            )}
                            {!candidate.eligible && <small>This account is not eligible for assignment.</small>}
                          </span>
                          <span className={styles.selectionMark}>{selected ? <Check size={15} /> : null}</span>
                        </button>
                      );
                    })}
                    {eligibleCandidates.length === 0 && (
                      <p className={styles.emptyCandidates}>No eligible members are available for Block {selectedBlock}.</p>
                    )}
                  </div>
                </section>

                {formError && <p className={styles.formError} role="alert">{formError}</p>}
                <button type="submit" className={styles.primaryButton} disabled={!selectedPerson || !startMonth}>
                  Review Assignment <ChevronRight size={17} />
                </button>
              </form>
            ) : (
              <div className={styles.confirmation}>
                <div className={styles.confirmIcon}><ShieldCheck size={22} /></div>
                <h3>Confirm manager assignment</h3>
                <p>Review the responsibility details before saving.</p>
                <dl className={styles.summary}>
                  <div><dt>Person</dt><dd>{selectedPerson?.name}</dd></div>
                  <div><dt>Member ID</dt><dd>{selectedPerson?.memberId || "Not available"}</dd></div>
                  <div><dt>Block / Room</dt><dd>{[selectedPerson?.block && `Block ${selectedPerson.block}`, selectedPerson?.room && `Room ${selectedPerson.room}`].filter(Boolean).join(" · ") || "Not available"}</dd></div>
                  <div><dt>Manager type</dt><dd>{selectedManagerType === "sub" ? "Sub Manager" : "Main Manager"}</dd></div>
                  <div><dt>{replacingAssignment ? "Assignment period" : "Manager month"}</dt><dd>
                    {replacingAssignment
                      ? `${formatMonth(startMonth)} – ${formatMonth(endMonth)}`
                      : formatMonth(startMonth)}
                  </dd></div>
                  <div><dt>Starting status</dt><dd>{expectedStatus}</dd></div>
                </dl>
                {selectedPerson?.role === "admin" && (
                  <p className={styles.adminPreserved}><ShieldCheck size={15} /> Existing Admin access and role will be preserved.</p>
                )}
                {formError && <p className={styles.formError} role="alert">{formError}</p>}
                <div className={styles.dialogActions}>
                  <button type="button" className={styles.secondaryButton} onClick={() => setReviewing(false)} disabled={saving}>Back</button>
                  <button type="button" className={styles.primaryButton} onClick={saveAssignment} disabled={saving}>
                    {saving ? "Saving..." : "Confirm & Save"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </motion.section>
  );
}

export default ManagerManagement;
