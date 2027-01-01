import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, HandCoins, ReceiptText, UserRound } from "lucide-react";

import { apiRequest } from "../../api/client";
import profileFallback from "../../assets/profile.png";
import styles from "../../css/MonthlyBasicPaymentCollection.module.css";

const formatMoney = (value) => `৳${Number(value || 0).toLocaleString("en-BD", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})}`;

const formatMonth = (month) => {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return "Payment month";
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1))
    .toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

const formatDate = (dateKey) => {
  if (!dateKey) return "Date unavailable";
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const getTodayDate = () => {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
};

const createRequestKey = () => (
  globalThis.crypto?.randomUUID?.() ||
  `${Date.now()}-${Math.random().toString(16).slice(2)}`
);

const resolveImageUrl = (value) => {
  if (!value || typeof value !== "string") return "";
  if (/^https?:\/\//i.test(value) || value.startsWith("data:") || value.startsWith("blob:")) return value;
  const apiBase = (
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV ? "http://localhost:5000" : "")
  ).replace(/\/+$/, "");
  return apiBase ? `${apiBase}${value.startsWith("/") ? "" : "/"}${value}` : value;
};

function MemberAvatar({ member }) {
  const [failed, setFailed] = useState(false);
  const image = resolveImageUrl(member.profileImage);
  useEffect(() => setFailed(false), [image]);

  return (
    <img
      className={styles.avatar}
      src={!failed && image ? image : profileFallback}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function MonthlyBasicPaymentCollection({
  apiBase = "/api/manager",
  managerMonth,
  managerClosed = false,
  onBack,
}) {
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(getTodayDate);
  const [saving, setSaving] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const [notice, setNotice] = useState("");
  const activeMonth = managerMonth
    ? data?.months?.find((month) => month.sourceMonth === managerMonth)?.billingMonth || ""
    : selectedMonth || data?.months?.[0]?.billingMonth || "";

  const loadCollection = useCallback(async () => {
    setError("");
    const query = managerMonth ? `?month=${encodeURIComponent(managerMonth)}` : "";
    const result = await apiRequest(`${apiBase}/monthly-basic-payments${query}`);
    setData(result);
    setSelectedMonth((current) => (
      result.months?.some((month) => month.billingMonth === current)
        ? current
        : result.months?.[0]?.billingMonth || ""
    ));
    return result;
  }, [apiBase, managerMonth]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadCollection()
      .catch((loadError) => {
        if (active) setError(loadError?.data?.message || loadError.message || "Unable to load payment collections.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadCollection]);

  useEffect(() => {
    if (!activeMonth || !selectedMemberId) {
      setDetail(null);
      setDetailError("");
      setDetailLoading(false);
      return undefined;
    }

    let active = true;
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    apiRequest(
      `${apiBase}/monthly-basic-payments/${encodeURIComponent(activeMonth)}/members/${encodeURIComponent(selectedMemberId)}?month=${encodeURIComponent(managerMonth || "")}`
    )
      .then((result) => { if (active) setDetail(result); })
      .catch((loadError) => {
        if (active) setDetailError(loadError?.data?.message || loadError.message || "Unable to load member payments.");
      })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [activeMonth, apiBase, managerMonth, selectedMemberId]);

  const report = useMemo(() => (
    data?.months?.find((month) => (
      month.billingMonth === activeMonth && (!managerMonth || month.sourceMonth === managerMonth)
    )) || null
  ), [data, activeMonth, managerMonth]);

  const openMember = (memberId) => {
    setSelectedMemberId(memberId);
    setAmount("");
    setDate(getTodayDate());
    setPaymentError("");
    setNotice("");
  };

  const closeMember = () => {
    setSelectedMemberId("");
    setDetail(null);
    setDetailError("");
    setPaymentError("");
    setNotice("");
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    if (!detail?.member || !report?.canCollect || saving) return;
    setPaymentError("");
    setNotice("");
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 ||
      Math.abs(parsedAmount * 100 - Math.round(parsedAmount * 100)) > 1e-7) {
      setPaymentError("Enter a positive amount with no more than two decimal places.");
      return;
    }
    if (parsedAmount > detail.member.remaining) {
      setPaymentError(`Payment cannot exceed the remaining amount of ${formatMoney(detail.member.remaining)}.`);
      return;
    }

    setSaving(true);
    try {
      await apiRequest(
        `${apiBase}/monthly-basic-payments/${encodeURIComponent(activeMonth)}/members/${encodeURIComponent(selectedMemberId)}/payments?month=${encodeURIComponent(managerMonth || "")}`,
        {
          method: "POST",
          body: { amount: parsedAmount, date, idempotencyKey: createRequestKey() },
        }
      );
      setAmount("");
      setNotice("Payment recorded.");
      const [updatedDetail] = await Promise.all([
        apiRequest(
          `${apiBase}/monthly-basic-payments/${encodeURIComponent(activeMonth)}/members/${encodeURIComponent(selectedMemberId)}?month=${encodeURIComponent(managerMonth || "")}`
        ),
        loadCollection(),
      ]);
      setDetail(updatedDetail);
    } catch (saveError) {
      setPaymentError(saveError?.data?.message || saveError.message || "Unable to record this payment.");
    } finally {
      setSaving(false);
    }
  };

  const slideVariants = {
    enter: { opacity: 0, x: reduceMotion ? 0 : 20 },
    center: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: reduceMotion ? 0 : -20 },
  };

  if (loading) {
    return <section className={styles.page}><div className={styles.state}>Loading monthly payment collections…</div></section>;
  }
  if (error) {
    return (
      <section className={styles.page}>
        <div className={styles.error} role="alert">{error}</div>
        <button type="button" className={styles.backButton} onClick={onBack}><ArrowLeft size={16} /> Manager menu</button>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>MANAGER TOOLS</span>
          <h1>Monthly Basic Payment Collection</h1>
          <p>Review published member bills and record payments received.</p>
        </div>
        <button
          type="button"
          className={styles.backButton}
          onClick={selectedMemberId ? closeMember : onBack}
        >
          <ArrowLeft size={16} /> {selectedMemberId ? "Block members" : "Manager menu"}
        </button>
      </header>

      {!managerMonth && data?.months?.length > 0 && (
        <label className={styles.monthPicker}>
          <span>Payment month</span>
          <select
            value={activeMonth}
            disabled={Boolean(selectedMemberId)}
            onChange={(event) => setSelectedMonth(event.target.value)}
          >
            {data.months.map((month) => (
              <option key={month.billingMonth} value={month.billingMonth}>
                {formatMonth(month.billingMonth)} · from {formatMonth(month.sourceMonth)}
              </option>
            ))}
          </select>
        </label>
      )}

      {!data?.months?.length ? (
        <div className={styles.state}>
          {managerMonth
            ? `No Monthly Basic Payment bill has been published by the ${formatMonth(managerMonth)} manager yet.`
            : "No published Monthly Basic Payment bills are available to collect."}
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          {!selectedMemberId ? (
            <motion.div
              key={`blocks-${activeMonth}`}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: reduceMotion ? 0.12 : 0.2, ease: "easeOut" }}
            >
              <div className={styles.billNote}>
                <ReceiptText size={17} />
                <span>
                  {formatMonth(report?.billingMonth || activeMonth)} bill · calculated by the{" "}
                  {formatMonth(report?.sourceMonth || "")} manager
                </span>
              </div>
              {report?.canCollect && !managerClosed && (
                <p className={styles.collectorNote}>You published this bill and can record its collections.</p>
              )}
              {["A", "B"].map((block) => {
                const members = report?.blocks?.find((item) => item.block === block)?.members || [];
                return (
                  <section className={styles.blockSection} key={block}>
                    <header className={styles.blockHeader}>
                      <div><h2>Block {block}</h2><p>{members.length} members</p></div>
                      <span>{formatMoney(members.reduce((total, member) => total + member.remaining, 0))} outstanding</span>
                    </header>
                    {members.length ? (
                      <div className={styles.memberList}>
                        {members.map((member, index) => (
                          <motion.button
                            type="button"
                            className={styles.memberCard}
                            key={member.member}
                            onClick={() => openMember(member.member)}
                            initial={reduceMotion ? false : { opacity: 0, y: 7 }}
                            animate={{ opacity: 1, y: 0 }}
                            whileHover={reduceMotion ? undefined : { y: -1 }}
                            whileTap={reduceMotion ? undefined : { scale: 0.995 }}
                            transition={{ duration: 0.18, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.18) }}
                          >
                            <MemberAvatar member={member} />
                            <span className={styles.memberIdentity}>
                              <strong>{member.name}</strong>
                              <small>{member.memberId} · Room {member.room || "Not set"}</small>
                            </span>
                            <span className={styles.outstanding}>
                              <small>Remaining</small>
                              <strong>{formatMoney(member.remaining)}</strong>
                            </span>
                            <ArrowRight className={styles.memberArrow} size={18} />
                          </motion.button>
                        ))}
                      </div>
                    ) : (
                      <div className={styles.emptyBlock}>No members are listed in Block {block} for this bill.</div>
                    )}
                  </section>
                );
              })}
            </motion.div>
          ) : (
            <motion.div
              key={`member-${activeMonth}-${selectedMemberId}`}
              className={styles.detailPage}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: reduceMotion ? 0.12 : 0.2, ease: "easeOut" }}
            >
              {detailLoading ? (
                <div className={styles.state}>Loading member payment history…</div>
              ) : detailError ? (
                <div className={styles.error} role="alert">{detailError}</div>
              ) : detail?.member ? (
                <>
                  <section className={styles.profileCard}>
                    <MemberAvatar member={detail.member} />
                    <div className={styles.memberIdentity}>
                      <span className={styles.eyebrow}>BLOCK {detail.member.block} · ROOM {detail.member.room || "—"}</span>
                      <h2>{detail.member.name}</h2>
                      <small>{detail.member.memberId}</small>
                    </div>
                    <UserRound className={styles.profileMark} size={22} />
                  </section>

                  <section className={styles.balanceGrid} aria-label="Monthly payment balance">
                    <article><span>Monthly Basic Payment</span><strong>{formatMoney(detail.member.basicPayment)}</strong></article>
                    <article><span>Total paid</span><strong>{formatMoney(detail.member.totalPaid)}</strong></article>
                    <article><span>Still due</span><strong>{formatMoney(detail.member.remaining)}</strong></article>
                  </section>

                  {report?.canCollect && !managerClosed ? (
                    <form className={styles.paymentForm} onSubmit={submitPayment}>
                      <h2>Record a payment</h2>
                      <label>
                        <span>Amount (BDT)</span>
                        <input
                          type="number"
                          min="0.01"
                          max={detail.member.remaining}
                          step="0.01"
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                          disabled={saving || detail.member.remaining <= 0}
                          required
                        />
                      </label>
                      <label>
                        <span>Payment date</span>
                        <input
                          type="date"
                          value={date}
                          max={getTodayDate()}
                          onChange={(event) => setDate(event.target.value)}
                          disabled={saving}
                          required
                        />
                      </label>
                      {paymentError && <p className={styles.error} role="alert">{paymentError}</p>}
                      {notice && <p className={styles.notice} role="status">{notice}</p>}
                      <button
                        type="submit"
                        className={styles.submitButton}
                        disabled={saving || detail.member.remaining <= 0}
                      >
                        <HandCoins size={17} /> {saving ? "Saving payment…" : "Record payment"}
                      </button>
                    </form>
                  ) : (
                    <p className={styles.permissionNote}>
                      {managerClosed
                        ? "This manager month is closed; payment collection is read-only."
                        : "Only the manager who published this bill can record its collections."}
                    </p>
                  )}

                  <section className={styles.history}>
                    <header><h2>Payment history</h2><span>{detail.payments.length} records</span></header>
                    {detail.payments.length ? detail.payments.map((payment, index) => (
                      <motion.article
                        className={styles.paymentRow}
                        key={payment.id}
                        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, delay: reduceMotion ? 0 : Math.min(index * 0.03, 0.18) }}
                      >
                        <span className={styles.paymentIcon}><HandCoins size={17} /></span>
                        <span><strong>{formatMoney(payment.amount)}</strong><small>{formatDate(payment.date)}</small></span>
                      </motion.article>
                    )) : (
                      <div className={styles.emptyBlock}>No payments recorded for this member yet.</div>
                    )}
                  </section>
                </>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </section>
  );
}

export default MonthlyBasicPaymentCollection;
