// Lectura y validación de variables de entorno. Función pura: no lee process.env por sí sola.

export interface Config {
  moodleUrl: string;
  moodleToken: string;
  secreto: string;
  puerto: number;
}

export function cargarConfig(env: Record<string, string | undefined>): Config {
  const moodleToken = env.MOODLE_TOKEN;
  const secreto = env.CONNECTOR_SECRET;
  if (!moodleToken) throw new Error("Falta la variable MOODLE_TOKEN");
  if (!secreto || secreto.length < 32) {
    // Nunca incluir el valor recibido en el mensaje.
    throw new Error("CONNECTOR_SECRET debe tener al menos 32 caracteres (usa: openssl rand -hex 32)");
  }
  const puerto = Number(env.PORT ?? 3000);
  if (!Number.isInteger(puerto) || puerto < 0 || puerto > 65535) {
    throw new Error("PORT debe ser un número de puerto válido");
  }
  return {
    moodleUrl: env.MOODLE_URL || "https://campusvirtual.ucn.cl",
    moodleToken,
    secreto,
    puerto,
  };
}
