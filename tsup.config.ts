import { defineConfig } from "tsup";

/** Two entries sharing chunks, so both use the same store. */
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
