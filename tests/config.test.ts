import { describe, expect, it } from "vitest";
import { cargarConfig } from "../src/config.js";

const TOKEN = "token-de-prueba-0123456789abcdef";
const SECRETO = "s".repeat(32);

describe("cargarConfig", () => {
  it("usa los valores por defecto de la UCN y el puerto 3000", () => {
    expect(cargarConfig({ MOODLE_TOKEN: TOKEN, CONNECTOR_SECRET: SECRETO })).toEqual({
      moodleUrl: "https://campusvirtual.ucn.cl",
      moodleToken: TOKEN,
      secreto: SECRETO,
      puerto: 3000,
    });
  });

  it("respeta MOODLE_URL y PORT del entorno", () => {
    const c = cargarConfig({
      MOODLE_TOKEN: TOKEN,
      CONNECTOR_SECRET: SECRETO,
      MOODLE_URL: "http://localhost:8080",
      PORT: "4000",
    });
    expect(c.moodleUrl).toBe("http://localhost:8080");
    expect(c.puerto).toBe(4000);
  });

  it("falla si falta MOODLE_TOKEN", () => {
    expect(() => cargarConfig({ CONNECTOR_SECRET: SECRETO })).toThrow("Falta la variable MOODLE_TOKEN");
  });

  it("falla si CONNECTOR_SECRET falta o es corto, sin mostrar su valor", () => {
    const corto = "secreto-corto-visible";
    expect(() => cargarConfig({ MOODLE_TOKEN: TOKEN })).toThrow(/CONNECTOR_SECRET debe tener al menos 32/);
    try {
      cargarConfig({ MOODLE_TOKEN: TOKEN, CONNECTOR_SECRET: corto });
      expect.unreachable();
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toMatch(/CONNECTOR_SECRET debe tener al menos 32/);
      expect(msg).not.toContain(corto);
      expect(msg).not.toContain(TOKEN);
    }
  });

  it("falla si PORT no es un número válido", () => {
    expect(() => cargarConfig({ MOODLE_TOKEN: TOKEN, CONNECTOR_SECRET: SECRETO, PORT: "abc" })).toThrow(/PORT/);
  });
});
