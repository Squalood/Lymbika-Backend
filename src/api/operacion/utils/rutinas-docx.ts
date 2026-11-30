/**
 * Lee el documento de rutinas individuales (Word, .docx) que dirección sube en
 * /dashboard/configuracion › Funciones y horarios. Sin dependencias: un .docx
 * es un zip; se lee el directorio central y se descomprime word/document.xml
 * con zlib (nativo). El XML se recorre en orden (párrafos y tablas).
 *
 * Estructura esperada (la del documento de rutinas):
 * - Título 1 inicial ("Rutinas de trabajo"): renglón con "LOS-…" (documento),
 *   principio, y subtítulos de cobertura (tabla), momentos, regla de registro y
 *   horarios por confirmar.
 * - Un Título 1 por persona: renglón "Puesto / lugar / horario", "Tu misión: …",
 *   subtítulo "Rutina diaria" con tabla (horario | qué hacer), "Qué registrar
 *   al terminar", "Qué puedes resolver…" y "Cada semana".
 *
 * El contenido es dato, no instrucción: se guarda como texto y se recorta.
 */

import zlib from "node:zlib";
import type { EstructuraFunciones, PersonaFunciones } from "./funciones";

const MAX_DESCOMPRIMIDO = 20 * 1024 * 1024;

export class DocxInvalido extends Error {}

/** word/document.xml de un .docx (zip). */
export function leerDocx(buf: Buffer): string {
  // Fin del directorio central: firma 0x06054b50, en los últimos 64 KB.
  let fin = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new DocxInvalido("El archivo no es un .docx válido.");
  const entradas = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  for (let n = 0; n < entradas; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new DocxInvalido("El archivo no es un .docx válido.");
    const metodo = buf.readUInt16LE(p + 10);
    const comprimido = buf.readUInt32LE(p + 20);
    const tamano = buf.readUInt32LE(p + 24);
    const largoNombre = buf.readUInt16LE(p + 28);
    const largoExtra = buf.readUInt16LE(p + 30);
    const largoComentario = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString("utf8", p + 46, p + 46 + largoNombre);
    if (nombre === "word/document.xml") {
      if (tamano > MAX_DESCOMPRIMIDO) throw new DocxInvalido("El documento es demasiado grande.");
      if (buf.readUInt32LE(local) !== 0x04034b50) throw new DocxInvalido("El archivo no es un .docx válido.");
      const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const datos = buf.subarray(inicio, inicio + comprimido);
      if (metodo === 0) return datos.toString("utf8");
      if (metodo === 8) return zlib.inflateRawSync(datos, { maxOutputLength: MAX_DESCOMPRIMIDO }).toString("utf8");
      throw new DocxInvalido("Compresión no soportada en el .docx.");
    }
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  throw new DocxInvalido("El .docx no tiene word/document.xml.");
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodificar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTIDADES[e.toLowerCase()],
  );

function textoDeParrafo(xml: string) {
  let t = "";
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g)) {
    if (m[0] === "<w:tab/>") t += " ";
    else if (m[0] === "<w:br/>") t += "\n";
    else t += decodificar(m[1]);
  }
  return t.replace(/[  ]+/g, " ").trim();
}

/** Nivel de título (1, 2…) por el estilo del párrafo; 0 si es texto normal. Word en español usa "Ttulo1". */
function nivelDeTitulo(xml: string) {
  const estilo = /<w:pStyle w:val="([^"]+)"/.exec(xml)?.[1] ?? "";
  if (/^title$/i.test(estilo)) return 1;
  const m = /^(?:heading|t[ií]?tulo)\s?(\d)$/i.exec(estilo);
  return m ? Number(m[1]) : 0;
}

type Elemento = { tipo: "p"; texto: string; nivel: number } | { tipo: "tabla"; filas: string[][] };

/** Párrafos y tablas del cuerpo, en orden. */
export function elementos(xml: string): Elemento[] {
  const cuerpo = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const out: Elemento[] = [];
  for (const m of cuerpo.matchAll(/<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g)) {
    const pedazo = m[0];
    if (pedazo.startsWith("<w:tbl")) {
      const filas = [...pedazo.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((tr) =>
        [...tr[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map((tc) =>
          [...tc[0].matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((p) => textoDeParrafo(p[0])).filter(Boolean).join(" / "),
        ),
      );
      out.push({ tipo: "tabla", filas });
    } else {
      const texto = textoDeParrafo(pedazo);
      if (texto) out.push({ tipo: "p", texto, nivel: nivelDeTitulo(pedazo) });
    }
  }
  return out;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const filasABloques = (filas: string[][]) =>
  filas
    .filter((f) => f.length >= 2 && !/^horario$/.test(norm(f[0])))
    .map((f) => ({ hora: f[0].slice(0, 60), que: f.slice(1).join(" ").slice(0, 1000) }));

/** Estructura de funciones a partir del XML del documento. */
export function parsearRutinas(xml: string): EstructuraFunciones {
  const els = elementos(xml);
  const r: EstructuraFunciones = {
    documento: "",
    titulo: "",
    lineamientos: { principio: "", cobertura: [], momentos: "", reglaRegistro: "", porConfirmar: "" },
    personas: [],
  };
  let persona: PersonaFunciones | null = null;
  let general = false;
  let seccion = "";
  let esperaPuesto = false;

  const agregar = (actual: string, texto: string) => (actual ? `${actual}\n${texto}` : texto).slice(0, 2000);

  for (const el of els) {
    if (el.tipo === "p" && el.nivel === 1) {
      seccion = "";
      if (!general && !r.personas.length && !persona && !r.titulo) {
        general = true;
        r.titulo = el.texto.slice(0, 120);
        continue;
      }
      general = false;
      persona = { nombre: el.texto.slice(0, 80), puesto: "", horarioTexto: "", mision: "", nota: "", bloques: [], registrar: "", resolver: "", semanal: "", registros: [], persona: null };
      r.personas.push(persona);
      esperaPuesto = true;
      continue;
    }
    if (el.tipo === "p" && el.nivel >= 2) {
      seccion = norm(el.texto);
      esperaPuesto = false;
      continue;
    }
    if (general) {
      const L = r.lineamientos;
      if (el.tipo === "tabla") {
        if (/cobertura|relevo/.test(seccion) || !L.cobertura.length) L.cobertura.push(...filasABloques(el.filas));
        continue;
      }
      const m = /LOS-\d+/i.exec(el.texto);
      if (!r.documento && m) r.documento = m[0].toUpperCase();
      else if (!seccion) L.principio = agregar(L.principio, el.texto);
      else if (/momento/.test(seccion)) L.momentos = agregar(L.momentos, el.texto);
      else if (/regla|registro/.test(seccion)) L.reglaRegistro = agregar(L.reglaRegistro, el.texto);
      else if (/confirmar/.test(seccion)) L.porConfirmar = agregar(L.porConfirmar, el.texto);
      else L.principio = agregar(L.principio, el.texto);
      continue;
    }
    if (!persona) continue;
    if (el.tipo === "tabla") {
      if (!seccion || /rutina/.test(seccion)) persona.bloques.push(...filasABloques(el.filas));
      continue;
    }
    if (esperaPuesto) {
      esperaPuesto = false;
      const partes = el.texto.split(/\s*\/\s*/).map((x) => x.trim()).filter(Boolean);
      persona.puesto = (partes[0] ?? "").slice(0, 120);
      persona.horarioTexto = (partes.length > 1 ? partes[partes.length - 1] : "").slice(0, 120);
      continue;
    }
    if (/^tu misi[oó]n/i.test(el.texto)) {
      persona.mision = el.texto.replace(/^tu misi[oó]n[^:]*:\s*/i, "").slice(0, 2000);
      continue;
    }
    if (/registrar/.test(seccion)) persona.registrar = agregar(persona.registrar, el.texto);
    else if (/resolver|apoyo/.test(seccion)) persona.resolver = agregar(persona.resolver, el.texto);
    else if (/semana/.test(seccion)) persona.semanal = agregar(persona.semanal, el.texto);
    else if (!persona.mision) persona.mision = el.texto.slice(0, 2000);
  }
  return r;
}
