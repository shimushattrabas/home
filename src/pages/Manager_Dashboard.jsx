import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { apiRequest, clearToken, getToken } from "../api/client";
import { waitForBackend } from "../utils/backendStartup";
import Dashboard from "./Member_Dashboard";
import "../css/Manager_Dashboard.css";

function ManagerDashboard() {
  const navigate = useNavigate();
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [account, setAccount] = useState(null);

  useEffect(() => {
    let active = true;

    const verifyAccess = async () => {
      setStatus("loading");
      setError("");

      if (!getToken()) {
        setStatus("signin");
        return;
      }

      try {
        await waitForBackend();
        // Role comes from the authenticated backend session, never local state.
        const data = await apiRequest("/api/auth/me");
        if (!active) return;
        const nextAccount = data?.account || null;
        setAccount(nextAccount);
        setStatus(nextAccount?.role === "manager" ? "allowed" : "forbidden");
      } catch (err) {
        if (!active) return;
        if (err.status === 401) {
          clearToken();
          setStatus("signin");
        } else {
          setError(err.message || "Unable to verify manager access");
          setStatus("error");
        }
      }
    };

    verifyAccess();
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    const refreshManagerType = async () => {
      if (!getToken()) return;
      try {
        const data = await apiRequest("/api/auth/me");
        setAccount(data?.account || null);
      } catch {
        // Keep the current dashboard context if a background refresh fails.
      }
    };

    const intervalId = window.setInterval(refreshManagerType, 15000);
    window.addEventListener("focus", refreshManagerType);
    window.addEventListener("storage", refreshManagerType);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshManagerType);
      window.removeEventListener("storage", refreshManagerType);
    };
  }, []);

  const signOut = useCallback(() => {
    clearToken();
    navigate("/", { replace: true });
  }, [navigate]);

  if (status === "allowed") {
    return (
      <div className="manager-dashboard">
        <Dashboard mode="manager" basePath="/manager" authAccount={account} />
      </div>
    );
  }

  const content = {
    loading: {
      title: "Loading Manager Dashboard...",
      text: "Verifying your authenticated manager session.",
      action: null,
    },
    signin: {
      title: "Sign in required",
      text: "Please log in with a manager account to view the Manager Dashboard.",
      action: { label: "Go to Login", onClick: () => navigate("/login") },
    },
    forbidden: {
      title: "Manager access required",
      text: "This account does not have manager access. Unrelated roles cannot open the Manager Dashboard.",
      action: { label: "Sign out", onClick: signOut },
    },
    error: {
      title: "Could not verify access",
      text: error,
      action: { label: "Retry", onClick: () => setAttempt((value) => value + 1) },
    },
  }[status] || { title: "", text: "", action: null };

  return (
    <div className="manager-dashboard">
      <div className="manager-access-screen">
        <div className="manager-access-card">
          <h2>{content.title}</h2>
          <p>{content.text}</p>
          {content.action && (
            <button type="button" onClick={content.action.onClick}>
              {content.action.label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default ManagerDashboard;
