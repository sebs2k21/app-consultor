import { defineConfig } from "vitest/config";

// Testes do núcleo (src/nucleo): TypeScript puro, roda no Node sem emulador.
export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
  },
});
