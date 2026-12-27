import {defineConfig} from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  reporter: "list",
  use: {baseURL: "http://127.0.0.1:8766", channel: process.env.PW_CHANNEL || "chrome", trace: "retain-on-failure"},
  webServer: {command: "node tests/helpers/serve.js", url: "http://127.0.0.1:8766", reuseExistingServer: false},
});
