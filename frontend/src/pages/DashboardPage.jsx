import { useAuth } from "../auth/AuthContext.jsx";
import AdminDashboard from "./dashboards/AdminDashboard.jsx";
import EmployeeDashboard from "./dashboards/EmployeeDashboard.jsx";
import HrDashboard from "./dashboards/HrDashboard.jsx";

const BY_ROLE = { admin: AdminDashboard, hr: HrDashboard, employee: EmployeeDashboard };

export default function DashboardPage() {
  const { user } = useAuth();
  const Dashboard = BY_ROLE[user.role];
  return <Dashboard />;
}
