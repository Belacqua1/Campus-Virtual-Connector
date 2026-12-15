import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { MAX_DESCARGA_BYTES, MoodleClient, fecha, textoPlano } from "./moodle.js";
import { extraerTexto } from "./archivos.js";

const soloLectura = { readOnlyHint: true, openWorldHint: true } as const;

function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function error(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return { content: [{ type: "text" as const, text: `Error del campus virtual: ${msg}` }], isError: true };
}

// Envuelve cada handler para devolver errores legibles en vez de romper la llamada.
function seguro<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      return json(await fn(args));
    } catch (e) {
      return error(e);
    }
  };
}

const idCurso = z.number().int().positive().describe("ID del curso (obtenlo con listar_cursos)");

export function registrarHerramientas(server: McpServer, moodle: MoodleClient) {
  server.registerTool(
    "mi_perfil",
    {
      title: "Mi perfil",
      description: "Datos básicos del estudiante en el Campus Virtual UCN y versión de Moodle.",
      inputSchema: {},
      annotations: soloLectura,
    },
    seguro(async () => {
      const i = await moodle.call("core_webservice_get_site_info");
      return { nombre: i.fullname, usuario: i.username, userid: i.userid, sitio: i.sitename, moodle: i.release };
    }),
  );

  server.registerTool(
    "listar_cursos",
    {
      title: "Listar cursos",
      description: "Cursos en los que está inscrito el estudiante, con su ID, progreso y último acceso.",
      inputSchema: { incluir_ocultos: z.boolean().default(false).describe("Incluir cursos ocultos o terminados") },
      annotations: soloLectura,
    },
    seguro(async ({ incluir_ocultos }: { incluir_ocultos: boolean }) => {
      const userid = await moodle.getUserId();
      const cursos: any[] = await moodle.call("core_enrol_get_users_courses", { userid });
      const ahora = Date.now() / 1000;
      return cursos
        .filter((c) => incluir_ocultos || (c.visible !== 0 && !(c.enddate && c.enddate < ahora)))
        .map((c) => ({
          id: c.id,
          nombre: c.fullname,
          sigla: c.shortname,
          progreso: c.progress != null ? `${Math.round(c.progress)}%` : null,
          ultimo_acceso: fecha(c.lastaccess),
          termina: fecha(c.enddate),
        }));
    }),
  );

  server.registerTool(
    "proximas_entregas",
    {
      title: "Próximas entregas",
      description:
        "Tareas, cuestionarios y otras actividades con fecha próxima en todos los cursos (línea de tiempo de Moodle).",
      inputSchema: {
        dias: z.number().int().min(1).max(120).default(30).describe("Cuántos días hacia adelante mirar"),
        limite: z.number().int().min(1).max(50).default(25),
      },
      annotations: soloLectura,
    },
    seguro(async ({ dias, limite }: { dias: number; limite: number }) => {
      const desde = Math.floor(Date.now() / 1000);
      const r: any = await moodle.call("core_calendar_get_action_events_by_timesort", {
        timesortfrom: desde,
        timesortto: desde + dias * 86400,
        limitnum: limite,
      });
      return (r.events ?? []).map((e: any) => ({
        actividad: e.activityname ?? e.name,
        tipo: e.modulename,
        curso: e.course?.fullname,
        curso_id: e.course?.id,
        vence: fecha(e.timesort),
        accion: e.action?.name ?? null,
        atrasada: e.overdue ?? false,
        url: e.url,
      }));
    }),
  );

  server.registerTool(
    "tareas_curso",
    {
      title: "Tareas del curso",
      description: "Tareas (assignments) de un curso con fechas, enunciado y estado de mi entrega y calificación.",
      inputSchema: { curso_id: idCurso },
      annotations: soloLectura,
    },
    seguro(async ({ curso_id }: { curso_id: number }) => {
      const r: any = await moodle.call("mod_assign_get_assignments", { courseids: [curso_id] });
      const tareas: any[] = r.courses?.[0]?.assignments ?? [];
      return Promise.all(
        tareas.map(async (t) => {
          let entrega: string | null = null;
          let calificacion: string | null = null;
          try {
            const s: any = await moodle.call("mod_assign_get_submission_status", { assignid: t.id });
            entrega = s.lastattempt?.submission?.status ?? s.lastattempt?.teamsubmission?.status ?? null;
            calificacion = s.lastattempt?.gradingstatus ?? null;
          } catch {
            /* algunos cursos no permiten ver el estado */
          }
          return {
            id: t.id,
            nombre: t.name,
            abre: fecha(t.allowsubmissionsfromdate),
            vence: fecha(t.duedate),
            cierre: fecha(t.cutoffdate),
            estado_entrega: entrega,
            estado_calificacion: calificacion,
            enunciado: textoPlano(t.intro, 1500),
            adjuntos: (t.introattachments ?? []).map((a: any) => a.filename),
          };
        }),
      );
    }),
  );

  server.registerTool(
    "notas_curso",
    {
      title: "Notas del curso",
      description: "Calificaciones detalladas de cada ítem evaluado de un curso, con retroalimentación del docente.",
      inputSchema: { curso_id: idCurso },
      annotations: soloLectura,
    },
    seguro(async ({ curso_id }: { curso_id: number }) => {
      const userid = await moodle.getUserId();
      const r: any = await moodle.call("gradereport_user_get_grade_items", { courseid: curso_id, userid });
      const items: any[] = r.usergrades?.[0]?.gradeitems ?? [];
      return items.map((g) => ({
        item: g.itemname ?? (g.itemtype === "course" ? "TOTAL DEL CURSO" : g.itemtype),
        nota: g.gradeformatted || null,
        rango: g.grademin != null ? `${g.grademin}–${g.grademax}` : null,
        porcentaje: g.percentageformatted || null,
        ponderacion: g.weightformatted || null,
        retroalimentacion: textoPlano(g.feedback, 800) || null,
        calificado: fecha(g.gradedategraded),
      }));
    }),
  );

  server.registerTool(
    "resumen_notas",
    {
      title: "Resumen de notas",
      description: "Nota total actual de cada curso inscrito.",
      inputSchema: {},
      annotations: soloLectura,
    },
    seguro(async () => {
      const userid = await moodle.getUserId();
      const [notas, cursos]: any[] = await Promise.all([
        moodle.call("gradereport_overview_get_course_grades", { userid }),
        moodle.call("core_enrol_get_users_courses", { userid }),
      ]);
      const nombre = new Map(cursos.map((c: any) => [c.id, c.fullname]));
      return (notas.grades ?? []).map((g: any) => ({
        curso: nombre.get(g.courseid) ?? g.courseid,
        curso_id: g.courseid,
        nota: g.grade,
      }));
    }),
  );

  server.registerTool(
    "contenido_curso",
    {
      title: "Contenido del curso",
      description: "Secciones, actividades y archivos de material de un curso (con enlaces).",
      inputSchema: { curso_id: idCurso },
      annotations: soloLectura,
    },
    seguro(async ({ curso_id }: { curso_id: number }) => {
      const secciones: any[] = await moodle.call("core_course_get_contents", { courseid: curso_id });
      return secciones
        .filter((s) => s.visible !== 0)
        .map((s) => ({
          seccion: s.name,
          resumen: textoPlano(s.summary, 500) || undefined,
          elementos: (s.modules ?? [])
            .filter((m: any) => m.visible !== 0)
            .map((m: any) => ({
              nombre: m.name,
              tipo: m.modname,
              url: m.url,
              archivos: (m.contents ?? [])
                .filter((c: any) => c.type === "file")
                .map((c: any) => ({ nombre: c.filename, tamano_kb: Math.round((c.filesize ?? 0) / 1024) })),
            })),
        }));
    }),
  );

  server.registerTool(
    "leer_archivo",
    {
      title: "Leer archivo del curso",
      description:
        "Descarga un archivo del material de un curso (PDF o texto) y devuelve su texto. Usa el nombre de archivo " +
        "que entrega contenido_curso. Si el texto es largo, viene por tramos: pide el siguiente con desde = hasta.",
      inputSchema: {
        curso_id: idCurso,
        archivo: z.string().min(1).describe("Nombre del archivo, tal como aparece en contenido_curso (ej. programa.pdf)"),
        elemento: z
          .string()
          .min(1)
          .optional()
          .describe("Nombre del elemento que contiene el archivo; solo si hay dos archivos con el mismo nombre"),
        desde: z.number().int().min(0).default(0).describe("Carácter desde el que se devuelve el texto"),
        max_caracteres: z.number().int().min(1000).max(50000).default(20000).describe("Máximo de caracteres a devolver"),
      },
      annotations: soloLectura,
    },
    seguro(
      async ({
        curso_id,
        archivo,
        elemento,
        desde,
        max_caracteres,
      }: {
        curso_id: number;
        archivo: string;
        elemento?: string;
        desde: number;
        max_caracteres: number;
      }) => {
        const secciones: any[] = await moodle.call("core_course_get_contents", { courseid: curso_id });
        const candidatos = secciones
          .filter((s) => s.visible !== 0)
          .flatMap((s) => (s.modules ?? []).filter((m: any) => m.visible !== 0))
          .flatMap((m: any) =>
            (m.contents ?? []).filter((c: any) => c.type === "file").map((c: any) => ({ modulo: m, archivo: c })),
          )
          .filter((x: any) => !elemento || x.modulo.name?.toLowerCase() === elemento.toLowerCase());

        let coincidencias = candidatos.filter((x: any) => x.archivo.filename === archivo);
        if (coincidencias.length === 0) {
          coincidencias = candidatos.filter((x: any) => x.archivo.filename?.toLowerCase() === archivo.toLowerCase());
        }
        if (coincidencias.length === 0) {
          throw new Error(`No encontré el archivo "${archivo}" en el curso ${curso_id}. Revisa los nombres con contenido_curso.`);
        }
        if (coincidencias.length > 1) {
          const lista = coincidencias.map((x: any) => `"${x.modulo.name}"`).join(", ");
          throw new Error(`Hay varios archivos "${archivo}" (en ${lista}). Indica cuál con el parámetro elemento.`);
        }

        const { modulo, archivo: info } = coincidencias[0];
        if ((info.filesize ?? 0) > MAX_DESCARGA_BYTES) {
          throw new Error("El archivo es demasiado grande para leerlo (máximo 25 MB)");
        }
        const descarga = await moodle.descargar(info.fileurl);
        const extraido = await extraerTexto(descarga.bytes, info.filename, info.mimetype ?? descarga.tipo);

        const total = extraido.texto.length;
        const inicio = Math.min(desde, total);
        const fin = Math.min(inicio + max_caracteres, total);
        return {
          archivo: info.filename,
          elemento: modulo.name,
          tipo: extraido.tipo,
          paginas: extraido.paginas,
          caracteres_totales: total,
          desde: inicio,
          hasta: fin,
          quedan: total - fin,
          texto: extraido.texto.slice(inicio, fin),
          aviso: extraido.aviso,
        };
      },
    ),
  );

  server.registerTool(
    "avisos_curso",
    {
      title: "Avisos del curso",
      description: "Últimos avisos/anuncios (foro de novedades) y discusiones de foros de un curso.",
      inputSchema: {
        curso_id: idCurso,
        limite: z.number().int().min(1).max(30).default(10),
        solo_avisos: z.boolean().default(true).describe("true = solo foro de Avisos/Novedades; false = todos los foros"),
      },
      annotations: soloLectura,
    },
    seguro(async ({ curso_id, limite, solo_avisos }: { curso_id: number; limite: number; solo_avisos: boolean }) => {
      const foros: any[] = await moodle.call("mod_forum_get_forums_by_courses", { courseids: [curso_id] });
      const elegidos = solo_avisos ? foros.filter((f) => f.type === "news") : foros;
      const resultado = [];
      for (const f of elegidos) {
        const d: any = await moodle.call("mod_forum_get_forum_discussions", {
          forumid: f.id,
          sortorder: 1, // más recientes primero
          page: 0,
          perpage: limite,
        });
        for (const x of d.discussions ?? []) {
          resultado.push({
            foro: f.name,
            asunto: x.subject ?? x.name,
            autor: x.userfullname,
            fecha: fecha(x.created ?? x.timemodified),
            _orden: x.created ?? x.timemodified ?? 0,
            mensaje: textoPlano(x.message, 1500),
          });
        }
      }
      return resultado
        .sort((a, b) => b._orden - a._orden)
        .slice(0, limite)
        .map(({ _orden, ...r }) => r);
    }),
  );
}
