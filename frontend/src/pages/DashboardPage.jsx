import { useAuth } from "../auth/AuthContext.jsx";
import { ROLE_LABEL } from "../components/nav.js";

// Placeholder until the dashboard screens are built from the Stitch designs.
export default function DashboardPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold text-slate-900">{ROLE_LABEL[user.role]} dashboard</h1>
      <p className="text-sm text-slate-500">Signed in as {user.email}. The dashboard cards come next.</p>
    </div>
  );
}
