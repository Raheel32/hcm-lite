import { defineConfig } from "vite";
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

// In development, the browser calls /api/... on the Vite server, and Vite forwards it to FastAPI.
// That keeps the frontend and API on one origin, so no CORS settings are needed locally.
// If port 8000 is taken by another project, start Vite with API_PROXY_TARGET=http://127.0.0.1:8001
export default defineConfig({
  plugins: [react(), tailwindcss(), iconFont],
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
});
