import { defineConfig } from "vitest/config";

// Las pruebas de integración comparten un Strapi local con datos sintéticos:
// se corren en serie para que el orden de escrituras sea reproducible.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
