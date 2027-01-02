import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["bin/test/*.js"],
    exclude: ["bin/test/setup.js"],
    setupFiles: ["bin/test/setup.js"],
  },
});
