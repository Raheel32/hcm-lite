import { Link } from "react-router-dom";
import { Pill } from "../../components/cards.jsx";
import { Icon } from "../../components/ui.jsx";

export const DATE = { day: "numeric", month: "short", year: "numeric" };
export const GENDERS = { male: "Male", female: "Female", other: "Other" };

const STATUS = { active: ["teal", "Active"], probation: ["amber", "Probation"], exited: ["blue", "Exited"] };

export function StatusPill({ status }) {
  const [tone, label] = STATUS[status];
  return <Pill tone={tone}>{label}</Pill>;
}

export function BackLink({ to, children }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-title-sm text-primary hover:underline">
      <Icon name="arrow_back" className="text-[18px]" /> {children}
    </Link>
  );
}
