// Cliente mínimo de solo lectura para la API REST de Moodle (web services).

export const FUNCIONES_PERMITIDAS = [
  "core_webservice_get_site_info",
  "core_enrol_get_users_courses",
  "core_calendar_get_action_events_by_timesort",
  "core_course_get_contents",
  "mod_assign_get_assignments",
  "mod_assign_get_submission_status",
  "gradereport_user_get_grade_items",
  "gradereport_overview_get_course_grades",
  "mod_forum_get_forums_by_courses",
  "mod_forum_get_forum_discussions",
] as const;

export type FuncionMoodle = (typeof FUNCIONES_PERMITIDAS)[number];

export class MoodleError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

// Moodle espera arrays y objetos "aplanados": courseids[0]=1&courseids[1]=2
export function aplanar(params: Record<string, unknown>, prefijo = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const clave = prefijo ? `${prefijo}[${k}]` : k;
    if (typeof v === "object") aplanar(v as Record<string, unknown>, clave, out);
    else out.append(clave, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  return out;
}

export const MSG_TOKEN_INVALIDO =
  "El token del campus ya no es válido (venció o se restableció). Saca uno nuevo (README, Paso 1) y actualiza MOODLE_TOKEN.";

export const MAX_DESCARGA_BYTES = 25 * 1024 * 1024;

function errorDeMoodle(contexto: string, data: any): MoodleError {
  // Token borrado o inexistente: "invalidtoken". La primera llamada tras vencer (validuntil) da en cambio
  // "accessexception" y Moodle borra el token; el detalle "token expired" solo viene en debuginfo/message.
  const vencido =
    data.errorcode === "accessexception" && /token expired/i.test(`${data.debuginfo ?? ""} ${data.message ?? ""}`);
  if (data.errorcode === "invalidtoken" || vencido) return new MoodleError(MSG_TOKEN_INVALIDO, data.errorcode);
  return new MoodleError(`${contexto}: ${data.message ?? data.error ?? data.errorcode}`, data.errorcode);
}

export interface Descarga {
  bytes: Uint8Array;
  tipo: string | null;
}

export class MoodleClient {
  private userId?: number;

  constructor(private baseUrl: string, private token: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  /**
   * Descarga un archivo de material. Solo acepta URLs de webservice/pluginfile.php del mismo campus,
   * para que el token nunca viaje a otro sitio. Los errores nunca incluyen la URL (lleva el token).
   */
  async descargar(fileurl: string, maxBytes = MAX_DESCARGA_BYTES): Promise<Descarga> {
    let url: URL;
    try {
      url = new URL(fileurl);
    } catch {
      throw new MoodleError("URL de archivo inválida");
    }
    if (url.origin !== new URL(this.baseUrl).origin || !url.pathname.startsWith("/webservice/pluginfile.php/")) {
      throw new MoodleError("Solo se pueden descargar archivos del propio campus");
    }
    url.searchParams.set("token", this.token);
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new MoodleError(`HTTP ${res.status} al descargar el archivo`);
    const tipo = res.headers.get("content-type");
    const largo = Number(res.headers.get("content-length") ?? 0);
    if (largo > maxBytes) throw new MoodleError("El archivo es demasiado grande para leerlo (máximo 25 MB)");

    const partes: Uint8Array[] = [];
    let total = 0;
    if (res.body) {
      const lector = res.body.getReader();
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await lector.cancel();
          throw new MoodleError("El archivo es demasiado grande para leerlo (máximo 25 MB)");
        }
        partes.push(value);
      }
    }
    const bytes = new Uint8Array(total);
    let pos = 0;
    for (const p of partes) {
      bytes.set(p, pos);
      pos += p.byteLength;
    }

    // Ante un error (token inválido, sin permiso), pluginfile.php responde con un JSON en vez del archivo.
    if (tipo?.includes("application/json")) {
      let data: any;
      try {
        data = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        data = undefined;
      }
      if (data && typeof data === "object" && ("errorcode" in data || "exception" in data || "error" in data)) {
        throw errorDeMoodle("Descarga", data);
      }
    }
    return { bytes, tipo };
  }

  async call<T = any>(fn: FuncionMoodle, params: Record<string, unknown> = {}): Promise<T> {
    if (!FUNCIONES_PERMITIDAS.includes(fn)) throw new MoodleError(`Función no permitida: ${fn}`);
    const body = aplanar({ ...params, wstoken: this.token, wsfunction: fn, moodlewsrestformat: "json" });
    const res = await fetch(`${this.baseUrl}/webservice/rest/server.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new MoodleError(`HTTP ${res.status} al llamar ${fn}`);
    const data: any = await res.json();
    if (data && typeof data === "object" && "exception" in data) {
      throw errorDeMoodle(fn, data);
    }
    return data as T;
  }

  async getUserId(): Promise<number> {
    if (this.userId === undefined) {
      const info = await this.call<{ userid: number }>("core_webservice_get_site_info");
      this.userId = info.userid;
    }
    return this.userId;
  }
}

// ---------- utilidades de formato ----------

const fmtFecha = new Intl.DateTimeFormat("es-CL", {
  timeZone: process.env.TZ_DISPLAY ?? "America/Santiago",
  dateStyle: "full",
  timeStyle: "short",
});

export function fecha(unix?: number | null): string | null {
  if (!unix) return null;
  return fmtFecha.format(new Date(unix * 1000));
}

const ENTIDADES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü",
  iquest: "¿", iexcl: "¡", ordf: "ª", ordm: "º", deg: "°", laquo: "«", raquo: "»",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•",
};

// Una sola pasada: "&amp;aacute;" queda como "&aacute;" y no se decodifica dos veces.
function decodificarEntidades(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (original, ent: string) => {
    if (ent[0] !== "#") return ENTIDADES[ent] ?? original;
    const cp = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : original;
  });
}

export function textoPlano(html?: string | null, max = 2000): string {
  if (!html) return "";
  const t = decodificarEntidades(
    html.replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
}
