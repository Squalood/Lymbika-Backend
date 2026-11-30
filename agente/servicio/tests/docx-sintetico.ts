/**
 * Documento de rutinas individuales sintético (.docx armado a mano) para las
 * pruebas: misma forma que el real, sin nombres ni horarios reales.
 */

import zlib from "node:zlib";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const parrafo = (texto: string, estilo?: string) =>
  `<w:p>${estilo ? `<w:pPr><w:pStyle w:val="${estilo}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:p>`;
export const tabla = (filas: string[][]) =>
  `<w:tbl><w:tblPr/>${filas.map((f) => `<w:tr>${f.map((c) => `<w:tc><w:tcPr/>${parrafo(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
export const documentoXml = (cuerpo: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${cuerpo}<w:sectPr/></w:body></w:document>`;

/** Zip mínimo (un archivo por entrada; deflate o sin compresión). El lector no verifica CRC. */
export function zip(archivos: Record<string, string>, deflate = true): Buffer {
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let offset = 0;
  for (const [nombre, contenido] of Object.entries(archivos)) {
    const crudo = Buffer.from(contenido, "utf8");
    const datos = deflate ? zlib.deflateRawSync(crudo) : crudo;
    const n = Buffer.from(nombre, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(crudo.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(datos.length, 20);
    central.writeUInt32LE(crudo.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locales.push(local, n, datos);
    centrales.push(central, n);
    offset += 30 + n.length + datos.length;
  }
  const dir = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(Object.keys(archivos).length, 8);
  fin.writeUInt16LE(Object.keys(archivos).length, 10);
  fin.writeUInt32LE(dir.length, 12);
  fin.writeUInt32LE(offset, 16);
  return Buffer.concat([...locales, dir, fin]);
}

/** Documento de rutinas sintético con la misma forma que el real (sin nombres reales). */
export function documentoSintetico(personas: Array<{ nombre: string; puesto: string; horario: string; bloques: string[][]; registrar: string }>) {
  return documentoXml(
    [
      parrafo("Rutinas de prueba", "Heading1"),
      parrafo("LOS-900 / Vigente desde el lunes"),
      parrafo("Cada caso tiene responsable, siguiente acción y fecha."),
      parrafo("Cobertura y relevos", "Heading2"),
      tabla([["Horario", "Qué hacer exactamente"], ["00:00–23:59", "Cobertura sintética del canal"]]),
      parrafo("Tres momentos", "Heading2"),
      parrafo("09:15 prioridades; 13:30 bloqueos; 17:00 resultados."),
      parrafo("Regla de registro y seguridad", "Heading2"),
      parrafo("No repetir capturas."),
      parrafo("Horarios por confirmar", "Heading2"),
      parrafo("Persona de prueba: bloque a acordar."),
      ...personas.flatMap((p) => [
        parrafo(p.nombre, "Heading1"),
        parrafo(`${p.puesto}  /  Lugar de prueba  /  ${p.horario}`),
        parrafo(`Tu misión: misión de ${p.nombre}.`),
        parrafo("Rutina diaria", "Heading2"),
        tabla([["Horario", "Qué hacer exactamente"], ...p.bloques]),
        parrafo("Qué registrar al terminar", "Heading2"),
        parrafo(p.registrar),
        parrafo("Qué puedes resolver y cuándo pedir apoyo", "Heading2"),
        parrafo("Resuelve lo operativo; escala lo clínico."),
        parrafo("Cada semana", "Heading2"),
        parrafo("Revisión semanal sintética."),
      ]),
    ].join(""),
  );
}
