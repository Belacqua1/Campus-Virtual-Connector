import express from "express";
import { timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { MoodleClient } from "./moodle.js";
import { registrarHerramientas } from "./tools.js";

export function crearApp({ moodle, secreto }: { moodle: MoodleClient; secreto: string }) {
  const esperado = Buffer.from(secreto);

  function secretoValido(s: string | undefined): boolean {
    if (!s) return false;
    const b = Buffer.from(s);
    return b.length === esperado.length && timingSafeEqual(b, esperado);
  }

  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.type("text/plain").send("ok");
  });

  // La URL del conector incluye el secreto: https://tu-app.onrender.com/mcp/<CONNECTOR_SECRET>
  app.post("/mcp/:secret", async (req, res) => {
    if (!secretoValido(req.params.secret)) {
      res.status(404).end();
      return;
    }
    // Modo sin estado: un servidor y un transporte nuevos por petición.
    const server = new McpServer({ name: "campus-virtual-ucn", version: "1.0.0" });
    registrarHerramientas(server, moodle);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Error interno" }, id: null });
      }
    }
  });

  app.all("/mcp/:secret", (_req, res) => {
    res.status(405).set("Allow", "POST").end();
  });

  // Cualquier otra ruta: 404 sin cuerpo (no revela qué rutas existen).
  app.use((_req, res) => {
    res.status(404).end();
  });

  return app;
}
