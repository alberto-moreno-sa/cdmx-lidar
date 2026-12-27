import { defineConfig } from "tsup";

/**
 * Two entries that share chunks: `.` (store, hooks, HUD, pure maths — no
 * three.js) and `./canvas` (the wireframe stage, three.js). Splitting keeps
 * every shared module — the store above all — in one chunk, so a consumer
 * that loads the canvas lazily still writes the same store the HUD reads.
 */
export default defineConfig({
  entry: {
    index: "src/index.ts",
    canvas: "src/canvas.ts",
  },
  format: ["esm"],
  splitting: true,
  dts: true,
  sourcemap: true,
  clean: true,
  target: "es2022",
  external: [/^three(\/.*)?$/, "react", "react-dom", "react/jsx-runtime"],
});
