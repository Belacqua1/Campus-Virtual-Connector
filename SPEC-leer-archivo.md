# Spec delta: `leer_archivo` y mensaje de token vencido

Status: propuesto (2026-12-15), pendiente de revisión del autor

Base: [SPEC.md](SPEC.md) (V1). Este documento solo describe lo que cambia.

## Objetivo

Hoy `contenido_curso` devuelve el nombre y el tamaño de cada archivo, pero el LLM no puede leer lo que dice el PDF. Este cambio agrega una herramienta que descarga un archivo del material de un curso y devuelve su **texto**. Es la funcionalidad que SPEC.md dejó como "próxima candidata".

De paso, cuando el token deja de servir, el error dirá qué pasó y cómo arreglarlo, en vez del texto genérico de Moodle.

## Comportamiento

### Nueva herramienta: `leer_archivo`

| Entrada | Tipo | Regla |
|---|---|---|
| `curso_id` | entero positivo | Igual que en las otras herramientas. |
| `archivo` | texto | Nombre del archivo tal como aparece en `contenido_curso` (por ejemplo `programa.pdf`). |
| `elemento` | texto, opcional | Nombre del elemento que lo contiene (por ejemplo `Programa`). Solo hace falta si hay dos archivos con el mismo nombre. |
| `desde` | entero ≥ 0, por defecto 0 | Carácter desde el que se devuelve el texto. Sirve para seguir leyendo un archivo largo. |
| `max_caracteres` | entero 1000–50000, por defecto 20000 | Cuánto texto devolver como máximo en esta llamada. |

Salida (un objeto):

| Campo | Qué es |
|---|---|
| `archivo` | Nombre del archivo. |
| `elemento` | Nombre del elemento del curso que lo contiene. |
| `tipo` | `pdf` o `texto`. |
| `paginas` | Número de páginas del PDF; `null` si es un archivo de texto. |
| `caracteres_totales` | Largo total del texto extraído. |
| `desde`, `hasta` | Tramo del texto que viene en esta respuesta. |
| `quedan` | Caracteres que faltan después de `hasta` (0 si ya está todo). |
| `texto` | El texto. En un PDF, cada página empieza con una línea `[Página N]`. |
| `aviso` | `null`, o una explicación si el PDF no tiene texto seleccionable (probablemente escaneado). |

Funciones Moodle: `core_course_get_contents` (ya permitida) para ubicar el archivo. La descarga usa `webservice/pluginfile.php`, que no es una función de web service y no registra vistas ni marca actividades como completadas.

### Criterios de aceptación

- **AC10 Ubicación del archivo.** Se busca entre las secciones y módulos **visibles** (mismo filtro que `contenido_curso`), en los `contents` de tipo `file`. El nombre se compara exacto y, si no hay coincidencia, sin distinguir mayúsculas.
  - Sin coincidencias: error que sugiere usar `contenido_curso`.
  - Más de una coincidencia y sin `elemento`: error que lista los elementos donde aparece, para que el LLM reintente con `elemento`.
- **AC11 Descarga acotada (seguridad).** `MoodleClient.descargar(url)` solo acepta URLs cuyo origen sea el de `MOODLE_URL` y cuya ruta empiece con `/webservice/pluginfile.php/`. Cualquier otra se rechaza **antes** de hacer la petición. Así el token nunca viaja a otro sitio.
  - El token va como parámetro `token` de la URL, como hace la app móvil.
  - Límite de tamaño: 25 MB, revisado con el `filesize` de Moodle antes de descargar y con los bytes recibidos durante la descarga.
  - Timeout: 60 s.
  - Si Moodle responde con un JSON de error (por ejemplo token inválido), se convierte en `MoodleError` con su `errorcode`.
  - Ningún mensaje de error incluye la URL con el token.
- **AC12 Tipos soportados.**
  - **PDF** (mimetype `application/pdf`, extensión `.pdf` o bytes que empiezan con `%PDF`): se extrae el texto página por página con `unpdf` (pdf.js de Mozilla, sin dependencias nativas).
  - **Texto** (mimetype `text/*`, o extensión `.txt`, `.md`, `.csv`, `.json`): se decodifica como UTF-8.
  - Cualquier otro tipo (Word, PowerPoint, imágenes, zip): error claro que dice que por ahora solo se leen PDF y texto.
  - Un PDF sin texto: `texto` vacío y `aviso` explicando que probablemente es escaneado.
- **AC13 Paginación por caracteres.** `texto` es `completo.slice(desde, desde + max_caracteres)`, sin agregar `…`. `quedan` permite pedir el siguiente tramo con `desde = hasta`. Si `desde` pasa del final, `texto` es `""` y `quedan` es 0.
- **AC14 Token vencido o revocado.** Cuando Moodle responde con `errorcode` `invalidtoken`, o con `accessexception` cuyo detalle dice `token expired` (la primera llamada después de vencer), en una llamada o en una descarga, el mensaje es: `El token del campus ya no es válido (venció o se restableció). Saca uno nuevo (README, Paso 1) y actualiza MOODLE_TOKEN.` Nunca incluye el token. Sigue pasando por `Error del campus virtual:` (AC2).

AC1–AC9 siguen igual. AC1 se amplía: además de la lista de funciones, las descargas quedan limitadas por AC11. `leer_archivo` lleva `readOnlyHint: true`.

## Por qué se pierde el token (investigación)

Revisado en el código de Moodle 4.5 (`MOODLE_405_STABLE`), que es la versión del campus (4.5.17):

- El token que entrega `launch.php` para `moodle_mobile_app` es **permanente** y no queda atado a la sesión web ni a la de Google (`sid = null` en `core_external\util::generate_token_for_current_user`). Cerrar o volver a abrir sesión con Google **no** lo invalida, y pedirlo otra vez devuelve el mismo token mientras siga vigente.
- Vence en `validuntil = creación + $CFG->tokenduration`. El valor por defecto es 12 semanas, pero el administrador del campus lo puede cambiar.
- También se borra si el estudiante lo restablece en **Preferencias → Claves de seguridad**, si cambia su contraseña del campus (cuando el sitio tiene activada esa opción) o si se elimina la cuenta.

Cuando vence, la primera llamada responde `accessexception` ("Excepción al control de acceso") y Moodle borra el token; desde ahí, cada llamada responde `invalidtoken` ("Ficha (token) no válida"). Un error de "token vencido" o "no válido" solo puede venir de Moodle rechazando el token: el servicio dormido de Render no lo produce. Por eso el conector actual (en `main`) no distingue estos casos y el mensaje que llega a Claude es el texto crudo de Moodle.

Para saber cuál es el caso, la página **Preferencias → Claves de seguridad** muestra la columna "Válido hasta" del token. Con AC14, el conector dirá explícitamente cuando el problema es el token.

Si el conector falla después de horas sin uso y el token sigue vigente, la causa más probable es otra: el plan gratis de Render duerme el servicio tras 15 minutos sin uso y la primera petición tarda cerca de un minuto, lo que puede hacer fallar la primera llamada desde Claude. Eso no se arregla en el código; las opciones son reintentar o usar un plan que no se duerma.

## Dependencias

- **Nueva de runtime:** `unpdf` (MIT, sin dependencias propias). SPEC.md pide preguntar antes de agregar dependencias de runtime: esta queda a confirmación del autor en la revisión del PR.

## Testing

- `tests/moodle.test.ts`: `descargar` rechaza otro origen u otra ruta sin llamar a `fetch`; agrega el token; aplica el límite de tamaño; convierte un JSON de error en `MoodleError`; `invalidtoken` da el mensaje de AC14 sin el token.
- `tests/tools.test.ts`: `leer_archivo` con un PDF sintético de dos páginas (`tests/fixtures/apunte.pdf`, generado a mano, sin datos reales); archivo de texto; no encontrado; nombre repetido; tipo no soportado; paginación con `desde`.
- `tests/app.test.ts`: `tools/list` devuelve ahora las 9 herramientas.

## Fuera de alcance

- Word, PowerPoint e imágenes (OCR).
- Los adjuntos del enunciado de `tareas_curso`: se pueden agregar después con el mismo `descargar`.
- Caché de archivos descargados.
