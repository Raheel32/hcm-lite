// Sidebar items per role. The server still checks every request; this only decides what is shown.
export const NAV = {
  admin: [
    { to: "/", label: "Dashboard" },
    { to: "/employees", label: "Employees" },
    { to: "/users", label: "HR logins" },
    { to: "/organization", label: "Organization" },
    { to: "/attendance", label: "Attendance" },
    { to: "/leave", label: "Leave" },
    { to: "/payroll", label: "Payroll" },
    { to: "/announcements", label: "Announcements" },
    { to: "/audit", label: "Audit log" },
    { to: "/assistant", label: "AI assistant" },
    { to: "/settings", label: "Company settings" },
  ],
  hr: [
    { to: "/", label: "Dashboard" },
    { to: "/employees", label: "Employees" },
    { to: "/organization", label: "Organization" },
    { to: "/attendance", label: "Attendance" },
    { to: "/leave", label: "Leave approvals" },
    { to: "/payroll", label: "Payroll" },
    { to: "/announcements", label: "Announcements" },
    { to: "/assistant", label: "AI assistant" },
  ],
  employee: [
    { to: "/", label: "My dashboard" },
    { to: "/attendance", label: "My attendance" },
    { to: "/leave", label: "My leave" },
    { to: "/payslips", label: "My payslips" },
    { to: "/announcements", label: "Announcements" },
    { to: "/assistant", label: "AI assistant" },
  ],
};

export const ROLE_LABEL = { admin: "Admin", hr: "HR", employee: "Employee" };
