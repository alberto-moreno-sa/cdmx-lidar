import { defineConfig } from "vitest/config";

/** Unit tests for the pure modules: geometry, camera maths, decoders. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
