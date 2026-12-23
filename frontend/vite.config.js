import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { ICONS } from "./src/components/icons.js";

// Fills %ICON_FONT_URL% in index.html with a Google Fonts address that holds only the icons we use.
const iconFont = {
  name: "hcm-icon-font",
  transformIndexHtml: (html) =>
    html.replace(
      "%ICON_FONT_URL%",
      "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0" +
        `&icon_names=${ICONS.join(",")}&display=block`
    ),
};

// The page's own content security policy, added to production builds only (the dev server needs inline scripts).
// It is written here, not in vercel.json, because it must name the API address. vercel.json forbids framing.
const contentPolicy = (mode) => ({
  name: "hcm-content-policy",
  apply: "build",
  transformIndexHtml() {
    const address = process.env.VITE_API_URL || loadEnv(mode, process.cwd(), "VITE_").VITE_API_URL || "";
    if (process.env.VERCEL && !address) {
      throw new Error("Set VITE_API_URL in the Vercel project to the API address, e.g. https://hcm-lite-api.onrender.com");
    }
    const policy = [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:", // data: is the QR code of the two-step login
      "manifest-src 'self'",
      "worker-src 'self'", // public/sw.js
      `connect-src 'self'${address ? ` ${new URL(address).origin}` : ""}`,
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; ");
    return [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }];
  },
});

// In development, the browser calls /api/... on the Vite server, and Vite forwards it to FastAPI.
// That keeps the frontend and API on one origin, so no CORS settings are needed locally.
// If port 8000 is taken by another project, start Vite with API_PROXY_TARGET=http://127.0.0.1:8001
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), iconFont, contentPolicy(mode)],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET || "http://127.0.0.1:8000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
}));
