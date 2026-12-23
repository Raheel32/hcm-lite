import { useState } from "react";
import { t } from "../i18n/index.js";
import { install, useInstall } from "../lib/install.js";
import { Modal } from "./forms.jsx";
import { Button, Icon } from "./ui.jsx";

// Shown only where the app can still be put on the home screen
export default function InstallButton({ className = "" }) {
  const way = useInstall();
  const [steps, setSteps] = useState(false);
  if (!way) return null;
  return (
    <>
      <button type="button" onClick={() => (way === "prompt" ? install() : setSteps(true))} className={`flex items-center gap-space-sm rounded-lg text-title-sm ${className}`}>
        <Icon name="download" className="text-[20px]" /> {t("Install app")}
      </button>
      {steps && (
        <Modal title="Put HCM Lite on your home screen" icon="download" onClose={() => setSteps(false)}>
          <ol className="list-decimal space-y-2 p-space-lg ps-10 text-body-lg text-on-surface">
            <li>{t("In Safari, tap the Share button.")}</li>
            <li>{t("Choose “Add to Home Screen”.")}</li>
            <li>{t("Tap “Add”. HCM Lite then opens like any other app.")}</li>
          </ol>
          <div className="flex justify-end bg-surface-container-low px-space-lg py-space-md"><Button type="button" variant="secondary" data-cancel onClick={() => setSteps(false)}>Close</Button></div>
        </Modal>
      )}
    </>
  );
}
