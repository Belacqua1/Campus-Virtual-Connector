import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // moodle.ts crea el formateador de fechas al importarse: la zona debe fijarse antes.
    env: { TZ_DISPLAY: "America/Santiago" },
  },
});
