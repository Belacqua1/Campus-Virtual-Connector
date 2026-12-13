// Moodle falso a nivel de fetch: responde según el wsfunction del cuerpo de la petición.
import { vi } from "vitest";

export type Respuesta =
  | unknown // JSON que devuelve Moodle
  | ((params: URLSearchParams) => unknown);

export interface LlamadaFalsa {
  url: string;
  wsfunction: string;
  params: URLSearchParams;
}

export function excepcionMoodle(errorcode: string, message: string) {
  return { exception: "moodle_exception", errorcode, message };
}

/** Marca una respuesta como error HTTP en vez de JSON. */
export function errorHttp(status: number) {
  return { __http: status };
}

export function instalarFetchFalso(respuestas: Record<string, Respuesta>) {
  const llamadas: LlamadaFalsa[] = [];
  const fetchFalso = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const params = new URLSearchParams(String(init?.body ?? ""));
    const wsfunction = params.get("wsfunction") ?? "";
    llamadas.push({ url: String(url), wsfunction, params });
    if (!(wsfunction in respuestas)) throw new Error(`fetchFalso: sin respuesta para ${wsfunction}`);
    const r = respuestas[wsfunction];
    const data = typeof r === "function" ? (r as (p: URLSearchParams) => unknown)(params) : r;
    if (data && typeof data === "object" && "__http" in data) {
      return new Response("error", { status: (data as { __http: number }).__http });
    }
    return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchFalso);
  return { fetchFalso, llamadas };
}

/** Los espacios de Intl (U+202F, U+00A0) varían según la versión de ICU. */
export function normalizarEspacios(s: string | null) {
  return s?.replace(/\s/g, " ") ?? s;
}
