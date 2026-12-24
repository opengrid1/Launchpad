import { defineConfig } from "tsup";

// One file out. The launch rules, the hook list and the ABIs are the website's own
// (pad-web/src), bundled in so the SDK and the site can never disagree.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "es2022",
  dts: true,
  clean: true,
  treeshake: true,
  external: ["viem"],
});
