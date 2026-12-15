// Extracción de texto de los archivos de material (PDF y texto plano).
import { extractText, getDocumentProxy } from "unpdf";

export interface TextoExtraido {
  tipo: "pdf" | "texto";
  paginas: number | null;
  texto: string;
  aviso: string | null;
}

const EXT_TEXTO = [".txt", ".md", ".csv", ".json"];

function esPdf(bytes: Uint8Array, nombre: string, mimetype: string | null): boolean {
  if (mimetype?.includes("application/pdf") || nombre.toLowerCase().endsWith(".pdf")) return true;
  // "%PDF" al inicio del archivo.
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

function esTexto(nombre: string, mimetype: string | null): boolean {
  if (mimetype?.startsWith("text/")) return true;
  const n = nombre.toLowerCase();
  return EXT_TEXTO.some((e) => n.endsWith(e));
}

export async function extraerTexto(bytes: Uint8Array, nombre: string, mimetype: string | null): Promise<TextoExtraido> {
  if (esPdf(bytes, nombre, mimetype)) {
    // pdf.js puede quedarse con el buffer: se le pasa una copia.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const paginas = (text as string[]).map((t) => t.trim());
    const hayTexto = paginas.some((t) => t.length > 0);
    return {
      tipo: "pdf",
      paginas: totalPages,
      texto: hayTexto ? paginas.map((t, i) => `[Página ${i + 1}]\n${t}`).join("\n\n") : "",
      aviso: hayTexto
        ? null
        : "El PDF no tiene texto seleccionable (probablemente es escaneado o son imágenes); no se puede leer sin OCR.",
    };
  }
  if (esTexto(nombre, mimetype)) {
    return { tipo: "texto", paginas: null, texto: new TextDecoder("utf-8").decode(bytes), aviso: null };
  }
  throw new Error(`Por ahora solo se puede leer el texto de archivos PDF y de texto (${nombre} es ${mimetype ?? "de otro tipo"})`);
}
