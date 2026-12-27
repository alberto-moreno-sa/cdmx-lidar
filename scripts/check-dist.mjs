#!/usr/bin/env node
// Checks the built package keeps three promises a consumer relies on:
//   1. the root entry's import graph reaches neither `three` nor `@react-three/*`,
//      so a page can render the HUD and the store without the renderer;
//   2. the canvas entry's graph reaches no `@react-three/*` (that is the
//      legacy survey entry's optional peer);
//   3. `ciudadStore` is defined in exactly one file, so the HUD, the frame and
//      the lazily loaded canvas all read and write the same store.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const dist = resolve("dist");
const IMPORT =
  /(?:import|export)\s*(?:[^"'()]*?\s*from\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

const graph = (entry) => {
  const seen = new Set();
  const external = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(IMPORT)) {
      const spec = m[1] ?? m[2];
      if (!spec) continue;
      if (spec.startsWith(".")) walk(resolve(dirname(file), spec));
      else external.add(spec);
    }
  };
  walk(join(dist, entry));
  return {
    files: [...seen].map((f) => f.slice(dist.length + 1)),
    external: [...external].sort(),
  };
};

const reaches = (g, test) => g.external.filter(test);
const isThree = (s) => s === "three" || s.startsWith("three/");
const isFiber = (s) => s.startsWith("@react-three/");

const root = graph("index.js");
const canvas = graph("canvas.js");
const survey = graph("survey.js");
const storeFiles = readdirSync(dist).filter(
  (f) =>
    f.endsWith(".js") &&
    /\b(?:const|let|var)\s+ciudadStore\s*=/.test(
      readFileSync(join(dist, f), "utf8"),
    ),
);

const problems = [];
if (reaches(root, isThree).length) problems.push("index.js reaches three");
if (reaches(root, isFiber).length)
  problems.push("index.js reaches @react-three");
if (reaches(canvas, isFiber).length)
  problems.push("canvas.js reaches @react-three");
if (storeFiles.length !== 1)
  problems.push(
    `ciudadStore is defined in ${storeFiles.length} files: ${storeFiles.join(", ")}`,
  );

for (const [name, g] of [
  ["index.js", root],
  ["canvas.js", canvas],
  ["survey.js", survey],
])
  console.log(
    `${name}: ${g.files.join(" + ")} — externals: ${g.external.join(", ")}`,
  );
console.log(`ciudadStore defined in: ${storeFiles.join(", ")}`);

if (problems.length) {
  console.error(problems.map((p) => `FAIL ${p}`).join("\n"));
  process.exit(1);
}
console.log("check:dist ok");
