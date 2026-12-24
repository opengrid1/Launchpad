import { defineConfig } from "tsup";

// One runnable file. The SDK is bundled in from ../pad-sdk so the server needs no second install.
export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  target: "node18",
  clean: true,
  banner: { js: "#!/usr/bin/env node" },
  external: ["viem", "zod", "@modelcontextprotocol/sdk"],
});
