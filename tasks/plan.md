# Plan de implementación: Conector Campus Virtual UCN — V1

Spec de origen: [SPEC.md](../SPEC.md) (aprobado el 2026-12-13)
Tareas: [tasks/todo.md](todo.md)

## Resumen

El código de las 8 herramientas ya funciona. El trabajo de V1 consiste en:
1. Volverlo **testeable**: separar la configuración y la app HTTP de `server.ts`.
2. **Fijar el contrato con tests** (AC1–AC7).
3. Corregir las **tildes** en `textoPlano` (AC6).
4. Dejarlo **desplegable por cualquier estudiante**: `render.yaml`, token obtenido solo con el navegador y un README nuevo.

No se agregan herramientas ni se cambia el comportamiento visible, salvo las tildes.

## Decisiones de arquitectura

- **Moodle falso a nivel de `fetch`.** Los tests de herramientas reemplazan `fetch` con un stub que responde según el `wsfunction` del cuerpo de la petición. Así se ejercita el `MoodleClient` real, incluidos `aplanar`, la lista permitida y el manejo de errores, en vez de un cliente simulado que podría divergir.
- **Herramientas probadas vía MCP real.** Se usa `McpServer` y el `Client` del SDK sobre `InMemoryTransport`, con lo que el test pasa por la validación zod, `seguro()` y la serialización, igual que en producción.
- **HTTP sin supertest.** `app.test.ts` levanta `crearApp()` en el puerto 0 y le habla con el `fetch` nativo. Eso evita una dependencia nueva, que habría que preguntar antes de agregar. En esos tests **no** se reemplaza `fetch`: se inyecta un `MoodleClient` que no se llama, porque `tools/list` no toca Moodle.
- **`tsconfig.json` de build sin cambios** (solo `src/` → `dist/`). Un `tsconfig.test.json` aparte (que extiende el anterior, incluye `tests/` y usa `noEmit`) alimenta `npm run typecheck`. Los tests nunca terminan en `dist/`.
- **Zona horaria fija antes de importar.** `moodle.ts` crea el formateador de fechas al cargarse y lee `TZ_DISPLAY` en ese momento. Por eso se fija en `vitest.config.ts` (`test.env`) y no dentro de cada test.
- **Fechas comparadas sin depender de ICU.** Node 24 produce `"sábado, 13 de diciembre de 2025, 8:59 p. m."` con espacios especiales que varían según la versión de ICU. Los tests normalizan los espacios o comparan contra el mismo `Intl.DateTimeFormat`.
- **`cargarConfig(env)` es pura:** recibe un objeto y no lee `process.env` al importarse. `server.ts` es la única pieza con efectos (lee el entorno y llama a `listen`).

## Grafo de dependencias

```
T1 repo + harness de tests
 ├── T2 config.ts ──┐
 │                  └── T3 app.ts + server.ts mínimo
 ├── T4 tests de moodle.ts ── T5 tildes en textoPlano
 └── T4 (helper fetchFalso) ── T6 tests de herramientas (1) ── T7 tests de herramientas (2)
T3 + T7 ── T8 render.yaml ── T9 README ── T10 textos del CLI de token
```

T2–T3 y T4–T7 son independientes entre sí después de T1. Este plan los ejecuta en serie (una sola sesión), pero podrían ir en paralelo.

## Lista de tareas

### Fase 1: Base
- [x] T1: Repositorio git y harness de tests (S)
- [x] T2: `src/config.ts` con validación de entorno (S)
- [x] T3: `src/app.ts` con `crearApp()` y `server.ts` mínimo (M)

### Checkpoint 1: Base
- [ ] `npm run typecheck`, `npm test` y `npm run build` pasan
- [ ] Con `.env` real, `node --env-file=.env dist/server.js` responde `ok` en `/` y 404 con un secreto incorrecto (manual, si hay token)
- [ ] Revisión con el autor

### Fase 2: Contrato
- [x] T4: Tests de `moodle.ts` y el helper `fetchFalso` (M)
- [x] T5: Decodificación de tildes y entidades en `textoPlano` (XS, con TDD)
- [x] T6: Tests de herramientas, parte 1: perfil, cursos, entregas, resumen de notas (M)
- [x] T7: Tests de herramientas, parte 2: tareas, notas, contenido, avisos y errores (M)

### Checkpoint 2: Contrato
- [x] AC1–AC7 tienen al menos un test cada uno
- [x] `tools/list` devuelve exactamente los 8 nombres actuales
- [x] `git diff` de `src/tools.ts` sin cambios en nombres ni campos
- [ ] Revisión con el autor

### Fase 3: Distribución
- [x] T8: Blueprint `render.yaml` (XS)
- [x] T9: README nuevo en español (M)
- [x] T10: Textos del CLI de token coherentes con el README (XS)

### Checkpoint 3: Completo
- [x] Criterios de éxito 1, 2, 3 y 5 del spec cumplidos
- [ ] Prueba manual del autor: push al repo privado (con su OK) → Render New → Blueprint → token → conector en claude.ai → `listar_cursos` devuelve sus cursos
- [ ] Criterio 4 (estudiante nuevo) pendiente hasta que el repo sea público

## Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Los fixtures sintéticos no calzan con las respuestas reales de la UCN | Medio | Checkpoint 3 con token real. `npm run token -- probar` confirma qué funciones están habilitadas. Si algo no calza, se corrige el fixture y no el código, salvo que haya un bug real. |
| La ruta del `InMemoryTransport` u otras APIs del SDK difieren en la versión instalada | Bajo | Verificar en `node_modules/@modelcontextprotocol/sdk` en T1, antes de escribir los tests de herramientas. |
| TypeScript 7 o Vitest con alguna incompatibilidad | Bajo | Vitest transpila por su cuenta; `tsc` solo hace el typecheck. Se detecta en T1. |
| El esquema de `render.yaml` (`generateValue`, `sync: false`, `healthCheckPath`) cambió | Medio | Verificar contra la documentación oficial de Render al hacer T8 y validarlo creando el Blueprint en el Checkpoint 3. |
| Las condiciones de los planes gratis de los hosts cambian | Medio | T9 verifica cada host al escribir el README y no promete cifras sin confirmar. |
| Un test revela un bug real en una herramienta | Medio | Corrección mínima en la misma tarea, siempre que no cambie nombres ni campos. Si la corrección cambia el contrato, se pregunta antes. |
| Con el repo privado, el botón de Render no sirve para terceros | Bajo | Documentado. El autor usa New → Blueprint. |

## Preguntas abiertas

- Ninguna bloqueante. Se piden confirmaciones puntuales en su momento: antes de cada push al remoto y antes de agregar `vitest` (ya aprobado en el spec).
