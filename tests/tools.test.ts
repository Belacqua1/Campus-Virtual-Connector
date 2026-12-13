import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { MoodleClient, fecha } from "../src/moodle.js";
import { registrarHerramientas } from "../src/tools.js";
import { type Respuesta, errorHttp, excepcionMoodle, instalarFetchFalso } from "./helpers/fetchFalso.js";

const TOKEN = "token-secreto-de-prueba-xyz";
const AHORA = Date.UTC(2026, 5, 15, 12) / 1000; // 2026-06-15T12:00:00Z

function fixture(nombre: string): any {
  return JSON.parse(readFileSync(new URL(`./fixtures/${nombre}.json`, import.meta.url), "utf8"));
}

/** Levanta servidor MCP real + cliente en memoria contra un Moodle falso. */
async function conectar(respuestas: Record<string, Respuesta>) {
  const falso = instalarFetchFalso(respuestas);
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registrarHerramientas(server, new MoodleClient("https://moodle.test", TOKEN));
  const client = new Client({ name: "test", version: "0.0.0" });
  const [ladoCliente, ladoServidor] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(ladoServidor), client.connect(ladoCliente)]);

  async function llamar(name: string, args: Record<string, unknown> = {}) {
    const r: any = await client.callTool({ name, arguments: args });
    const texto: string = r.content[0].text;
    return { isError: r.isError === true, texto, datos: r.isError ? undefined : JSON.parse(texto) };
  }
  return { ...falso, llamar };
}

const SITE_INFO = { core_webservice_get_site_info: fixture("site_info") };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA * 1000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("mi_perfil", () => {
  it("devuelve los datos básicos del estudiante", async () => {
    const { llamar } = await conectar(SITE_INFO);
    expect((await llamar("mi_perfil")).datos).toEqual({
      nombre: "Estudiante Prueba",
      usuario: "eprueba",
      userid: 1234,
      sitio: "Campus Virtual de Prueba",
      moodle: "4.5.2 (Build: 20250210)",
    });
  });
});

describe("listar_cursos", () => {
  const respuestas = { ...SITE_INFO, core_enrol_get_users_courses: fixture("users_courses") };

  it("oculta cursos invisibles y terminados por defecto (AC4)", async () => {
    const { llamar, llamadas } = await conectar(respuestas);
    const { datos } = await llamar("listar_cursos");
    expect(datos).toEqual([
      {
        id: 101,
        nombre: "Cálculo I",
        sigla: "MAT-101",
        progreso: "46%",
        ultimo_acceso: fecha(1781438400),
        termina: fecha(1790164800),
      },
      { id: 104, nombre: "Programación", sigla: "INF-104", progreso: null, ultimo_acceso: null, termina: null },
    ]);
    const enrol = llamadas.find((l) => l.wsfunction === "core_enrol_get_users_courses")!;
    expect(enrol.params.get("userid")).toBe("1234");
  });

  it("con incluir_ocultos devuelve todos los cursos", async () => {
    const { llamar } = await conectar(respuestas);
    const { datos } = await llamar("listar_cursos", { incluir_ocultos: true });
    expect(datos.map((c: any) => c.id)).toEqual([101, 102, 103, 104]);
  });
});

describe("proximas_entregas", () => {
  it("consulta la ventana pedida y mapea los eventos", async () => {
    const { llamar, llamadas } = await conectar({
      core_calendar_get_action_events_by_timesort: fixture("action_events"),
    });
    const { datos } = await llamar("proximas_entregas", { dias: 10, limite: 5 });
    const p = llamadas[0].params;
    expect(p.get("timesortfrom")).toBe(String(AHORA));
    expect(p.get("timesortto")).toBe(String(AHORA + 10 * 86400));
    expect(p.get("limitnum")).toBe("5");
    expect(datos).toEqual([
      {
        actividad: "Tarea 1",
        tipo: "assign",
        curso: "Cálculo I",
        curso_id: 101,
        vence: fecha(1781784000),
        accion: "Agregar entrega",
        atrasada: false,
        url: "https://moodle.test/mod/assign/view.php?id=11",
      },
      {
        actividad: "Control 2 cierra",
        tipo: "quiz",
        curso: "Programación",
        curso_id: 104,
        vence: fecha(1782129600),
        accion: null,
        atrasada: false,
        url: "https://moodle.test/mod/quiz/view.php?id=21",
      },
    ]);
  });

  it("usa 30 días y 25 eventos por defecto", async () => {
    const { llamar, llamadas } = await conectar({ core_calendar_get_action_events_by_timesort: { events: [] } });
    expect((await llamar("proximas_entregas")).datos).toEqual([]);
    expect(llamadas[0].params.get("timesortto")).toBe(String(AHORA + 30 * 86400));
    expect(llamadas[0].params.get("limitnum")).toBe("25");
  });
});

describe("resumen_notas", () => {
  it("cruza las notas con el nombre del curso y usa el ID si no lo encuentra", async () => {
    const { llamar } = await conectar({
      ...SITE_INFO,
      gradereport_overview_get_course_grades: fixture("course_grades"),
      core_enrol_get_users_courses: fixture("users_courses"),
    });
    expect((await llamar("resumen_notas")).datos).toEqual([
      { curso: "Cálculo I", curso_id: 101, nota: "5,5" },
      { curso: 999, curso_id: 999, nota: "-" },
    ]);
  });
});
