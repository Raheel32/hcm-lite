import { useEffect, useLayoutEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { api } from "./api/client.js";
import { useAuth } from "./auth/AuthContext.jsx";
import { FullPageMessage } from "./components/ui.jsx";
import AppLayout from "./components/AppLayout.jsx";
import { LanguageContext } from "./components/LanguageSwitch.jsx";
import { savedLanguage, saveLanguage, setLanguage, t } from "./i18n/index.js";
import SetupPage from "./pages/SetupPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import ChangePasswordPage from "./pages/ChangePasswordPage.jsx";
import TwoStepPage from "./pages/TwoStepPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ComingSoonPage from "./pages/ComingSoonPage.jsx";
import OrganizationPage from "./pages/OrganizationPage.jsx";
import DirectoryPage from "./pages/employees/DirectoryPage.jsx";
import ImportPage from "./pages/employees/ImportPage.jsx";
import { EditEmployeePage, RegisterEmployeePage } from "./pages/employees/EmployeeFormPage.jsx";
import BoardPage, { EmployeeAttendancePage } from "./pages/attendance/BoardPage.jsx";
import MyAttendancePage from "./pages/attendance/MyAttendancePage.jsx";
import LeaveRequestsPage from "./pages/leave/LeaveRequestsPage.jsx";
import MyLeavePage from "./pages/leave/MyLeavePage.jsx";
import PayslipsPage from "./pages/payroll/PayslipsPage.jsx";
import RunPage from "./pages/payroll/RunPage.jsx";
import RunsPage from "./pages/payroll/RunsPage.jsx";
import AnnouncementsPage from "./pages/AnnouncementsPage.jsx";
import InsightsPage from "./pages/InsightsPage.jsx";
import MyDocumentsPage from "./pages/MyDocumentsPage.jsx";
import AuditPage from "./pages/admin/AuditPage.jsx";
import SettingsPage from "./pages/admin/SettingsPage.jsx";
import UsersPage from "./pages/admin/UsersPage.jsx";
import ProfilePage from "./pages/employees/ProfilePage.jsx";

const WAKE_UP_MS = 90_000; // how long to keep trying before saying the server is not answering

// Sends other roles to their dashboard. The server makes the real check on every request.
function Only({ roles }) {
  return roles.includes(useAuth().user.role) ? <Outlet /> : <Navigate to="/" replace />;
}

export default function App() {
  const { user } = useAuth();
  const [choice, setChoice] = useState(savedLanguage);
  // Only the sign-in pages and the employee screens are translated, so HR and the Admin always work in English
  const language = user && user.role !== "employee" ? "en" : choice;
  setLanguage(language); // before anything below is drawn
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ur" ? "rtl" : "ltr";
  }, [language]);
  const choose = (next) => { saveLanguage(next); setChoice(next); };
  return <LanguageContext.Provider value={{ language, choose }}><Screens language={language} /></LanguageContext.Provider>;
}

// `language` is the key of every route tree: a change draws all texts again
function Screens({ language }) {
  const { user, loading } = useAuth();
  const [initialized, setInitialized] = useState(null); // null = still asking the server
  const [statusError, setStatusError] = useState("");
  const [slow, setSlow] = useState(false); // a free host puts a quiet API to sleep, and waking it takes about a minute
  const [setupEmail, setSetupEmail] = useState(""); // shows a "setup complete" note on the login screen

  useEffect(() => {
    let stopped = false;
    let retry;
    const giveUpAt = Date.now() + (import.meta.env.DEV ? 0 : WAKE_UP_MS);
    const slowTimer = setTimeout(() => setSlow(true), 4000);

    function ask() {
      api("/setup/status")
        .then((s) => !stopped && setInitialized(s.initialized))
        .catch(() => {
          if (stopped) return;
          if (Date.now() < giveUpAt) { retry = setTimeout(ask, 5000); return; }
          setStatusError(import.meta.env.DEV
            ? "Cannot reach the API. Is the backend running on port 8000?"
            : "The server is not answering. Please check your connection and reload the page in a few minutes.");
        });
    }
    ask();
    return () => { stopped = true; clearTimeout(slowTimer); clearTimeout(retry); };
  }, []);

  if (statusError) return <FullPageMessage>{t(statusError)}</FullPageMessage>;
  if (initialized === null || loading) {
    return <FullPageMessage>{t(slow ? "Starting the server. After a quiet time this takes about a minute…" : "Loading…")}</FullPageMessage>;
  }

  // A fresh install starts at first-run setup, and nothing else is reachable until it is done.
  if (!initialized) {
    return (
      <Routes key={language}>
        <Route path="/setup" element={<SetupPage onDone={(email) => { setSetupEmail(email || ""); setInitialized(true); }} />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  if (!user) {
    return (
      <Routes key={language}>
        <Route path="/login" element={<LoginPage setupEmail={setupEmail} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // A temporary password must be changed before anything else.
  if (user.must_change_password) {
    return (
      <Routes key={language}>
        <Route path="/change-password" element={<ChangePasswordPage />} />
        <Route path="*" element={<Navigate to="/change-password" replace />} />
      </Routes>
    );
  }

  // This system may ask the Admin for two-step login first. The server blocks everything else until then.
  if (user.mfa_setup_required) {
    return (
      <Routes key={language}>
        <Route path="/two-step" element={<TwoStepPage />} />
        <Route path="*" element={<Navigate to="/two-step" replace />} />
      </Routes>
    );
  }

  return (
    <Routes key={language}>
      <Route path="/change-password" element={<ChangePasswordPage />} />
      {user.role === "admin" && <Route path="/two-step" element={<TwoStepPage />} />}
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route element={<Only roles={["admin", "hr"]} />}>
          <Route path="/organization" element={<OrganizationPage />} />
          <Route path="/employees" element={<DirectoryPage />} />
          <Route path="/employees/:id" element={<ProfilePage />} />
          <Route path="/attendance/employees/:id" element={<EmployeeAttendancePage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/payroll" element={<RunsPage />} />
          <Route path="/payroll/:id" element={<RunPage />} />
        </Route>
        <Route element={<Only roles={["admin"]} />}>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/audit" element={<AuditPage />} />
        </Route>
        <Route element={<Only roles={["hr"]} />}>
          <Route path="/employees/new" element={<RegisterEmployeePage />} />
          <Route path="/employees/import" element={<ImportPage />} />
          <Route path="/employees/:id/edit" element={<EditEmployeePage />} />
        </Route>
        <Route element={<Only roles={["employee"]} />}>
          <Route path="/documents" element={<MyDocumentsPage />} />
        </Route>
        <Route path="/attendance" element={user.role === "employee" ? <MyAttendancePage /> : <BoardPage />} />
        <Route path="/leave" element={user.role === "employee" ? <MyLeavePage /> : <LeaveRequestsPage />} />
        <Route path="/payslips" element={<PayslipsPage />} />
        <Route path="/announcements" element={<AnnouncementsPage />} />
        <Route path="*" element={<ComingSoonPage />} />
      </Route>
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/setup" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
