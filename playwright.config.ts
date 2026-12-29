import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  retries: 0,
  use: {
    baseURL: process.env.BOOM_BASE_URL || "http://127.0.0.1:3000",
    headless: true,
  },
  webServer: process.env.BOOM_BASE_URL
    ? undefined
    : {
        command: "BOOM_ROUND_MS=12000 PORT=3000 node server.mjs",
        url: "http://127.0.0.1:3000",
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
