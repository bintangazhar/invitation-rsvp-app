import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  // index.html, app.js, styles.css and assets/ are copied as-is from public/
  publicDir: "public",
  plugins: [cloudflare()],
});
