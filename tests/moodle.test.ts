import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FUNCIONES_PERMITIDAS,
  MSG_TOKEN_INVALIDO,
  MoodleClient,
  MoodleError,
  aplanar,
  fecha,
  textoPlano,
} from "../src/moodle.js";
import { archivoFalso, errorHttp, excepcionMoodle, instalarFetchFalso, normalizarEspacios } from "./helpers/fetchFalso.js";

const TOKEN = "token-secreto-de-prueba";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("aplanar", () => {
  it("aplana arreglos y objetos como espera Moodle y convierte booleanos a 1/0", () => {
    const p = aplanar({ courseids: [7, 9], opciones: { a: true, b: false }, nulo: null, indef: undefined, s: "x" });
    expect([...p.entries()]).toEqual([
      ["courseids[0]", "7"],
      ["courseids[1]", "9"],
      ["opciones[a]", "1"],
      ["opciones[b]", "0"],
      ["s", "x"],
    ]);
  });
});

describe("MoodleClient.call", () => {
  it("rechaza funciones fuera de la lista permitida sin llamar a fetch (AC1)", async () => {
    const { fetchFalso } = instalarFetchFalso({});
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    await expect(moodle.call("core_user_update_users" as any)).rejects.toThrow("Función no permitida");
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("la lista permitida no contiene funciones de escritura ni *_view_*", () => {
    for (const fn of FUNCIONES_PERMITIDAS) {
      expect(fn).not.toMatch(/_(save|submit|add|update|delete|post|view|create|set)_/);
    }
  });

  it("envía token, función y formato json a /webservice/rest/server.php", async () => {
    const { llamadas } = instalarFetchFalso({ core_webservice_get_site_info: { userid: 5 } });
    const moodle = new MoodleClient("https://moodle.test///", TOKEN);
    expect(await moodle.call("core_webservice_get_site_info")).toEqual({ userid: 5 });
    expect(llamadas[0].url).toBe("https://moodle.test/webservice/rest/server.php");
    expect(llamadas[0].params.get("wstoken")).toBe(TOKEN);
    expect(llamadas[0].params.get("moodlewsrestformat")).toBe("json");
  });

  it("convierte una excepción de Moodle en MoodleError con errorcode", async () => {
    instalarFetchFalso({ core_webservice_get_site_info: excepcionMoodle("nopermissions", "Sin permiso") });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    const err = await moodle.call("core_webservice_get_site_info").catch((e) => e);
    expect(err).toBeInstanceOf(MoodleError);
    expect(err.code).toBe("nopermissions");
    expect(err.message).toContain("Sin permiso");
    expect(err.message).not.toContain(TOKEN);
  });

  it("convierte un error HTTP en MoodleError", async () => {
    instalarFetchFalso({ core_webservice_get_site_info: errorHttp(503) });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    await expect(moodle.call("core_webservice_get_site_info")).rejects.toThrow(
      new MoodleError("HTTP 503 al llamar core_webservice_get_site_info"),
    );
  });
});

describe("MoodleClient.getUserId", () => {
  it("consulta site_info una sola vez", async () => {
    const { fetchFalso } = instalarFetchFalso({ core_webservice_get_site_info: { userid: 42 } });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    expect(await moodle.getUserId()).toBe(42);
    expect(await moodle.getUserId()).toBe(42);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("fecha (AC5)", () => {
  it("devuelve null si no hay timestamp", () => {
    expect(fecha(null)).toBeNull();
    expect(fecha(undefined)).toBeNull();
    expect(fecha(0)).toBeNull();
  });

  it("formatea en es-CL con la zona America/Santiago", () => {
    // 2025-12-13T23:59:00Z = 20:59 en Santiago (UTC-3 en verano)
    expect(normalizarEspacios(fecha(1765670340))).toBe("sábado, 13 de diciembre de 2025, 8:59 p. m.");
  });
});

describe("textoPlano (AC6)", () => {
  it("devuelve cadena vacía sin HTML", () => {
    expect(textoPlano(null)).toBe("");
    expect(textoPlano(undefined)).toBe("");
  });

  it("quita etiquetas, convierte saltos y decodifica las entidades básicas", () => {
    expect(textoPlano("<p>Hola&nbsp;<b>mundo</b></p><p>A &amp; B &lt;c&gt; &quot;d&quot; &#39;e&#39;</p>")).toBe(
      "Hola mundo\nA & B <c> \"d\" 'e'",
    );
    expect(textoPlano("uno<br>dos<br/>tres")).toBe("uno\ndos\ntres");
  });

  it("colapsa saltos de línea repetidos", () => {
    expect(textoPlano("a<br><br><br><br>b")).toBe("a\n\nb");
  });

  it("decodifica las entidades de letras del español", () => {
    expect(textoPlano("&aacute;&eacute;&iacute;&oacute;&uacute;&ntilde;&uuml;")).toBe("áéíóúñü");
    expect(textoPlano("&Aacute;&Eacute;&Iacute;&Oacute;&Uacute;&Ntilde;&Uuml;")).toBe("ÁÉÍÓÚÑÜ");
    expect(textoPlano("&iquest;Entregaste la tarea? &iexcl;S&iacute;!")).toBe("¿Entregaste la tarea? ¡Sí!");
  });

  it("decodifica entidades numéricas decimales y hexadecimales", () => {
    expect(textoPlano("Evaluaci&#243;n &#xF3; &#XF3; &#8211; &#128218;")).toBe("Evaluación ó ó – 📚");
  });

  it("no decodifica dos veces ni rompe entidades desconocidas o inválidas", () => {
    expect(textoPlano("&amp;aacute;")).toBe("&aacute;");
    expect(textoPlano("&foo; &#99999999;")).toBe("&foo; &#99999999;");
  });

  it("trunca con … en el límite", () => {
    expect(textoPlano("abcdefghij", 4)).toBe("abcd…");
    expect(textoPlano("abcd", 4)).toBe("abcd");
  });
});

describe("MoodleClient.descargar (AC11, AC14)", () => {
  const URL_OK = "https://moodle.test/webservice/pluginfile.php/55/mod_resource/content/1/programa.pdf";

  it("rechaza otro origen u otra ruta sin llamar a fetch", async () => {
    const { fetchFalso } = instalarFetchFalso({});
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    for (const url of [
      "https://otro.test/webservice/pluginfile.php/1/x.pdf",
      "http://moodle.test/webservice/pluginfile.php/1/x.pdf",
      "https://moodle.test/pluginfile.php/1/x.pdf",
      "https://moodle.test/webservice/rest/server.php",
      "no es una url",
    ]) {
      await expect(moodle.descargar(url)).rejects.toThrow(MoodleError);
    }
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("agrega el token y devuelve los bytes y el tipo", async () => {
    const { llamadas } = instalarFetchFalso({ pluginfile: archivoFalso("hola", "text/plain") });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    const d = await moodle.descargar(URL_OK);
    expect(new TextDecoder().decode(d.bytes)).toBe("hola");
    expect(d.tipo).toBe("text/plain");
    expect(new URL(llamadas[0].url).searchParams.get("token")).toBe(TOKEN);
  });

  it("aplica el límite de tamaño", async () => {
    instalarFetchFalso({ pluginfile: archivoFalso("x".repeat(2000), "text/plain") });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    await expect(moodle.descargar(URL_OK, 1000)).rejects.toThrow("demasiado grande");
  });

  it("convierte el JSON de error de pluginfile en MoodleError, sin el token", async () => {
    instalarFetchFalso({
      pluginfile: archivoFalso(JSON.stringify({ error: "Sin permiso", errorcode: "nopermissions" }), "application/json"),
    });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    const e: any = await moodle.descargar(URL_OK).catch((x) => x);
    expect(e).toBeInstanceOf(MoodleError);
    expect(e.code).toBe("nopermissions");
    expect(e.message).not.toContain(TOKEN);
  });

  it("un error HTTP no muestra la URL con el token", async () => {
    instalarFetchFalso({ pluginfile: errorHttp(403) });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    const e: any = await moodle.descargar(URL_OK).catch((x) => x);
    expect(e.message).toBe("HTTP 403 al descargar el archivo");
  });

  it("invalidtoken da el mensaje de token vencido (en descargas y en llamadas)", async () => {
    instalarFetchFalso({
      pluginfile: archivoFalso(JSON.stringify({ error: "Invalid token", errorcode: "invalidtoken" }), "application/json"),
      core_webservice_get_site_info: excepcionMoodle("invalidtoken", "Ficha (token) no válida"),
    });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    await expect(moodle.descargar(URL_OK)).rejects.toThrow(MSG_TOKEN_INVALIDO);
    await expect(moodle.call("core_webservice_get_site_info")).rejects.toThrow(MSG_TOKEN_INVALIDO);
  });

  it("la primera llamada tras vencer (accessexception con token expired) también da el mensaje de token vencido", async () => {
    instalarFetchFalso({
      core_webservice_get_site_info: {
        ...excepcionMoodle("accessexception", "Excepción al control de acceso"),
        debuginfo: "Invalid token - token expired - check validuntil time for the token",
      },
      core_enrol_get_users_courses: excepcionMoodle("accessexception", "Excepción al control de acceso"),
    });
    const moodle = new MoodleClient("https://moodle.test", TOKEN);
    await expect(moodle.call("core_webservice_get_site_info")).rejects.toThrow(MSG_TOKEN_INVALIDO);
    // Otra accessexception (sin "token expired") no se confunde con un token vencido.
    await expect(moodle.call("core_enrol_get_users_courses")).rejects.toThrow("Excepción al control de acceso");
  });
});
