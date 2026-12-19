import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.QOS_UX_PORT ?? 4273);
const SIGNAL_PORT = Number(process.env.QOS_UX_SIGNAL_PORT ?? 4577);

export default defineConfig({
  testDir: "./test/ux",
  testMatch: "**/*.spec.mjs",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `node test/ux/static-server.mjs ${PORT}`,
      url: `http://127.0.0.1:${PORT}/quantum-os/`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `node test/ux/signaling-server.mjs ${SIGNAL_PORT}`,
      port: SIGNAL_PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
