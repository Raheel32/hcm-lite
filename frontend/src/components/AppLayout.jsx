import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import Assistant from "./Assistant.jsx";
import InstallButton from "./InstallButton.jsx";
import LanguageSwitch from "./LanguageSwitch.jsx";
import { Icon, Logo } from "./ui.jsx";
import { NAV, ROLE_CHIP, ROLE_LABEL } from "./nav.js";
import { t } from "../i18n/index.js";

// Unread notifications. Counted again on every page change and after "mark read".
function Bell() {
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let current = true;
    const count = () => api("/notifications/unread-count").then((r) => current && setUnread(r.unread)).catch(() => {});
    count();
    window.addEventListener("notifications-read", count);
    return () => { current = false; window.removeEventListener("notifications-read", count); };
  }, [pathname]);
  const label = unread ? t("Notifications, {n} unread", { n: unread }) : t("Notifications");
  return (
    <Link to="/announcements" aria-label={label} title={label} className="relative rounded-full p-2 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface">
      <Icon name="notifications" className="text-[20px]" />
      {unread > 0 && <span className="tabular absolute -end-0.5 -top-0.5 min-w-5 rounded-full bg-error px-1 text-center text-label-sm leading-5 text-on-error">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}

// One layout for all three roles: only the sidebar sections change.
export default function AppLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false); // sidebar drawer below the lg breakpoint
  const sections = NAV[user.role] || [];
  const initial = user.email.charAt(0).toUpperCase();

  const sidebar = (
    <div className="flex h-full flex-col bg-inverse-surface text-inverse-on-surface">
      <div className="flex h-16 shrink-0 items-center justify-between px-space-md">
        <Logo dark />
        <button className="rounded-lg p-1.5 text-outline-variant hover:text-white lg:hidden" aria-label={t("Close menu")} onClick={() => setOpen(false)}>
          <Icon name="close" />
        </button>
      </div>
      <nav className="flex-1 space-y-space-md overflow-y-auto px-space-sm py-space-md [scrollbar-color:rgba(255,255,255,0.15)_transparent] [scrollbar-width:thin]" aria-label={t("Main")}>
        {sections.map((section) => (
          <div key={section.title} className="space-y-space-xs">
            <p className="px-space-sm py-1 text-label-sm uppercase tracking-wider text-outline-variant">{t(section.title)}</p>
            <div className="space-y-1">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-space-sm rounded-lg px-space-sm py-2 text-title-sm transition-colors ${
                      isActive ? "bg-primary text-on-primary shadow-sm" : "text-outline-variant hover:bg-white/10 hover:text-white"
                    }`
                  }
                >
                  <Icon name={item.icon} className="text-[20px]" />
                  <span>{t(item.label)}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="shrink-0 space-y-space-sm p-space-md">
        <InstallButton className="w-full px-space-sm py-2 text-outline-variant hover:bg-white/10 hover:text-white" />
        <div className="flex items-center gap-space-sm rounded-lg bg-white/10 p-space-sm">
          <Icon name="verified_user" className="text-secondary-fixed" />
          <div className="flex flex-col">
            <span className="text-label-sm text-white">{t("Access by role")}</span>
            <span className="text-body-sm text-outline-variant">{t("Checked on the server")}</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 start-0 z-40 hidden w-64 shadow-[0_1px_8px_rgba(0,0,0,0.04)] lg:block">{sidebar}</aside>

      {/* Mobile / tablet drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-inverse-surface/40" aria-label={t("Close menu")} onClick={() => setOpen(false)} />
          <aside className="relative h-full w-72 max-w-[85%] shadow-modal">{sidebar}</aside>
        </div>
      )}

      <div className="lg:ps-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-space-sm bg-surface-container-lowest/90 px-space-sm shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-xl sm:px-space-lg">
          <div className="flex items-center gap-space-sm">
            <button className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container-low lg:hidden" aria-label={t("Open menu")} onClick={() => setOpen(true)}>
              <Icon name="menu" />
            </button>
            <span className={`rounded-full px-3 py-1 text-label-sm ${ROLE_CHIP[user.role]}`}>{t(ROLE_LABEL[user.role])}</span>
          </div>

          <div className="flex items-center gap-1 sm:gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <div aria-hidden="true" className="hidden h-8 w-8 items-center justify-center rounded-full bg-surface-container text-title-sm text-primary sm:flex">{initial}</div>
              <span className="hidden text-title-sm text-on-surface sm:inline">{user.email}</span>
            </div>
            <div className="mx-1 hidden h-6 w-px bg-surface-container-high sm:block" />
            {user.role === "employee" && <LanguageSwitch />}
            <Bell />
            <Link to="/change-password" className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface" aria-label={t("Change password")} title={t("Change password")}>
              <Icon name="key" className="text-[20px]" />
            </Link>
            {user.role === "admin" && (
              <Link to="/two-step" className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface" aria-label="Two-step login" title="Two-step login">
                <Icon name="shield" className="text-[20px]" />
              </Link>
            )}
            <button onClick={logout} className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface" aria-label={t("Sign out")} title={t("Sign out")}>
              <Icon name="logout" className="text-[20px]" />
            </button>
          </div>
        </header>

        {/* The extra space at the bottom keeps the last row clear of the assistant button */}
        <main className="px-space-md pb-24 pt-space-lg sm:px-space-lg sm:pt-space-xl">
          <Outlet />
        </main>
        <Assistant />
      </div>
    </div>
  );
}
