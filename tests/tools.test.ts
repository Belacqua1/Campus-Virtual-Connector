import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { MoodleClient, fecha } from "../src/moodle.js";
import { registrarHerramientas } from "../src/tools.js";
import { type Respuesta, archivoFalso, errorHttp, excepcionMoodle, instalarFetchFalso } from "./helpers/fetchFalso.js";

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

describe("tareas_curso", () => {
  const respuestas = {
    mod_assign_get_assignments: fixture("assignments"),
    // La tarea 12 no permite ver el estado de entrega.
    mod_assign_get_submission_status: (p: URLSearchParams) =>
      p.get("assignid") === "11" ? fixture("submission_status") : excepcionMoodle("nopermissions", "Sin permiso"),
  };

  it("devuelve cada tarea con fechas, enunciado y estado; si el estado falla, lo deja en null (AC3)", async () => {
    const { llamar, llamadas } = await conectar(respuestas);
    const { isError, datos } = await llamar("tareas_curso", { curso_id: 101 });
    expect(isError).toBe(false);
    expect(llamadas[0].params.get("courseids[0]")).toBe("101");
    expect(datos).toEqual([
      {
        id: 11,
        nombre: "Tarea 1",
        abre: fecha(1780660800),
        vence: fecha(1781784000),
        cierre: null,
        estado_entrega: "submitted",
        estado_calificacion: "notgraded",
        enunciado: "Resolver la guía de ejercicios.\nFormato PDF.",
        adjuntos: ["guia.pdf"],
      },
      {
        id: 12,
        nombre: "Tarea 2",
        abre: null,
        vence: fecha(1783252800),
        cierre: fecha(1783252800),
        estado_entrega: null,
        estado_calificacion: null,
        enunciado: "",
        adjuntos: [],
      },
    ]);
  });
});

describe("notas_curso", () => {
  it("devuelve cada ítem con nota, rango, ponderación y retroalimentación", async () => {
    const { llamar, llamadas } = await conectar({ ...SITE_INFO, gradereport_user_get_grade_items: fixture("grade_items") });
    const { datos } = await llamar("notas_curso", { curso_id: 101 });
    const p = llamadas.find((l) => l.wsfunction === "gradereport_user_get_grade_items")!.params;
    expect(p.get("courseid")).toBe("101");
    expect(p.get("userid")).toBe("1234");
    expect(datos).toEqual([
      {
        item: "Control 1",
        nota: "6,0",
        rango: "1–7",
        porcentaje: "83,33 %",
        ponderacion: "20,00 %",
        retroalimentacion: "Muy bien, revisa el ítem 3.",
        calificado: fecha(1781092800),
      },
      {
        item: "TOTAL DEL CURSO",
        nota: null,
        rango: "1–7",
        porcentaje: null,
        ponderacion: null,
        retroalimentacion: null,
        calificado: null,
      },
    ]);
  });
});

describe("contenido_curso", () => {
  it("lista secciones y elementos visibles con sus archivos (AC4)", async () => {
    const { llamar } = await conectar({ core_course_get_contents: fixture("course_contents") });
    expect((await llamar("contenido_curso", { curso_id: 101 })).datos).toEqual([
      {
        seccion: "General",
        resumen: "Bienvenidos al curso",
        elementos: [
          { nombre: "Avisos", tipo: "forum", url: "https://moodle.test/mod/forum/view.php?id=31", archivos: [] },
          {
            nombre: "Programa",
            tipo: "resource",
            url: "https://moodle.test/mod/resource/view.php?id=32",
            archivos: [{ nombre: "programa.pdf", tamano_kb: 200 }],
          },
        ],
      },
      { seccion: "Unidad 1", elementos: [] },
    ]);
  });
});

describe("leer_archivo (AC10–AC13)", () => {
  const PDF = new Uint8Array(readFileSync(new URL("./fixtures/apunte.pdf", import.meta.url)));
  const base = "https://moodle.test/webservice/pluginfile.php";
  const archivo = (filename: string, mimetype: string, ruta: string, filesize = 1024) => ({
    type: "file",
    filename,
    mimetype,
    filesize,
    fileurl: `${base}/${ruta}/${filename}?forcedownload=1`,
  });
  const contenidos = [
    {
      name: "General",
      visible: 1,
      modules: [
        { name: "Programa", modname: "resource", visible: 1, contents: [archivo("programa.pdf", "application/pdf", "1")] },
        { name: "Apunte U1", modname: "resource", visible: 1, contents: [archivo("apunte.pdf", "application/pdf", "2")] },
        { name: "Apunte U2", modname: "resource", visible: 1, contents: [archivo("apunte.pdf", "application/pdf", "3")] },
        { name: "Notas", modname: "resource", visible: 1, contents: [archivo("notas.txt", "text/plain", "4")] },
        {
          name: "Presentación",
          modname: "resource",
          visible: 1,
          contents: [archivo("clase.pptx", "application/vnd.ms-powerpoint", "5")],
        },
        { name: "Oculto", modname: "resource", visible: 0, contents: [archivo("secreto.pdf", "application/pdf", "6")] },
        {
          name: "Enorme",
          modname: "resource",
          visible: 1,
          contents: [archivo("enorme.pdf", "application/pdf", "7", 30 * 1024 * 1024)],
        },
      ],
    },
  ];
  const respuestas = {
    core_course_get_contents: contenidos,
    pluginfile: () => archivoFalso(PDF, "application/pdf"),
  };

  it("extrae el texto de un PDF página por página", async () => {
    const { llamar, llamadas } = await conectar(respuestas);
    const r = await llamar("leer_archivo", { curso_id: 101, archivo: "programa.pdf" });
    expect(r.isError).toBe(false);
    expect(r.datos).toMatchObject({
      archivo: "programa.pdf",
      elemento: "Programa",
      tipo: "pdf",
      paginas: 2,
      desde: 0,
      quedan: 0,
      aviso: null,
    });
    expect(r.datos.texto).toContain("[Página 1]");
    expect(r.datos.texto).toContain("Unidad uno: grafos");
    expect(r.datos.texto).toContain("[Página 2]");
    expect(r.datos.texto).toContain("arboles y recorridos");
    expect(r.datos.hasta).toBe(r.datos.caracteres_totales);
    // Descargó la URL del archivo pedido, con el token.
    const descarga = llamadas.find((l) => l.wsfunction === "pluginfile")!;
    expect(new URL(descarga.url).pathname).toBe("/webservice/pluginfile.php/1/programa.pdf");
    expect(new URL(descarga.url).searchParams.get("token")).toBe(TOKEN);
  });

  it("lee archivos de texto y compara el nombre sin distinguir mayúsculas", async () => {
    const { llamar } = await conectar({ ...respuestas, pluginfile: archivoFalso("Ejercicio 1: ñandú", "text/plain") });
    const r = await llamar("leer_archivo", { curso_id: 101, archivo: "NOTAS.TXT" });
    expect(r.datos).toMatchObject({ archivo: "notas.txt", tipo: "texto", paginas: null, texto: "Ejercicio 1: ñandú" });
  });

  it("pagina el texto con desde y max_caracteres (AC13)", async () => {
    const { llamar } = await conectar({ ...respuestas, pluginfile: archivoFalso("a".repeat(2500), "text/plain") });
    const r = await llamar("leer_archivo", { curso_id: 101, archivo: "notas.txt", desde: 1000, max_caracteres: 1000 });
    expect(r.datos).toMatchObject({ caracteres_totales: 2500, desde: 1000, hasta: 2000, quedan: 500 });
    expect(r.datos.texto).toHaveLength(1000);
    const fin = await llamar("leer_archivo", { curso_id: 101, archivo: "notas.txt", desde: 9999 });
    expect(fin.datos).toMatchObject({ desde: 2500, hasta: 2500, quedan: 0, texto: "" });
  });

  it("pide elemento cuando hay dos archivos con el mismo nombre, y lo usa", async () => {
    const { llamar } = await conectar(respuestas);
    const ambiguo = await llamar("leer_archivo", { curso_id: 101, archivo: "apunte.pdf" });
    expect(ambiguo.isError).toBe(true);
    expect(ambiguo.texto).toContain('"Apunte U1"');
    expect(ambiguo.texto).toContain('"Apunte U2"');
    const r = await llamar("leer_archivo", { curso_id: 101, archivo: "apunte.pdf", elemento: "Apunte U2" });
    expect(r.datos.elemento).toBe("Apunte U2");
  });

  it("no encuentra archivos inexistentes ni de módulos ocultos", async () => {
    const { llamar, llamadas } = await conectar(respuestas);
    for (const nombre of ["no-existe.pdf", "secreto.pdf"]) {
      const r = await llamar("leer_archivo", { curso_id: 101, archivo: nombre });
      expect(r.isError).toBe(true);
      expect(r.texto).toMatch(/^Error del campus virtual: No encontré el archivo/);
    }
    expect(llamadas.some((l) => l.wsfunction === "pluginfile")).toBe(false);
  });

  it("rechaza tipos no soportados y archivos de más de 25 MB", async () => {
    const { llamar } = await conectar({ ...respuestas, pluginfile: archivoFalso("PK", "application/zip") });
    const pptx = await llamar("leer_archivo", { curso_id: 101, archivo: "clase.pptx" });
    expect(pptx.isError).toBe(true);
    expect(pptx.texto).toContain("solo se puede leer el texto de archivos PDF y de texto");
    const enorme = await llamar("leer_archivo", { curso_id: 101, archivo: "enorme.pdf" });
    expect(enorme.isError).toBe(true);
    expect(enorme.texto).toContain("demasiado grande");
  });
});

describe("avisos_curso", () => {
  const respuestas = {
    mod_forum_get_forums_by_courses: fixture("forums"),
    mod_forum_get_forum_discussions: (p: URLSearchParams) =>
      fixture(p.get("forumid") === "1" ? "discussions_avisos" : "discussions_consultas"),
  };

  it("por defecto lee solo el foro de avisos, del más reciente al más antiguo (AC4)", async () => {
    const { llamar, llamadas } = await conectar(respuestas);
    const { datos } = await llamar("avisos_curso", { curso_id: 101 });
    const foros = llamadas.filter((l) => l.wsfunction === "mod_forum_get_forum_discussions");
    expect(foros.map((l) => l.params.get("forumid"))).toEqual(["1"]);
    expect(foros[0].params.get("perpage")).toBe("10");
    expect(datos).toEqual([
      {
        foro: "Avisos",
        asunto: "Prueba reprogramada",
        autor: "Docente Prueba",
        fecha: fecha(1781438400),
        mensaje: "La prueba se mueve al jueves.",
      },
      {
        foro: "Avisos",
        asunto: "Cambio de sala",
        autor: "Docente Prueba",
        fecha: fecha(1781092800),
        mensaje: "Nos vemos en la sala A-12.",
      },
    ]);
  });

  it("respeta el límite", async () => {
    const { llamar } = await conectar(respuestas);
    const { datos } = await llamar("avisos_curso", { curso_id: 101, limite: 1 });
    expect(datos.map((d: any) => d.asunto)).toEqual(["Prueba reprogramada"]);
  });

  it("con solo_avisos=false mezcla todos los foros ordenados por fecha", async () => {
    const { llamar } = await conectar(respuestas);
    const { datos } = await llamar("avisos_curso", { curso_id: 101, solo_avisos: false });
    expect(datos.map((d: any) => [d.foro, d.asunto])).toEqual([
      ["Avisos", "Prueba reprogramada"],
      ["Foro de consultas", "Duda tarea 1"],
      ["Avisos", "Cambio de sala"],
    ]);
  });
});

describe("errores (AC2)", () => {
  it("una excepción de Moodle da isError con texto legible y sin el token", async () => {
    const { llamar } = await conectar({
      core_webservice_get_site_info: excepcionMoodle("invalidtoken", "Token no válido"),
    });
    const r = await llamar("mi_perfil");
    expect(r.isError).toBe(true);
    expect(r.texto).toMatch(/^Error del campus virtual: /);
    expect(r.texto).toContain("Token no válido");
    expect(r.texto).not.toContain(TOKEN);
  });

  it("un error HTTP da isError", async () => {
    const { llamar } = await conectar({ core_webservice_get_site_info: errorHttp(500) });
    const r = await llamar("listar_cursos");
    expect(r.isError).toBe(true);
    expect(r.texto).toBe("Error del campus virtual: HTTP 500 al llamar core_webservice_get_site_info");
  });

  it("un timeout o fallo de red da isError sin romper la llamada", async () => {
    const { llamar } = await conectar({
      core_course_get_contents: () => {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      },
    });
    const r = await llamar("contenido_curso", { curso_id: 101 });
    expect(r.isError).toBe(true);
    expect(r.texto).toMatch(/^Error del campus virtual: .*timeout/);
    expect(r.texto).not.toContain(TOKEN);
  });
});
