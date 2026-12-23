import { Link } from "react-router-dom";
import { Icon } from "../components/ui.jsx";
import { t } from "../i18n/index.js";

// Any address that matches no screen
export default function ComingSoonPage() {
  return (
    <div className="flex flex-col items-center rounded-xl bg-surface-container-lowest px-space-lg py-12 text-center shadow-card">
      <div className="mb-space-md flex h-16 w-16 items-center justify-center rounded-full bg-surface-container-low text-outline">
        <Icon name="search" className="text-[32px]" />
      </div>
      <p className="text-title-md text-on-surface">{t("Page not found")}</p>
      <p className="mt-1 text-body-sm text-on-surface-variant">{t("The address may be wrong, or the page is not for your role.")}</p>
      <Link to="/" className="mt-space-md text-title-sm text-primary hover:underline">{t("Go to the dashboard")}</Link>
    </div>
  );
}
