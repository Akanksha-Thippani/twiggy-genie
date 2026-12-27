import { defineConfig } from "vitest/config";
import { config } from "dotenv";
import path from "node:path";
config({ path: ".env.local", quiet: true });
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30000, hookTimeout: 30000, fileParallelism: false },
});
