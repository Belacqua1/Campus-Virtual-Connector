import express from "express";
import { timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { MoodleClient } from "./moodle.js";
import { registrarHerramientas } from "./tools.js";

const MOODLE_URL = process.env.MOODLE_URL ?? "https://campusvirtual.ucn.cl";
const MOODLE_TOKEN = process.env.MOODLE_TOKEN;
const CONNECTOR_SECRET = process.env.CONNECTOR_SECRET;
const PORT = Number(process.env.PORT ?? 3000);

if (!MOODLE_TOKEN) throw new Error("Falta la variable MOODLE_TOKEN");
if (!CONNECTOR_SECRET || CONNECTOR_SECRET.length < 32) {
  throw new Error("CONNECTOR_SECRET debe tener al menos 32 caracteres (usa: openssl rand -hex 32)");
}

const moodle = new MoodleClient(MOODLE_URL, MOODLE_TOKEN);
const secreto = Buffer.from(CONNECTOR_SECRET);

function secretoValido(s: string | undefined): boolean {
  if (!s) return false;
  const b = Buffer.from(s);
  return b.length === secreto.length && timingSafeEqual(b, secreto);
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

app.listen(PORT, () => {
  console.log(`Conector Campus Virtual UCN escuchando en :${PORT}`);
});
