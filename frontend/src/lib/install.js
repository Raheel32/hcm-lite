// "Add to home screen". Chrome and Edge offer it through an event that must be caught early; iPhones have no such event.
import { useSyncExternalStore } from "react";

let offer = null;
const listeners = new Set();
const tell = () => listeners.forEach((listener) => listener());

const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e; tell(); });
window.addEventListener("appinstalled", () => { offer = null; tell(); });

export function startApp() {
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {})); // the app also works without it
  }
}

// "prompt": the browser can install it. "steps": an iPhone, where the person does it by hand. null: nothing to offer.
export function useInstall() {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => (standalone() ? null : offer ? "prompt" : isApple ? "steps" : null),
  );
}

export async function install() {
  const event = offer;
  offer = null; // an offer works once
  tell();
  await event?.prompt();
}
