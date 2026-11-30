import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Credenciales de los E2E (no se suben a git): ver .env.e2e.example
if (existsSync(".env.e2e")) process.loadEnvFile(".env.e2e");

export default defineConfig({
  testDir: "./e2e",
  // Corre antes de toda la suite: crea el tenant E2E vía SuperAdmin si no existe.
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "html",
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
