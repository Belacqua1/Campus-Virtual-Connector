import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { crearApp } from "../src/app.js";
import { MoodleClient } from "../src/moodle.js";

const SECRETO = "a".repeat(64);
const HERRAMIENTAS = [
  "avisos_curso",
  "contenido_curso",
  "leer_archivo",
  "listar_cursos",
  "mi_perfil",
  "notas_curso",
  "proximas_entregas",
  "resumen_notas",
  "tareas_curso",
];

let server: Server;
let base: string;

beforeAll(async () => {
  // tools/list no llama a Moodle: el cliente nunca hace peticiones en estos tests.
  const moodle = new MoodleClient("http://moodle.invalid", "token-que-no-se-usa");
  server = crearApp({ moodle, secreto: SECRETO }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("crearApp", () => {
  it("GET / responde ok (health check)", async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("un secreto incorrecto da 404 sin cuerpo", async () => {
    const res = await fetch(`${base}/mcp/${"b".repeat(64)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("un secreto ausente da 404 sin cuerpo", async () => {
    for (const ruta of ["/mcp", "/mcp/"]) {
      const res = await fetch(`${base}${ruta}`, { method: "POST" });
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("");
    }
  });

  it("otros métodos sobre /mcp/:secret dan 405 con Allow: POST", async () => {
    for (const method of ["GET", "DELETE", "PUT"]) {
      const res = await fetch(`${base}/mcp/${SECRETO}`, { method });
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });

  it("con el secreto correcto atiende MCP y lista exactamente las 9 herramientas", async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${SECRETO}`)));
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name).sort()).toEqual(HERRAMIENTAS);
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);
  });
});
