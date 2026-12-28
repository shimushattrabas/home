import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, useLocation, useNavigate, Navigate } from "react-router-dom";
import { AnimatePresence } from "framer-motion";

import Welcome from "./pages/Welcome";
import Login from "./pages/Login";
import Dashboard from "./pages/Member_Dashboard";
import ManagerDashboard from "./pages/Manager_Dashboard";
import AdminDashboard from "./pages/Admin_Dashboard";
import { apiRequest, clearToken, getToken } from "./api/client";
import { getDashboardPathForAccount } from "./utils/sessionRouting";

function LoginRoute() {
  const navigate = useNavigate();
  const [status, setStatus] = useState(() => getToken() ? "checking" : "logged-out");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setStatus("logged-out");
      return undefined;
    }

    let active = true;
    setStatus("checking");
    setMessage("");
    apiRequest("/api/auth/me", { token })
      .then((session) => {
        if (!active) return;
        const path = getDashboardPathForAccount(session?.account);
        if (!path) {
          clearToken();
          setStatus("logged-out");
          return;
        }
        navigate(path, { replace: true });
      })
      .catch((error) => {
        if (!active) return;
        if (error.status === 401 || error.status === 403) {
          clearToken();
          setStatus("logged-out");
          return;
        }
        setMessage(error.message || "Unable to verify your current session.");
        setStatus("error");
      });

    return () => { active = false; };
  }, [attempt, navigate]);

  if (status === "logged-out") return <Login />;

  return (
    <main className="login-session-guard" role="status">
      <section className="login-session-card">
        <h1>{status === "checking" ? "Verifying your session" : "Session check unavailable"}</h1>
        <p>
          {status === "checking"
            ? "Please wait while we return you to your dashboard."
            : message}
        </p>
        {status === "error" && (
          <div className="login-session-actions">
            <button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
            <button
              type="button"
              className="login-session-secondary"
              onClick={() => {
                clearToken();
                setStatus("logged-out");
              }}
            >
              Log out
            </button>
          </div>
        )}
      </section>
    </main>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  // Keep Dashboard mounted across its routes to preserve profile animation
  // state and avoid refetching dashboard data during section navigation.
  const routeKey = location.pathname.startsWith("/dashboard")
    ? "dashboard"
    : location.pathname.startsWith("/manager")
      ? "manager"
      : location.pathname.startsWith("/admin")
        ? "admin"
        : location.pathname;

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={routeKey}>
        <Route path="/" element={<Welcome />} />
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/dashboard" element={<Navigate to="/dashboard/home" replace />} />
        <Route path="/dashboard/:section" element={<Dashboard />} />
        <Route path="/dashboard/:section/:action" element={<Dashboard />} />
        <Route path="/manager" element={<Navigate to="/manager/home" replace />} />
        <Route path="/manager/:section" element={<ManagerDashboard />} />
        <Route path="/manager/:section/:action" element={<ManagerDashboard />} />
        <Route path="/admin" element={<Navigate to="/admin/home" replace />} />
        <Route path="/admin/:section" element={<AdminDashboard />} />
        <Route path="/admin/:section/:action" element={<AdminDashboard />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AnimatePresence>
  );
}

function App() {
  return (
    <BrowserRouter basename="/shimu-hostel">
      <AnimatedRoutes />
    </BrowserRouter>
  );
}

export default App;
