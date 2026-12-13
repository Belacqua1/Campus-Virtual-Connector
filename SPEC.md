# Spec: Conector Campus Virtual UCN (MCP) — V1

Status: aprobado (2026-12-13)

Repositorio: https://github.com/Belacqua1/Campus-Virtual-Connector (privado por ahora, para pruebas personales)

## Objetivo

Un servidor MCP **de solo lectura** que conecta un LLM (claude.ai u otro cliente MCP remoto) con el Campus Virtual UCN (Moodle, `https://campusvirtual.ucn.cl`). Usa la API oficial de web services, la misma que usa la app móvil de Moodle.

**Usuarios.** Cualquier estudiante UCN, no solo el autor. No se asume que sea desarrollador: con el README y un navegador debe poder pasar de cero a un conector funcionando en claude.ai.

**Modelo de uso: una instancia propia por estudiante.** Cada estudiante despliega su copia en la nube con **su propio** `MOODLE_TOKEN` y `CONNECTOR_SECRET`. Cada instancia atiende a una sola persona y nadie custodia el token de otro.

**Qué significa V1.** Las 8 herramientas ya existen (`src/tools.ts`) y son la línea base. V1 **no agrega herramientas**. Lo que falta para que "cualquier estudiante UCN" pueda usarlo es:
1. Obtener el token **solo con el navegador**, sin instalar Node.
2. Desplegar **con un clic** en Render (blueprint `render.yaml`), con instrucciones genéricas para otros hosts.
3. Tests automáticos que protejan el contrato y la seguridad.
4. Corregir las tildes que hoy salen como entidades HTML (por ejemplo `&aacute;`) en los textos.

## Línea base: el proyecto actual

- `src/server.ts`: Express más el MCP SDK con Streamable HTTP sin estado. Atiende en `POST /mcp/<CONNECTOR_SECRET>` y valida el secreto en tiempo constante.
- `src/moodle.ts`: `MoodleClient` llama a `/webservice/rest/server.php` y rechaza cualquier función que no esté en `FUNCIONES_PERMITIDAS`. También contiene los formateadores `fecha()` (`es-CL`, `America/Santiago`) y `textoPlano()`.
- `src/tools.ts`: las 8 herramientas.
- `scripts/token.ts`: CLI con los comandos `login`, `sso`, `decodificar` y `probar`.

Hoy no hay tests, ni linter, ni repositorio git.

## Comportamiento V1

### Herramientas (contrato público, sin cambios)

Los nombres de herramienta y de campo no cambian: los prompts de los usuarios dependen de ellos.

| Herramienta | Entrada | Salida (por ítem) | Funciones Moodle |
|---|---|---|---|
| `mi_perfil` | — | `nombre, usuario, userid, sitio, moodle` | `core_webservice_get_site_info` |
| `listar_cursos` | `incluir_ocultos=false` | `id, nombre, sigla, progreso, ultimo_acceso, termina` | `core_enrol_get_users_courses` |
| `proximas_entregas` | `dias=30 (1–120)`, `limite=25 (1–50)` | `actividad, tipo, curso, curso_id, vence, accion, atrasada, url` | `core_calendar_get_action_events_by_timesort` |
| `tareas_curso` | `curso_id` | `id, nombre, abre, vence, cierre, estado_entrega, estado_calificacion, enunciado, adjuntos` | `mod_assign_get_assignments`, `mod_assign_get_submission_status` |
| `notas_curso` | `curso_id` | `item, nota, rango, porcentaje, ponderacion, retroalimentacion, calificado` | `gradereport_user_get_grade_items` |
| `resumen_notas` | — | `curso, curso_id, nota` | `gradereport_overview_get_course_grades`, `core_enrol_get_users_courses` |
| `contenido_curso` | `curso_id` | `seccion, resumen?, elementos[{nombre, tipo, url, archivos[{nombre, tamano_kb}]}]` | `core_course_get_contents` |
| `avisos_curso` | `curso_id`, `limite=10 (1–30)`, `solo_avisos=true` | `foro, asunto, autor, fecha, mensaje` (más reciente primero) | `mod_forum_get_forums_by_courses`, `mod_forum_get_forum_discussions` |

### Configuración (variables de entorno)

| Variable | Obligatoria | Regla |
|---|---|---|
| `MOODLE_TOKEN` | sí | Token `moodle_mobile_app` del estudiante. |
| `CONNECTOR_SECRET` | sí | Mínimo 32 caracteres. |
| `MOODLE_URL` | no | Por defecto `https://campusvirtual.ucn.cl`. |
| `TZ_DISPLAY` | no | Por defecto `America/Santiago`. |
| `PORT` | no | Por defecto `3000` (los hosts la inyectan). |

### Criterios de aceptación

- **AC1 Solo lectura por construcción.** `MoodleClient.call` rechaza cualquier función que no esté en `FUNCIONES_PERMITIDAS` antes de hacer la petición de red. Todas las herramientas llevan `readOnlyHint: true`.
- **AC2 Errores legibles.** Una excepción de Moodle, un error HTTP o un timeout (20 s) se convierten en un resultado con `isError: true` cuyo texto empieza con `Error del campus virtual:`. Nunca rompen la petición y nunca incluyen el token.
- **AC3 Falla parcial en `tareas_curso`.** Si falla `mod_assign_get_submission_status` en una tarea, esa tarea se devuelve igual, con `estado_entrega` y `estado_calificacion` en `null`.
- **AC4 Filtros.** `listar_cursos` oculta los cursos con `visible === 0` o con `enddate` ya pasado, salvo que `incluir_ocultos` sea true. `contenido_curso` oculta las secciones y módulos invisibles. Con `solo_avisos`, `avisos_curso` lee solo los foros de `type === "news"`.
- **AC5 Fechas.** Formato `es-CL` (`dateStyle: full`, `timeStyle: short`) en la zona `TZ_DISPLAY`. Un timestamp ausente o en `0` da `null`. Sin cambios respecto de hoy.
- **AC6 Texto.** El HTML se reduce a texto plano y se trunca con `…` en estos límites: enunciado 1500, retroalimentación 800, resumen 500, mensaje 1500. **Nuevo:** se decodifican las entidades numéricas (`&#243;`, `&#xF3;`) y las de letras del español (`&aacute; &eacute; &iacute; &oacute; &uacute; &ntilde; &uuml;` y sus mayúsculas, `&iquest; &iexcl;`), además de las que ya se manejan.
- **AC7 Autenticación del conector.** Sin cambios respecto de hoy:
  - `POST /mcp/<secret>` atiende MCP.
  - Con un secreto incorrecto o ausente responde **404** sin cuerpo.
  - Cualquier otro método sobre `/mcp/:secret` responde **405** con `Allow: POST`.
  - `GET /` responde `ok` (sirve de health check).
  - Si falta `MOODLE_TOKEN` o si `CONNECTOR_SECRET` tiene menos de 32 caracteres, el servidor no arranca, y el mensaje de error **nunca** muestra sus valores.
- **AC8 Token sin instalar nada.** El README explica cómo obtener el token usando solo Chrome:
  1. Iniciar sesión con la cuenta institucional de Google (@alumnos.ucn.cl).
  2. Abrir `admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=<n>&urlscheme=moodlemobile`.
  3. Copiar la URL `moodlemobile://token=...` desde la consola.
  4. Decodificarla en la misma consola con un fragmento de una línea (`atob(...).split(":::")[1]`).

  `npm run token -- sso | decodificar | probar` sigue existiendo como alternativa para quien tenga Node instalado.
- **AC9 Despliegue con un clic en Render.** El repo incluye un `render.yaml` (Blueprint) y el README un botón "Deploy to Render". El Blueprint crea un web service Node en el plan gratis con:
  - build `npm ci && npm run build` y start `npm start`;
  - health check en `/`;
  - `MOODLE_URL` fijo;
  - `CONNECTOR_SECRET` generado automáticamente (`generateValue: true`);
  - `MOODLE_TOKEN` pedido al usuario (`sync: false`).

  El README explica cómo armar la URL del conector (`https://<servicio>.onrender.com/mcp/<CONNECTOR_SECRET>`) leyendo el secreto en el panel de Render.

## Opciones de despliegue

Todas son variantes de "instancia propia". El código es el mismo en todas: un servicio Node con `npm run build` y `npm start`, las variables de la tabla anterior y un health check en `GET /`.

| Host | Para quién | Pros | Contras | Soporte en V1 |
|---|---|---|---|---|
| **Render** (recomendado) | Estudiantes sin experiencia | Plan gratis; Blueprint con botón de un clic; genera el secreto solo | El plan gratis se duerme sin uso y la primera llamada tarda ~30–60 s | **Oficial**: `render.yaml`, botón y guía paso a paso |
| **Railway** | Quien acepta pagar poco a cambio de no esperar | Deploy desde GitHub, no se duerme | Sin plan gratis permanente (crédito de prueba y luego pago) | Guía genérica |
| **Fly.io** | Quien se maneja con una terminal | Arranque rápido, buena latencia | Requiere CLI y tarjeta; cobro por uso | Guía genérica |
| **Google Cloud Run** | Quien ya tiene cuenta en GCP | Cuota gratis generosa por peticiones; escala a cero | Requiere tarjeta y configuración de GCP | Guía genérica |

La **guía genérica** es una sola sección del README que vale para cualquier host Node. Indica los comandos de build y start, las variables, el health check y cómo armar la URL del conector, sin pasos específicos por proveedor.

Las condiciones de los planes gratis cambian seguido. Antes de escribir el README hay que verificar las condiciones vigentes de cada host y no prometer cifras que no estén confirmadas.

**Descartados por seguridad** (no diferidos):
- Un servidor compartido con el token en la URL.
- Un servidor compartido con registro de tokens.

En los dos casos, el operador custodiaría la sesión del campus de otros estudiantes.

## Stack técnico

- Node.js ≥ 20, ESM
- TypeScript `^7` (strict, `NodeNext`)
- `@modelcontextprotocol/sdk` `^1.32`, `express` `^5`, `zod` `^4`, `tsx`
- **Nuevo:** `vitest` (solo como dependencia de desarrollo)

## Comandos

```bash
npm install
npm run build                        # tsc → dist/
npm start                            # node dist/server.js (requiere las variables de entorno)
npm run dev                          # tsx watch src/server.ts
node --env-file=.env dist/server.js  # correr en local con .env

npm run token -- sso                 # alternativa con Node para obtener el token
npm run token -- decodificar "moodlemobile://token=..."
MOODLE_TOKEN=... npm run token -- probar   # valida el token y lista las funciones habilitadas

npm test                             # vitest run: offline, sin variables de entorno
npm run test:watch
npm run typecheck                    # tsc --noEmit sobre src/ y tests/
```

## Estructura del proyecto

```
src/config.ts      → NUEVO: lee y valida las variables de entorno → Config (sin efectos al importar)
src/app.ts         → NUEVO: crearApp({ moodle, secreto }) arma la app Express (rutas y chequeo del secreto)
src/server.ts      → Entrada mínima: cargarConfig() → crearApp() → listen
src/moodle.ts      → MoodleClient, FUNCIONES_PERMITIDAS, fecha(), textoPlano()
src/tools.ts       → registrarHerramientas(): las 8 herramientas
scripts/token.ts   → CLI de token
tests/*.test.ts    → tests de Vitest (config, moodle, tools, app)
tests/fixtures/    → respuestas sintéticas de Moodle en JSON, un archivo por función/escenario
render.yaml        → NUEVO: Blueprint de Render
SPEC.md            → este documento; los cambios posteriores van en SPEC-<cambio>.md
```

## Estilo de código

Se sigue el código existente:
- Identificadores, herramientas, campos, descripciones y errores en **español**. Los nombres de campos propios de Moodle quedan como vienen.
- Toda herramienta pasa por `seguro()` y devuelve JSON plano con claves propias en `snake_case`. Nunca se pasan objetos crudos de Moodle.
- Lo ausente se representa con `null`, nunca con `""` (la excepción son las claves opcionales, como `resumen`).
- Indentación de 2 espacios, comillas dobles, punto y coma, comas finales, ~120 columnas.
- Comentarios solo donde Moodle no es obvio.

```ts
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
    return (r.usergrades?.[0]?.gradeitems ?? []).map((g: any) => ({
      item: g.itemname ?? (g.itemtype === "course" ? "TOTAL DEL CURSO" : g.itemtype),
      nota: g.gradeformatted || null,
      retroalimentacion: textoPlano(g.feedback, 800) || null,
    }));
  }),
);
```

## Estrategia de testing

- **Framework:** Vitest, con los tests en `tests/<módulo>.test.ts`.
- **Sin red ni secretos.** `fetch` se reemplaza con `vi.stubGlobal` y devuelve fixtures según el `wsfunction` del cuerpo de la petición. Los tests pasan sin `.env` y sin conexión. El reloj (`vi.setSystemTime`) y `TZ_DISPLAY` quedan fijos.
- **Fixtures sintéticos.** Siguen la forma documentada de las respuestas de Moodle, con nombres, IDs y notas inventados. Nunca contienen datos reales ni tokens.
- **Niveles:**
  - *Config* (`config.test.ts`): variables faltantes o inválidas, valores por defecto, y que ningún error muestre el token ni el secreto.
  - *Unitarios* (`moodle.test.ts`):
    - `aplanar` (arreglos, objetos anidados y booleanos).
    - Rechazo por la lista permitida sin llamar a `fetch`.
    - Excepción de Moodle → `MoodleError` con `errorcode`.
    - Error HTTP.
    - Caché de `getUserId`.
    - `fecha` (AC5) y `textoPlano` (AC6, incluidas las tildes).
  - *Herramientas* (`tools.test.ts`): las 8 herramientas se invocan con un `McpServer` real y el `Client` del SDK sobre `InMemoryTransport`. Hay al menos una aserción de caso feliz por herramienta sobre los campos exactos de la tabla, más AC2–AC4.
  - *HTTP* (`app.test.ts`): AC7 contra `crearApp()`, más un `tools/list` por POST que devuelve exactamente los 8 nombres.
- **Cobertura:** V1 no fija un umbral numérico. La exigencia es que cada herramienta y cada AC automatizable tengan al menos un test.
- **Verificación manual:** AC8 (token solo con el navegador), AC9 (despliegue con un clic) y `scripts/token.ts`.

## Límites

- **Siempre:**
  - Toda llamada a Moodle pasa por `MoodleClient.call` y la lista permitida.
  - Toda herramienta lleva `readOnlyHint: true`.
  - Los secretos se leen solo de variables de entorno.
  - Antes de dar una tarea por terminada se corre `npm run typecheck && npm test`.
  - El README se actualiza cuando cambian la configuración, los comandos o las herramientas.
- **Preguntar antes:**
  - Agregar funciones a `FUNCIONES_PERMITIDAS`.
  - Agregar dependencias de runtime, o de desarrollo que no sean vitest.
  - Renombrar herramientas o campos, o cambiar valores por defecto y límites.
  - Cambiar el esquema de autenticación del conector.
  - Agregar ESLint, Prettier o Docker.
- **Nunca:**
  - Agregar funciones de Moodle que escriban o tengan efectos: `*_save_*`, `*_submit_*`, `*_add_*`, `*_update_*`, `*_delete_*`, `*_post_*` ni `*_view_*` (estas registran vistas y marcan actividades como completadas).
  - Hacer commit de `.env`, tokens, URLs de conector o datos reales de estudiantes (tampoco en los fixtures).
  - Registrar en logs tokens, secretos o cuerpos de petición.
  - Llamar al campus real desde los tests.
  - Debilitar o saltarse el chequeo del secreto.
  - Montar un servidor compartido que reciba o guarde tokens de otros estudiantes.

## Criterios de éxito

V1 está terminada cuando:

1. `npm run typecheck` y `npm test` pasan en un clon limpio, sin `.env` y sin red.
2. Cada herramienta tiene un test que verifica sus campos de salida, y cada uno de AC1–AC7 tiene al menos un test.
3. `tools/list` devuelve exactamente las 8 herramientas actuales, con los mismos nombres y campos que hoy.
4. **Prueba de un estudiante nuevo** (manual): con una cuenta UCN, solo un navegador y el README, alguien que no es el autor llega a ver sus cursos en claude.ai mediante `listar_cursos`. El camino es: obtener el token en la consola → Deploy to Render → pegar el token → armar la URL → agregar el conector.
5. El README está en español y cubre:
   - Qué hace el conector y qué **no** hace (solo lectura).
   - Cómo obtener el token (solo con navegador, y la alternativa con Node).
   - Las opciones de despliegue (la tabla anterior).
   - Cómo agregar el conector en claude.ai.
   - Seguridad: el token equivale a la sesión, la URL lleva el secreto y cómo revocar el token en Preferencias → Claves de seguridad.
   - El aviso de revisar las normas de la UCN sobre acceso automatizado.

## Fuera de alcance (diferido)

- **Uso local por stdio** (Claude Desktop, Claude Code, `npx`): no se eligió para V1; puede venir en un spec delta.
- **`leer_archivo`** (descargar material vía `webservice/pluginfile.php` y extraer el texto de los PDF): es la próxima funcionalidad candidata.
- **OAuth en lugar del secreto en la URL:** para instancias personales basta con el secreto.
- **Soporte para otros campus Moodle** o API en inglés: V1 es solo para la UCN.
- **Caché de `listar_cursos` y límite de concurrencia en `tareas_curso`:** se evalúan si aparecen problemas de latencia o de rate limit.
- **Dockerfile y publicación en npm.**
- *(Excluido de forma permanente:)* cualquier acción de escritura (entregar tareas, publicar en foros, marcar actividades como completadas) y los servidores compartidos que reciban tokens de terceros.

## Decisiones tomadas (antes eran preguntas abiertas)

1. **Repositorio:** `Belacqua1/Campus-Virtual-Connector`, privado mientras duren las pruebas personales.
   - Con el repo privado, el autor despliega desde el panel de Render (New → Blueprint → elegir el repo).
   - El botón "Deploy to Render" queda en el README, pero solo funciona para terceros cuando el repo sea público.
   - El criterio de éxito 4 (que lo pruebe un estudiante que no sea el autor) queda pendiente hasta entonces.
2. **Git:** se inicializa la carpeta local y se conecta a ese remoto. Los push se hacen solo cuando el autor lo pide.
3. **Fixtures:** son ejemplos inventados de respuestas de Moodle que usan los tests para no conectarse al campus real. Se escriben a mano, sin datos de ninguna cuenta real.
4. **Normas UCN** (investigado el 2026-12-13): no se encontró una norma pública de la UCN sobre acceso automatizado al Campus Virtual.
   - Contexto relevante: la UCN publica su propia app móvil "Campus Virtual UCN", que usa los mismos web services móviles que este conector.
   - La conducta de los estudiantes se rige por el Reglamento de Permanencia (Decreto 4/2023).
   - La plataforma la administra UCN Virtual (Vicerrectoría Académica).
   - El README debe decir esto sin afirmar que el uso está "autorizado".
   - El README debe recomendar consultar a UCN Virtual ante dudas y no compartir nunca el token.
