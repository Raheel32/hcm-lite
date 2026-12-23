// Sidebar sections per role, following the Stitch admin dashboard design.
// The server still checks every request; this only decides what is shown.
const dashboard = { to: "/", label: "Dashboard", icon: "grid_view" };
const insights = { to: "/insights", label: "People Insights", icon: "trending_down" };
const announcements = { to: "/announcements", label: "Announcements", icon: "campaign" };

export const NAV = {
  admin: [
    { title: "Main", items: [dashboard, announcements] },
    { title: "People & Org", items: [
      { to: "/employees", label: "Employee Directory", icon: "group" },
      { to: "/attendance", label: "Attendance Board", icon: "co_present" },
      { to: "/leave", label: "Leave Requests", icon: "event_available" },
      insights,
      { to: "/organization", label: "Organization Setup", icon: "schema" },
    ] },
    { title: "Finance", items: [
      { to: "/payroll", label: "Payroll Drafts", icon: "payments" },
      { to: "/payslips", label: "Payslips", icon: "receipt_long" },
    ] },
    { title: "System", items: [
      { to: "/settings", label: "Company Settings", icon: "settings" },
      { to: "/users", label: "User Access", icon: "admin_panel_settings" },
      { to: "/audit", label: "Audit Log", icon: "history" },
    ] },
  ],
  hr: [
    { title: "Main", items: [dashboard, announcements] },
    { title: "People & Org", items: [
      { to: "/employees", label: "Employee Directory", icon: "group" },
      { to: "/attendance", label: "Attendance Board", icon: "co_present" },
      { to: "/leave", label: "Leave Approvals", icon: "event_available" },
      insights,
      { to: "/organization", label: "Organization Setup", icon: "schema" },
    ] },
    { title: "Finance", items: [
      { to: "/payroll", label: "Payroll Drafts", icon: "payments" },
      { to: "/payslips", label: "Payslips", icon: "receipt_long" },
    ] },
  ],
  employee: [
    { title: "Main", items: [{ ...dashboard, label: "My Dashboard" }, announcements] },
    { title: "My Work", items: [
      { to: "/attendance", label: "My Attendance", icon: "schedule" },
      { to: "/leave", label: "My Leave", icon: "event_available" },
      { to: "/payslips", label: "My Payslips", icon: "receipt_long" },
      { to: "/documents", label: "My Documents", icon: "description" },
    ] },
  ],
};

export const ROLE_LABEL = { admin: "Admin", hr: "HR", employee: "Employee" };

// Role chip colours from the design: navy Admin, teal HR, amber Employee
export const ROLE_CHIP = {
  admin: "bg-inverse-surface text-white",
  hr: "bg-primary text-on-primary",
  employee: "bg-tertiary-container text-on-tertiary-container",
};
