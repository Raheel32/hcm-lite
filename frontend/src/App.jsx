import { useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { api } from "./api/client.js";
import { useAuth } from "./auth/AuthContext.jsx";
import { FullPageMessage } from "./components/ui.jsx";
import AppLayout from "./components/AppLayout.jsx";
import SetupPage from "./pages/SetupPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import ChangePasswordPage from "./pages/ChangePasswordPage.jsx";
import TwoStepPage from "./pages/TwoStepPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ComingSoonPage from "./pages/ComingSoonPage.jsx";
import OrganizationPage from "./pages/OrganizationPage.jsx";
import DirectoryPage from "./pages/employees/DirectoryPage.jsx";
import { EditEmployeePage, RegisterEmployeePage } from "./pages/employees/EmployeeFormPage.jsx";
import BoardPage, { EmployeeAttendancePage } from "./pages/attendance/BoardPage.jsx";
import MyAttendancePage from "./pages/attendance/MyAttendancePage.jsx";
import LeaveRequestsPage from "./pages/leave/LeaveRequestsPage.jsx";
import MyLeavePage from "./pages/leave/MyLeavePage.jsx";
import PayslipsPage from "./pages/payroll/PayslipsPage.jsx";
import RunPage from "./pages/payroll/RunPage.jsx";
import RunsPage from "./pages/payroll/RunsPage.jsx";
import AnnouncementsPage from "./pages/AnnouncementsPage.jsx";
import AuditPage from "./pages/admin/AuditPage.jsx";
import SettingsPage from "./pages/admin/SettingsPage.jsx";
import UsersPage from "./pages/admin/UsersPage.jsx";
import ProfilePage from "./pages/employees/ProfilePage.jsx";

// Sends other roles to their dashboard. The server makes the real check on every request.
function Only({ roles }) {
  return roles.includes(useAuth().user.role) ? <Outlet /> : <Navigate to="/" replace />;
}

export default function App() {
  const { user, loading } = useAuth();
  const [initialized, setInitialized] = useState(null); // null = still asking the server
  const [statusError, setStatusError] = useState("");
  const [setupEmail, setSetupEmail] = useState(""); // shows a "setup complete" note on the login screen

  useEffect(() => {
    api("/setup/status")
      .then((s) => setInitialized(s.initialized))
      .catch(() => setStatusError("Cannot reach the API. Is the backend running on port 8000?"));
  }, []);

  if (statusError) return <FullPageMessage>{statusError}</FullPageMessage>;
  if (initialized === null || loading) return <FullPageMessage>Loading…</FullPageMessage>;

  // A fresh install starts at first-run setup, and nothing else is reachable until it is done.
  if (!initialized) {
    return (
      <Routes>
        <Route path="/setup" element={<SetupPage onDone={(email) => { setSetupEmail(email || ""); setInitialized(true); }} />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage setupEmail={setupEmail} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // A temporary password must be changed before anything else.
  if (user.must_change_password) {
    return (
      <Routes>
        <Route path="/change-password" element={<ChangePasswordPage />} />
        <Route path="*" element={<Navigate to="/change-password" replace />} />
      </Routes>
    );
  }

  // This system may ask the Admin for two-step login first. The server blocks everything else until then.
  if (user.mfa_setup_required) {
    return (
      <Routes>
        <Route path="/two-step" element={<TwoStepPage />} />
        <Route path="*" element={<Navigate to="/two-step" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/change-password" element={<ChangePasswordPage />} />
      {user.role === "admin" && <Route path="/two-step" element={<TwoStepPage />} />}
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route element={<Only roles={["admin", "hr"]} />}>
          <Route path="/organization" element={<OrganizationPage />} />
          <Route path="/employees" element={<DirectoryPage />} />
          <Route path="/employees/:id" element={<ProfilePage />} />
          <Route path="/attendance/employees/:id" element={<EmployeeAttendancePage />} />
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
          <Route path="/employees/:id/edit" element={<EditEmployeePage />} />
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
