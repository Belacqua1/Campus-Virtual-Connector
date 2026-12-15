# Conector Campus Virtual UCN para Claude

Conecta Claude con **tu** Campus Virtual UCN (Moodle) para preguntarle cosas como *"¿qué tengo que entregar esta semana?"*, *"¿cómo voy en Cálculo?"* o *"¿hay avisos nuevos en Programación?"*.

Es **de solo lectura**: puede leer tus cursos, tareas, notas, material (incluido el texto de los PDF) y avisos, pero **no puede** entregar tareas, escribir en foros ni cambiar nada. Usa la API oficial de Moodle, la misma que usa la app móvil del campus.

Cada estudiante usa **su propia copia**, con **su propio token**. Nadie más ve tus datos ni tu token.

## Qué puede hacer

| Herramienta | Qué hace |
|---|---|
| `mi_perfil` | Tu nombre, usuario y la versión de Moodle |
| `listar_cursos` | Cursos inscritos con ID, progreso y último acceso |
| `proximas_entregas` | Tareas y quizzes que vencen pronto, en todos los cursos |
| `tareas_curso` | Tareas de un curso con enunciado, fechas y estado de tu entrega |
| `notas_curso` | Notas por ítem con retroalimentación del docente |
| `resumen_notas` | Nota total actual de cada curso |
| `contenido_curso` | Secciones, actividades y archivos de material |
| `leer_archivo` | Descarga un PDF o archivo de texto del material y devuelve su texto |
| `avisos_curso` | Últimos avisos del foro de novedades (o de todos los foros) |

## Qué necesitas

- Tu cuenta Google institucional **@alumnos.ucn.cl**.
- **Google Chrome** (u otro navegador con herramientas de desarrollador).
- Una cuenta gratis en **GitHub** y otra en **Render** (puedes entrar a Render con GitHub).
- Una cuenta de **Claude** que permita agregar conectores personalizados.

Son unos 15 minutos. No necesitas instalar nada en tu computador.

---

## Paso 1: Obtén tu token del campus

El token es una llave que le permite al conector leer tu campus **como si fueras tú**. Trátalo como una contraseña.

El token **no depende de tu sesión de Google**: dura hasta la fecha "Válido hasta" que ves en **Preferencias → Claves de seguridad** (en Moodle, 12 semanas por defecto, aunque el campus puede cambiarlo), o hasta que lo restablezcas.

1. En Chrome, entra a https://campusvirtual.ucn.cl con tu cuenta **@alumnos.ucn.cl**.
2. Presiona **F12** y abre la pestaña **Console** (Consola).
3. **En esa misma pestaña**, pega esta dirección en la barra de direcciones y presiona Enter:

   ```
   https://campusvirtual.ucn.cl/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=12345&urlscheme=moodlemobile
   ```

4. En la consola aparecerá un error rojo parecido a este:

   ```
   Failed to launch 'moodlemobile://token=ZDQ1Yj...ODk3Zg==' because the scheme does not have a registered handler.
   ```

   Copia **solo** lo que va después de `token=` y antes de la comilla `'`.
   - Si no ves el error, ve a la pestaña **Network** (Red), haz clic en `launch.php` y busca el encabezado **Location**.
   - Si Chrome te ofrece abrir la app de Moodle, cancela.

5. ⚠️ **Este paso es obligatorio.** Lo que copiaste todavía **no** es el token: está codificado. En la misma consola, escribe lo siguiente, pegando tu texto entre las comillas, y presiona Enter:

   ```js
   atob("PEGA_AQUI_LO_QUE_COPIASTE").split(":::")[1]
   ```

   El resultado, sin comillas, es tu token.

**¿Cómo sé si está bien?** Un token correcto tiene **exactamente 32 caracteres**, y son solo números y letras de la `a` a la `f` (por ejemplo `3f9a...c41d`). Si tiene más de 100 caracteres, mayúsculas, `=` o `/`, te saltaste el paso 5. En ese caso el campus responde **"Ficha (token) no válida"**.

<details>
<summary>Alternativa si tienes Node.js instalado</summary>

```bash
npm install
npm run token -- sso                                        # muestra los pasos
npm run token -- decodificar "moodlemobile://token=..."     # decodifica por ti
```

Si tu cuenta tiene usuario y contraseña propios del campus (no Google), también puedes usar `npm run token -- login`.
</details>

## Paso 2: Despliega tu copia del conector

### Opción recomendada: Render (gratis)

1. **Ten tu propia copia del repositorio en GitHub.**
   - Si el repositorio es público, usa el botón de más abajo y salta al punto 3.
   - Si no, haz un *fork* o pide acceso al repositorio.
2. En [Render](https://dashboard.render.com), ve a **New → Blueprint**, elige tu copia del repositorio y confirma. Render lee el archivo `render.yaml` y lo configura todo solo.
3. Render te pedirá **`MOODLE_TOKEN`**: pega el token del Paso 1 (los 32 caracteres). El `CONNECTOR_SECRET` lo genera Render automáticamente.
4. Espera a que el despliegue termine (unos minutos). Luego abre `https://<tu-servicio>.onrender.com/`: debe decir **`ok`**.
5. **Arma la URL de tu conector.** En Render, entra a tu servicio → **Environment** y copia el valor de `CONNECTOR_SECRET`. La URL es:

   ```
   https://<tu-servicio>.onrender.com/mcp/<CONNECTOR_SECRET>
   ```

Cuando el repositorio sea público, este botón hará los pasos 1 y 2 en un clic:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Belacqua1/Campus-Virtual-Connector)

> **Importante sobre el plan gratis de Render:** el servicio se "duerme" tras 15 minutos sin uso, y despertarlo toma **alrededor de un minuto**. Si la primera pregunta del día falla o tarda, espera un momento y vuelve a intentarlo. Render da 750 horas gratis al mes por cuenta, y el tiempo dormido no cuenta. ([detalles](https://render.com/docs/free))

### Otras opciones

El conector es un servicio Node.js común, así que funciona en cualquier host. Las condiciones de los planes cambian seguido: **revisa la página de precios antes de elegir**. Esta tabla se revisó en diciembre de 2026.

| Host | Ventajas | Desventajas |
|---|---|---|
| **[Render](https://render.com/docs/free)** (recomendado) | Gratis; se configura solo con `render.yaml` | Se duerme sin uso (~1 minuto en despertar) |
| **[Railway](https://railway.com/pricing)** | Despliegue desde GitHub muy simple | Crédito gratis limitado; para uso continuo, plan Hobby de pago (US$5/mes) |
| **[Fly.io](https://fly.io/docs/about/pricing/)** | Arranca rápido | Requiere usar la terminal; cobro por uso con tarjeta |
| **[Google Cloud Run](https://cloud.google.com/run/pricing)** | Cuota gratis amplia (2 millones de solicitudes al mes) | Requiere una cuenta de facturación con tarjeta y configurar GCP |

**Configuración para cualquier host:**

| Qué | Valor |
|---|---|
| Versión de Node | 20 o superior |
| Comando de build | `npm ci && npm run build` |
| Comando de inicio | `npm start` |
| Health check | `GET /` (responde `ok`) |
| Variables de entorno | `MOODLE_TOKEN` (tu token), `CONNECTOR_SECRET` (al menos 32 caracteres aleatorios), `MOODLE_URL=https://campusvirtual.ucn.cl` (opcional) |
| Puerto | El que indique la variable `PORT` (los hosts la definen solos) |
| URL del conector | `https://<tu-dominio>/mcp/<CONNECTOR_SECRET>` |

Para generar un `CONNECTOR_SECRET` por tu cuenta, usa cualquiera de estos comandos:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
openssl rand -hex 32
```

## Paso 3: Agrégalo a Claude

En claude.ai: **Configuración → Conectores → Agregar conector personalizado**. Pega la URL del Paso 2 y deja vacíos los campos de OAuth.

Luego prueba con algo como: *"¿Qué cursos tengo en el campus?"* o *"¿Qué entregas tengo en los próximos 7 días?"*.

---

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| **"El token del campus ya no es válido"** | El token venció o se restableció. En el campus, entra a tu perfil → **Preferencias → Claves de seguridad** y mira la columna **Válido hasta**. Saca uno nuevo (Paso 1) y actualiza `MOODLE_TOKEN` en Render. Cerrar o volver a abrir sesión con Google **no** lo invalida. |
| **"Ficha (token) no válida"** | Lo más común: pegaste el texto codificado y no el token. Repite el **paso 5** del Paso 1: el token debe tener 32 caracteres. También ocurre si restableciste el token o cambiaste tu contraseña; en ese caso, saca uno nuevo. |
| La primera pregunta falla o tarda mucho, sobre todo tras horas sin uso | El plan gratis de Render estaba dormido. Espera ~1 minuto y vuelve a intentar. Si el error no habla del token, el token sigue bien. |
| `leer_archivo` dice que el PDF no tiene texto | El PDF es escaneado (son imágenes). El conector todavía no hace OCR. |
| Claude no puede conectarse | Revisa que la URL termine en `/mcp/<CONNECTOR_SECRET>`, con el secreto completo. Si abres `https://<tu-servicio>.onrender.com/` y no dice `ok`, el servicio no está corriendo: mira los logs en Render. |
| Una herramienta dice que una función no está disponible | El campus no habilitó esa función. Las demás herramientas siguen funcionando. Puedes comprobarlo con `npm run token -- probar` (ver más abajo). |

## Seguridad

- **El token equivale a tu sesión del campus.** Guárdalo solo como variable de entorno en tu servicio. Nunca lo subas al repositorio, nunca lo pegues en un chat y nunca lo compartas.
- **La URL del conector lleva un secreto.** Cualquiera que la tenga puede leer tus notas. No la compartas. Si se filtra, cambia `CONNECTOR_SECRET` en Render: la URL antigua deja de funcionar.
- **Para revocar el token:** en el campus, entra a tu perfil → **Preferencias → Claves de seguridad → Restablecer**. Cambiar tu contraseña también lo invalida.
- **Solo lectura por diseño:** el código rechaza cualquier función de Moodle que no esté en una lista fija de funciones de lectura (`FUNCIONES_PERMITIDAS` en `src/moodle.ts`).

## Sobre las normas de la UCN

En diciembre de 2026 **no encontramos una norma pública de la UCN** que regule específicamente el acceso automatizado al Campus Virtual. Lo que sí sabemos:

- La UCN publica su propia app móvil "Campus Virtual UCN", que usa los mismos *web services* móviles que este conector.
- La conducta de los estudiantes se rige por el **Reglamento de Permanencia** (Decreto 4/2023).
- El Campus Virtual lo administra **UCN Virtual** (Vicerrectoría Académica).

Esto **no** significa que el uso esté autorizado expresamente. Úsalo solo con tu propia cuenta, no compartas tu token, y si tienes dudas, consulta a UCN Virtual.

---

## Para desarrolladores

### Probarlo en tu computador

```bash
npm install
cp .env.example .env                                     # completa MOODLE_TOKEN y CONNECTOR_SECRET
node --env-file=.env --import tsx scripts/token.ts probar   # verifica el token y las funciones habilitadas
npm run build
node --env-file=.env dist/server.js                      # http://localhost:3000/mcp/<CONNECTOR_SECRET>
```

### Comandos

| Comando | Qué hace |
|---|---|
| `npm test` | Tests con Vitest (sin red ni token; usan un Moodle simulado) |
| `npm run typecheck` | Chequeo de tipos de `src/` y `tests/` |
| `npm run build` | Compila a `dist/` |
| `npm run dev` | Servidor con recarga automática |
| `npm run token -- <login \| sso \| decodificar "url" \| probar>` | Utilidades del token |

### Estructura

```
src/config.ts    → lectura y validación de variables de entorno
src/app.ts       → app Express: rutas y chequeo del secreto
src/server.ts    → punto de entrada
src/moodle.ts    → cliente Moodle de solo lectura y formateadores
src/archivos.ts  → extracción de texto de PDF y archivos de texto (leer_archivo)
src/tools.ts     → las 9 herramientas MCP
scripts/token.ts → CLI del token
tests/           → tests y fixtures sintéticos (sin datos reales)
render.yaml      → Blueprint de Render
```

El diseño, los criterios de aceptación y los límites del proyecto están en [SPEC.md](SPEC.md). Los cambios posteriores están en [SPEC-leer-archivo.md](SPEC-leer-archivo.md).
