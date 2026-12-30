import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    // Never set `host` here: the dev server must stay reachable from this computer only.
    port: 5173,
    // The API allows one exact origin, so another port would not work.
    strictPort: true,
    // Docker on Windows does not forward file change events.
    watch: { usePolling: process.env.WATCH_POLLING === "true" },
  },
  test: {
    environment: "jsdom",
    // Far from Israel: code that uses the time zone of the computer fails the tests.
    env: { TZ: "America/New_York" },
    setupFiles: "src/test/setup.ts",
    restoreMocks: true,
    unstubGlobals: true,
  },
});
