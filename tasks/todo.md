# Tareas: Conector Campus Virtual UCN — V1

Spec: [SPEC.md](../SPEC.md) · Plan: [plan.md](plan.md)

Definición de terminado para cada tarea: `npm run typecheck && npm test` pasan, `npm run build` sigue funcionando y no se rompe ningún límite del spec (solo lectura, sin secretos, sin cambios de contrato).

---

## Fase 1: Base

### T1: Repositorio git y harness de tests
**Descripción:** inicializar git, conectar el remoto `Belacqua1/Campus-Virtual-Connector` (sin push), instalar dependencias, agregar vitest y dejar `npm test` y `npm run typecheck` funcionando con un test mínimo.

**Criterios de aceptación:**
- [x] `git init` hecho, `origin` apuntando al repo, `.env` y `node_modules/` ignorados. No hay ningún push.
- [x] `vitest` en devDependencies. Scripts `test` (`vitest run`), `test:watch` y `typecheck` (`tsc --noEmit -p tsconfig.test.json`).
- [x] `vitest.config.ts` fija `TZ_DISPLAY=America/Santiago` en `test.env`. Hay un test de humo que pasa.
- [x] Confirmada la ruta de importación del `InMemoryTransport` y del `Client` en el SDK instalado.

**Verificación:**
- [x] `npm test` y `npm run typecheck` pasan
- [x] `npm run build` genera solo `dist/*.js` desde `src/`, sin tests

**Dependencias:** ninguna
**Archivos:** `package.json`, `package-lock.json`, `tsconfig.test.json`, `vitest.config.ts`, `tests/humo.test.ts`
**Tamaño:** S

### T2: `src/config.ts` con validación de entorno
**Descripción:** mover la lectura y validación de variables a una función pura `cargarConfig(env)` que devuelve `{ moodleUrl, moodleToken, secreto, puerto }` o lanza un error claro.

**Criterios de aceptación:**
- [x] Faltar `MOODLE_TOKEN` o tener un `CONNECTOR_SECRET` de menos de 32 caracteres lanza un error con el mismo texto que hoy, sin incluir los valores.
- [x] Valores por defecto: `MOODLE_URL=https://campusvirtual.ucn.cl`, `PORT=3000`.
- [x] Importar el módulo no tiene efectos.

**Verificación:**
- [x] `tests/config.test.ts`: cada caso de error, los valores por defecto y que el mensaje no contenga el token ni el secreto

**Dependencias:** T1
**Archivos:** `src/config.ts`, `src/server.ts`, `tests/config.test.ts`
**Tamaño:** S

### T3: `src/app.ts` con `crearApp()` y `server.ts` mínimo
**Descripción:** extraer la app Express a `crearApp({ moodle, secreto })`. `server.ts` queda como `cargarConfig(process.env)` → `new MoodleClient` → `crearApp` → `listen`.

**Criterios de aceptación:**
- [x] AC7: un secreto incorrecto o ausente da 404 sin cuerpo; un GET o DELETE sobre `/mcp/:secret` da 405 con `Allow: POST`; `GET /` da `ok`.
- [x] Un POST `tools/list` con el secreto correcto devuelve exactamente los 8 nombres actuales.
- [x] La comparación del secreto sigue usando `timingSafeEqual`.

**Verificación:**
- [x] `tests/app.test.ts` (puerto 0 y `fetch` nativo, sin stub)
- [x] `npm run build` pasa

**Dependencias:** T2
**Archivos:** `src/app.ts`, `src/server.ts`, `tests/app.test.ts`
**Tamaño:** M

## Checkpoint 1: Base
- [x] typecheck, tests y build pasan
- [x] Manual con token falso (no hay `.env` real): `/` responde `ok`, un secreto incorrecto da 404 sin cuerpo, GET da 405 y los errores de arranque no muestran valores
- [ ] Revisión con el autor

---

## Fase 2: Contrato

### T4: Tests de `moodle.ts` y helper `fetchFalso`
**Descripción:** crear un helper que reemplaza `fetch` y responde según el `wsfunction` con fixtures en JSON o con excepciones de Moodle, más los tests unitarios del cliente.

**Criterios de aceptación:**
- [x] `aplanar` exportado y probado: arreglos (`a[0]`), objetos anidados (`a[b]`), booleanos (`1`/`0`), y omisión de `null`/`undefined`.
- [x] AC1: una función fuera de la lista lanza un error **sin** llamar a `fetch`.
- [x] Una excepción de Moodle da `MoodleError` con `code`; HTTP 500 da `MoodleError`; `getUserId` hace una sola llamada aunque se invoque dos veces.
- [x] AC5: `fecha(null)` y `fecha(0)` dan `null`, y un timestamp conocido da la fecha esperada (con espacios normalizados).

**Verificación:**
- [x] `tests/moodle.test.ts` pasa

**Dependencias:** T1
**Archivos:** `src/moodle.ts` (solo el `export`), `tests/helpers/fetchFalso.ts`, `tests/moodle.test.ts`
**Tamaño:** M

### T5: Decodificación de tildes en `textoPlano` (TDD)
**Descripción:** escribir primero los tests que fallan con las entidades del AC6 y luego implementar la decodificación, sin dependencias nuevas.

**Criterios de aceptación:**
- [x] `&aacute;&eacute;&iacute;&oacute;&uacute;&ntilde;&uuml;` (y sus mayúsculas), `&iquest;` y `&iexcl;` se decodifican.
- [x] Las entidades numéricas decimales (`&#243;`) y hexadecimales (`&#xF3;`) se decodifican.
- [x] Los casos que ya funcionaban (tags, `<br>`, `&nbsp;`, truncado con `…`) siguen pasando.

**Verificación:**
- [x] Los tests nuevos fallan antes del cambio y pasan después

**Dependencias:** T4
**Archivos:** `src/moodle.ts`, `tests/moodle.test.ts`
**Tamaño:** XS

### T6: Tests de herramientas, parte 1
**Descripción:** armar el harness (`McpServer` más `Client` sobre `InMemoryTransport` y `fetchFalso`) y probar `mi_perfil`, `listar_cursos`, `proximas_entregas` y `resumen_notas`.

**Criterios de aceptación:**
- [x] Cada herramienta devuelve exactamente los campos de la tabla del spec.
- [x] AC4: `listar_cursos` oculta los cursos invisibles y los terminados, y los muestra con `incluir_ocultos: true`.
- [x] `resumen_notas` cruza el nombre del curso y usa el ID cuando no hay nombre.

**Verificación:**
- [x] `tests/tools.test.ts` pasa

**Dependencias:** T4
**Archivos:** `tests/tools.test.ts`, `tests/fixtures/*.json` (site_info, users_courses, action_events, course_grades)
**Tamaño:** M

### T7: Tests de herramientas, parte 2
**Descripción:** probar `tareas_curso`, `notas_curso`, `contenido_curso`, `avisos_curso` y el camino de error común.

**Criterios de aceptación:**
- [x] AC3: si el estado de entrega falla en una tarea, esa tarea aparece igual con `estado_entrega` y `estado_calificacion` en `null`.
- [x] AC4: `contenido_curso` oculta lo invisible; `avisos_curso` con `solo_avisos` lee solo los foros `news`, ordena del más reciente al más antiguo y respeta `limite`.
- [x] AC2: una excepción de Moodle da `isError: true`, el texto empieza con `Error del campus virtual:` y no contiene el token.

**Verificación:**
- [x] `tests/tools.test.ts` pasa

**Dependencias:** T6
**Archivos:** `tests/tools.test.ts`, `tests/fixtures/*.json` (assignments, submission_status, grade_items, course_contents, forums, discussions)
**Tamaño:** M

## Checkpoint 2: Contrato
- [x] AC1–AC7 con al menos un test cada uno
- [x] Nombres y campos de `src/tools.ts` sin cambios
- [ ] Revisión con el autor

---

## Fase 3: Distribución

### T8: Blueprint `render.yaml`
**Descripción:** crear el Blueprint de AC9, verificado contra la documentación oficial vigente de Render.

**Criterios de aceptación:**
- [x] Web service Node, plan gratis, build `npm ci && npm run build`, start `npm start`, `healthCheckPath: /`.
- [x] `MOODLE_URL` fijo; `CONNECTOR_SECRET` con `generateValue: true` (y longitud ≥ 32 verificada en la documentación); `MOODLE_TOKEN` con `sync: false`.

**Verificación:**
- [ ] Manual en el Checkpoint 3: Render → New → Blueprint con el repo privado crea el servicio y pide el token

**Dependencias:** T3
**Archivos:** `render.yaml`
**Tamaño:** XS

### T9: README nuevo en español
**Descripción:** reescribir el README para estudiantes UCN que no son desarrolladores, con todo lo que pide el criterio de éxito 5.

**Criterios de aceptación:**
- [x] AC8: guía para obtener el token solo con Chrome (cuenta @alumnos.ucn.cl → `launch.php` → consola → `atob(...).split(":::")[1]`), y la alternativa con Node.
- [x] La tabla de opciones de despliegue (Render oficial con botón y la ruta New → Blueprint para el repo privado; Railway, Fly y Cloud Run con la guía genérica), con las condiciones de los planes verificadas en la fecha de escritura.
- [x] Una sección de seguridad y normas: el token equivale a la sesión; la URL lleva el secreto; cómo revocar el token; no se encontró una norma pública de la UCN; consultar a UCN Virtual; nunca compartir el token.

**Verificación:**
- [ ] Revisión manual del autor siguiendo el README tal como está escrito

**Dependencias:** T8
**Archivos:** `README.md`, `.env.example`
**Tamaño:** M

### T10: Textos del CLI de token
**Descripción:** alinear los mensajes de `scripts/token.ts` con el README: @alumnos.ucn.cl, sin la mención a Microsoft y con referencia al método del navegador.

**Criterios de aceptación:**
- [x] `npm run token` sin argumentos muestra el uso; `sso` muestra los pasos coherentes con el README.
- [x] Los comandos y su comportamiento no cambian.

**Verificación:**
- [x] Manual: `npm run token -- sso` y `npm run token -- decodificar "<url de ejemplo>"`

**Dependencias:** T9
**Archivos:** `scripts/token.ts`
**Tamaño:** XS

## Checkpoint 3: Completo
- [x] Criterios de éxito 1, 2, 3 y 5 cumplidos (1 verificado en clon limpio sin .env)
- [ ] El autor da el OK para el push → despliega con Blueprint → agrega el conector en claude.ai → `listar_cursos` devuelve sus cursos
- [ ] Criterio 4 (estudiante nuevo) registrado como pendiente hasta que el repo sea público

---

## Delta: `leer_archivo` y token vencido

Spec: [SPEC-leer-archivo.md](../SPEC-leer-archivo.md)

### T-A1: `MoodleClient.descargar` acotado y mensaje de token vencido
- [x] Solo `<MOODLE_URL>/webservice/pluginfile.php/`, rechazado antes de `fetch` (AC11).
- [x] Token como parámetro `token`, límite de 25 MB, timeout 60 s, JSON de error → `MoodleError`.
- [x] `invalidtoken` da el mensaje de AC14 en llamadas y descargas, sin el token.
- [ ] `npm run typecheck && npm test` pasan (pendiente: instalar dependencias).

**Archivos:** `src/moodle.ts`, `tests/moodle.test.ts`, `tests/helpers/fetchFalso.ts`

### T-A2: herramienta `leer_archivo`
- [x] Ubica el archivo entre módulos visibles; pide `elemento` si el nombre se repite (AC10).
- [x] PDF con `unpdf`, página por página; texto UTF-8; otros tipos con error claro (AC12).
- [x] Paginación con `desde` y `max_caracteres` (AC13).
- [x] Fixture `tests/fixtures/apunte.pdf` sintético de dos páginas.
- [ ] `npm run typecheck && npm test` pasan (pendiente: instalar dependencias).

**Archivos:** `src/archivos.ts`, `src/tools.ts`, `tests/tools.test.ts`, `tests/app.test.ts`, `package.json`

### T-A3: README
- [x] Fila de `leer_archivo`, duración del token y problemas frecuentes.

### Verificación manual
- [ ] Desplegar y pedirle a Claude que lea un PDF real de un curso.
