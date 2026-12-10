import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/stubs/empty.ts") } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 180000, hookTimeout: 60000, fileParallelism: false },
});
