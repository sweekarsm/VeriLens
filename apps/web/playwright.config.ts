import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3000",
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  webServer: process.env.E2E_MANAGED
    ? undefined
    : [
        {
          command:
            "..\\..\\.venv\\Scripts\\python.exe -m uvicorn app.main:app --app-dir ../api --host 127.0.0.1 --port 8000",
          url: "http://127.0.0.1:8000/health",
          reuseExistingServer: true,
          timeout: 30_000,
          env: {
            VERILENS_COMPUTE_PROFILE: process.env.VERILENS_COMPUTE_PROFILE || "mock",
            VERILENS_DATA_DIR: "../../data/e2e_data",
          },
        },
        {
          command: "node ./node_modules/next/dist/bin/next start --port 3000",
          url: "http://127.0.0.1:3000",
          reuseExistingServer: true,
          timeout: 30_000,
        },
      ],
});
