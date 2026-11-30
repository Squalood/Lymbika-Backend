/**
 * Lector mínimo de .xlsx, solo lectura de valores, sin dependencias: un .xlsx
 * es un zip con XML. Se usa para las listas de precios en Drive. No evalúa
 * fórmulas (toma el último valor calculado que guardó Excel), no lee estilos y
 * los números salen tal cual (una fecha de Excel sale como número de serie).
 *
 * Límites a propósito: archivos de hasta 5 MB, entradas descomprimidas de
 * hasta 20 MB y 5000 filas por hoja. Sin zip64 (no hace falta en estos
 * tamaños).
 */

import zlib from "node:zlib";

export const MAX_BYTES_XLSX = 5 * 1024 * 1024;
const MAX_DESCOMPRIMIDO = 20 * 1024 * 1024;
const MAX_FILAS = 5000;

export type Hoja = { nombre: string; filas: string[][] };

function entradasZip(buf: Buffer): Map<string, Buffer> {
  if (buf.length > MAX_BYTES_XLSX) throw new Error("archivo demasiado grande");
  // Fin del directorio central: firma 0x06054b50, buscando desde el final.
  let fin = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new Error("no es un .xlsx válido");
  const total = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  const salida = new Map<string, Buffer>();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("directorio del zip dañado");
    const metodo = buf.readUInt16LE(p + 10);
    const comprimido = buf.readUInt32LE(p + 20);
    const descomprimido = buf.readUInt32LE(p + 24);
    const largoNombre = buf.readUInt16LE(p + 28);
    const largoExtra = buf.readUInt16LE(p + 30);
    const largoComentario = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString("utf8", p + 46, p + 46 + largoNombre);
    p += 46 + largoNombre + largoExtra + largoComentario;
    if (!nombre.endsWith(".xml") && !nombre.endsWith(".rels")) continue;
    if (descomprimido > MAX_DESCOMPRIMIDO) throw new Error("contenido demasiado grande");
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const datos = buf.subarray(inicio, inicio + comprimido);
    if (metodo === 0) salida.set(nombre, Buffer.from(datos));
    else if (metodo === 8) salida.set(nombre, zlib.inflateRawSync(datos, { maxOutputLength: MAX_DESCOMPRIMIDO }));
    else throw new Error(`compresión no soportada (${metodo})`);
  }
  return salida;
}

function decodificar(s: string) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

const atributo = (etiqueta: string, nombre: string) => {
  const m = new RegExp(`\\s${nombre}="([^"]*)"`).exec(etiqueta);
  return m ? decodificar(m[1]) : null;
};

/** Texto de un nodo con <t> (cadenas compartidas o inline), uniendo los fragmentos con formato. */
const textoDe = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodificar(m[1])).join("");

function columna(ref: string) {
  const letras = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

export function leerXlsx(buf: Buffer): Hoja[] {
  const zip = entradasZip(buf);
  const xml = (ruta: string) => zip.get(ruta)?.toString("utf8") ?? "";
  const compartidas = [...xml("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1]));
  const rels = new Map<string, string>();
  for (const m of xml("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = atributo(m[0], "Id");
    const destino = atributo(m[0], "Target");
    if (id && destino) rels.set(id, destino.replace(/^\/?(xl\/)?/, "xl/"));
  }
  const hojas: Hoja[] = [];
  for (const m of xml("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const nombre = atributo(m[0], "name") ?? `Hoja ${hojas.length + 1}`;
    const ruta = rels.get(atributo(m[0], "r:id") ?? "");
    const contenido = ruta ? xml(ruta) : "";
    const filas: string[][] = [];
    for (const fila of contenido.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (filas.length >= MAX_FILAS) break;
      const valores: string[] = [];
      for (const c of fila[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = ` ${c[1]}`;
        const ref = atributo(attrs, "r") ?? "";
        const tipo = atributo(attrs, "t");
        const cuerpo = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1];
        let valor = "";
        if (tipo === "s" && v !== undefined) valor = compartidas[Number(v)] ?? "";
        else if (tipo === "inlineStr") valor = textoDe(cuerpo);
        else if (tipo === "b" && v !== undefined) valor = v === "1" ? "VERDADERO" : "FALSO";
        else if (v !== undefined) valor = decodificar(v);
        const i = ref ? columna(ref) : valores.length;
        while (valores.length < i) valores.push("");
        valores[i] = valor;
      }
      filas.push(valores);
    }
    hojas.push({ nombre, filas });
  }
  return hojas;
}
