import { createContext, useContext } from "react";

// { language, choose(next) }, given by App.jsx
export const LanguageContext = createContext(null);

// Each language is named in its own script, so anyone can find the way back
export default function LanguageSwitch({ className = "" }) {
  const { language, choose } = useContext(LanguageContext);
  const [next, label] = language === "ur" ? ["en", "English"] : ["ur", "اردو"];
  return (
    <button type="button" lang={next} onClick={() => choose(next)}
      className={`rounded-lg border border-on-surface/15 px-3 py-1.5 text-title-sm text-on-surface hover:bg-surface-container-low ${className}`}>{label}</button>
  );
}
