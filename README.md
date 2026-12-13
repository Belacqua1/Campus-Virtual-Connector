# Conector Campus Virtual UCN para Claude

Servidor MCP **de solo lectura** que conecta Claude con tu Campus Virtual UCN (Moodle) usando la API oficial de web services, la misma que usa la app móvil de Moodle.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `mi_perfil` | Tu nombre, usuario y la versión de Moodle |
| `listar_cursos` | Cursos inscritos con ID, progreso y último acceso |
| `proximas_entregas` | Línea de tiempo: tareas y quizzes que vencen pronto, en todos los cursos |
| `tareas_curso` | Tareas de un curso con enunciado, fechas y estado de tu entrega |
| `notas_curso` | Notas por ítem con retroalimentación del docente |
| `resumen_notas` | Nota total actual de cada curso |
| `contenido_curso` | Secciones, actividades y archivos de material |
| `avisos_curso` | Últimos avisos del foro de novedades (o de todos los foros) |

El cliente solo acepta una lista fija de funciones de lectura (`FUNCIONES_PERMITIDAS` en `src/moodle.ts`). No puede entregar tareas, escribir en foros ni cambiar nada.

## 1. Obtén tu token

```bash
npm install
npm run token -- sso          # ← estudiantes UCN: el campus usa Google (@ucn.cl), este es tu caso
npm run token -- login        # solo si tu cuenta tiene usuario y contraseña propios del campus
npm run token -- decodificar "moodlemobile://token=..."   # paso final del modo sso
```

Luego verifica que funcione y qué funciones habilitó la UCN:

```bash
MOODLE_TOKEN=tu_token npm run token -- probar
```

Si alguna sale con ✘, la herramienta que la usa devolverá un error legible y el resto seguirá funcionando.

## 2. Pruébalo en local

```bash
cp .env.example .env    # completa MOODLE_TOKEN y CONNECTOR_SECRET (openssl rand -hex 32)
npm run build
node --env-file=.env dist/server.js
```

## 3. Despliégalo (Render, plan gratis)

1. Sube este proyecto a un repositorio **privado** de GitHub (el `.gitignore` ya excluye `.env`).
2. En Render: **New → Web Service** → elige el repo.
   - Build command: `npm install && npm run build`
   - Start command: `npm start`
3. En **Environment**, agrega `MOODLE_TOKEN`, `CONNECTOR_SECRET` y `MOODLE_URL=https://campusvirtual.ucn.cl`.
4. Cuando quede desplegado, tu URL del conector es:
   `https://<tu-servicio>.onrender.com/mcp/<CONNECTOR_SECRET>`

> El plan gratis de Render se duerme tras unos minutos sin uso; la primera llamada puede tardar ~30 s. Fly.io o Railway funcionan igual.

## 4. Agrégalo a Claude

En claude.ai: **Configuración → Conectores → Agregar conector personalizado**. Pega la URL del paso anterior y deja vacíos los campos de OAuth.

## Seguridad

- **El token equivale a tu sesión del campus.** Guárdalo solo como variable de entorno en el servidor, nunca en el repo.
- **La URL del conector lleva un secreto.** No la compartas: cualquiera que la tenga puede leer tus notas. Si se filtra, cambia `CONNECTOR_SECRET`.
- **Para revocar el token,** entra al campus → Preferencias → Claves de seguridad → Restablecer. Si cambias tu contraseña, también se invalida.
- Revisa las normas de uso de la plataforma de la UCN sobre acceso automatizado.

## Ideas para seguir

- Herramienta `leer_archivo` que descargue PDFs del material (vía `webservice/pluginfile.php?token=...`) y devuelva el texto.
- Reemplazar el secreto en la URL por OAuth para tener una autenticación más robusta.
- Caché corta de `listar_cursos` para hacer menos llamadas.
