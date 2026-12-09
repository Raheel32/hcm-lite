import { useAuth } from "../auth/AuthContext.jsx";
import { Icon } from "../components/ui.jsx";
import { ROLE_LABEL } from "../components/nav.js";

const TITLES = {
  admin: ["Admin overview", "Company-wide workforce, payroll and governance."],
  hr: ["HR overview", "Today's attendance, pending approvals and payroll status."],
  employee: ["My dashboard", "Your attendance, leave and payslips."],
};

// Placeholder until the dashboard is wired to /dashboard data.
export default function DashboardPage() {
  const { user } = useAuth();
  const [title, subtitle] = TITLES[user.role];
  return (
    <div className="space-y-space-lg">
      <div>
        <h1 className="text-headline-lg-mobile text-on-surface sm:text-headline-lg">{title}</h1>
        <p className="mt-1 text-body-md text-on-surface-variant">{subtitle}</p>
      </div>
      <div className="flex flex-col items-center rounded-xl bg-surface-container-lowest px-space-lg py-12 text-center shadow-card">
        <div className="mb-space-md flex h-16 w-16 items-center justify-center rounded-full bg-[#f4f6fa] text-outline">
          <Icon name="space_dashboard" className="text-[32px]" />
        </div>
        <p className="text-title-md text-on-surface">{ROLE_LABEL[user.role]} dashboard is next</p>
        <p className="mt-1 max-w-md text-body-sm text-on-surface-variant">Signed in as {user.email}. KPI cards and charts will show real numbers from the API here.</p>
      </div>
    </div>
  );
}
