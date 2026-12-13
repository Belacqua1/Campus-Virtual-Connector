// Utilidades para obtener y probar tu token del Campus Virtual UCN.
//   npm run token -- login                 → usuario + contraseña (solo si el campus permite login manual)
//   npm run token -- sso                   → pasos para obtenerlo si entras con Google (@alumnos.ucn.cl)
//   npm run token -- decodificar "<url>"   → extrae el token de la URL moodlemobile://token=...
//   npm run token -- probar                → verifica el token de MOODLE_TOKEN y qué funciones permite
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { FUNCIONES_PERMITIDAS } from "../src/moodle.js";

const BASE = (process.env.MOODLE_URL ?? "https://campusvirtual.ucn.cl").replace(/\/+$/, "");
const SERVICIO = "moodle_mobile_app";
const [modo, arg] = process.argv.slice(2);

async function login() {
  const rl = createInterface({ input: stdin, output: stdout });
  const username = await rl.question("Usuario: ");
  const password = await rl.question("Contraseña (se verá en pantalla): ");
  rl.close();
  const body = new URLSearchParams({ username, password, service: SERVICIO });
  const res = await fetch(`${BASE}/login/token.php`, { method: "POST", body });
  const data: any = await res.json();
  if (data.token) {
    console.log(`\nMOODLE_TOKEN=${data.token}\n`);
  } else {
    console.error("\nNo se obtuvo token:", data.error ?? data);
    console.error("Si entras con tu cuenta Google @alumnos.ucn.cl, usa:  npm run token -- sso");
  }
}

function sso() {
  const passport = Math.floor(Math.random() * 1e9);
  console.log(`
1. En Chrome, inicia sesión en ${BASE} con tu cuenta Google @alumnos.ucn.cl.
2. Abre las herramientas de desarrollador (F12) → pestaña Consola (Console).
3. En la misma pestaña, pega en la barra de direcciones y abre:

   ${BASE}/admin/tool/mobile/launch.php?service=${SERVICIO}&passport=${passport}&urlscheme=moodlemobile

4. En la consola aparecerá un error rojo: Failed to launch 'moodlemobile://token=...'
   Copia todo lo que va entre comillas (o búscalo en la pestaña Red/Network → launch.php → encabezado Location).
5. Ejecuta:  npm run token -- decodificar "moodlemobile://token=..."
   (o, sin Node, en la misma consola:  atob("<lo que va después de token=>").split(":::")[1])
   El token final tiene 32 caracteres (0-9, a-f). Si pegas el texto codificado, el campus dirá "Ficha (token) no válida".
`);
}

function decodificar(url?: string) {
  if (!url) throw new Error('Pasa la URL: npm run token -- decodificar "moodlemobile://token=..."');
  const b64 = url.replace(/^.*token=/, "").trim();
  const partes = Buffer.from(b64, "base64").toString("utf8").split(":::");
  if (partes.length < 2) throw new Error("No se pudo decodificar. ¿Copiaste la URL completa?");
  console.log(`\nMOODLE_TOKEN=${partes[1]}\n`);
}

async function probar() {
  const token = process.env.MOODLE_TOKEN;
  if (!token) throw new Error("Define MOODLE_TOKEN antes de probar.");
  const body = new URLSearchParams({
    wstoken: token,
    wsfunction: "core_webservice_get_site_info",
    moodlewsrestformat: "json",
  });
  const res = await fetch(`${BASE}/webservice/rest/server.php`, { method: "POST", body });
  const i: any = await res.json();
  if (i.exception) throw new Error(i.message);
  console.log(`✔ Token válido: ${i.fullname} (${i.username}) — ${i.sitename}, Moodle ${i.release}\n`);
  const disponibles = new Set((i.functions ?? []).map((f: any) => f.name));
  for (const fn of FUNCIONES_PERMITIDAS) {
    console.log(`${disponibles.has(fn) ? "✔" : "✘"} ${fn}`);
  }
}

const acciones: Record<string, () => unknown> = { login, sso, decodificar: () => decodificar(arg), probar };
const accion = acciones[modo ?? ""];
if (!accion) {
  console.log("Uso: npm run token -- <login | sso | decodificar \"url\" | probar>");
  process.exit(1);
}
Promise.resolve(accion()).catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
