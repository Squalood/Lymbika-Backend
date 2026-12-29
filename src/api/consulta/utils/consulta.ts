/**
 * Consulta del doctor (dic-2026). Funciones puras: limpiar lo que manda la
 * pantalla, armar el pedido que ve la farmacia en el POS y los textos de
 * seguimiento y referencia. El controlador escribe.
 *
 * Límite clínico: el sistema guarda, ordena e imprime lo que escribe el
 * doctor. No diagnostica ni decide tratamientos; el dictado con IA solo
 * acomoda lo dictado en sus campos (dictado.ts).
 */

export const TIPOS_DOCUMENTO = ["certificado", "constancia", "incapacidad", "justificante", "referencia", "estudios", "nota"] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];
/**
 * Documentos de cirugía del caso (indicaciones médicas, nota posquirúrgica): los escribe y firma
 * solo `paquete-cirugia` (con quién firmó y cuándo). Guardar la consulta no los toca: así nadie
 * cambia ni inventa una firma desde la pantalla de la consulta.
 */
export const DOCS_CIRUGIA = ["indicaciones_medicas", "nota_posquirurgica"];

export const SIGNOS = ["ta", "fc", "fr", "temp", "spo2", "peso", "talla", "glucosa", "imc", "perimetro"] as const;

export type LineaReceta = {
  producto: string | null; // documentId del producto de la farmacia (null = texto libre)
  nombre: string;
  presentacion: string | null;
  dosis: string | null;
  via: string | null;
  frecuencia: string | null;
  duracion: string | null;
  cantidad: number;
  indicaciones: string | null;
  /** El médico dejó la línea pese a la alergia anotada: su motivo y la huella de lo que revisó (`utils/alergias-receta.ts`). */
  alergia?: { motivo: string; huella: string; en: string | null } | null;
};

export type Documento = { tipo: TipoDocumento; titulo: string; texto: string; creadoEn: string };
export type Seguimiento = { fecha: string; mensaje: string; creadoEn: string; tarea: string | null };

const MAX_LINEAS = 25;
const MAX_DOCUMENTOS = 40;
const ID = /^[a-z0-9]{20,32}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\r\n/g, "\n").trim().slice(0, max);
  return t || null;
};

export function limpiarSignos(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, string> = {};
  for (const k of SIGNOS) {
    const x = (v as Record<string, unknown>)[k];
    const t = typeof x === "number" && Number.isFinite(x) ? String(x) : texto(x, 20);
    if (t) out[k] = t;
  }
  return Object.keys(out).length ? out : null;
}

export function limpiarReceta(v: unknown): LineaReceta[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, MAX_LINEAS)
    .map((l: any): LineaReceta | null => {
      const nombre = texto(l?.nombre, 160);
      if (!nombre) return null;
      const cantidad = Math.round(Number(l?.cantidad));
      return {
        producto: typeof l?.producto === "string" && ID.test(l.producto) ? l.producto : null,
        nombre,
        presentacion: texto(l?.presentacion, 120),
        dosis: texto(l?.dosis, 120),
        via: texto(l?.via, 60),
        frecuencia: texto(l?.frecuencia, 120),
        duracion: texto(l?.duracion, 120),
        cantidad: Number.isFinite(cantidad) && cantidad >= 1 ? Math.min(cantidad, 99) : 1,
        indicaciones: texto(l?.indicaciones, 400),
        ...(texto(l?.alergia?.motivo, 300) && typeof l?.alergia?.huella === "string" && /^[a-f0-9]{16}$/.test(l.alergia.huella)
          ? { alergia: { motivo: texto(l.alergia.motivo, 300)!, huella: l.alergia.huella, en: typeof l.alergia.en === "string" && !Number.isNaN(Date.parse(l.alergia.en)) ? l.alergia.en : null } }
          : {}),
      };
    })
    .filter((l): l is LineaReceta => l !== null);
}

export function limpiarDocumentos(v: unknown, ahora: Date): Documento[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(-MAX_DOCUMENTOS)
    .map((d: any): Documento | null => {
      const tipo = (TIPOS_DOCUMENTO as readonly string[]).includes(d?.tipo) ? (d.tipo as TipoDocumento) : null;
      const cuerpo = texto(d?.texto, 6000);
      if (!tipo || !cuerpo) return null;
      const creado = typeof d?.creadoEn === "string" && !Number.isNaN(Date.parse(d.creadoEn)) ? d.creadoEn : ahora.toISOString();
      return { tipo, titulo: texto(d?.titulo, 120) ?? tipo, texto: cuerpo, creadoEn: creado };
    })
    .filter((d): d is Documento => d !== null);
}

export function limpiarMembrete(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, string> = {};
  for (const [k, max] of [["nombre", 120], ["especialidad", 120], ["cedula", 60], ["cedulaEspecialidad", 60], ["universidad", 160], ["telefono", 40], ["direccion", 240], ["correo", 120]] as const) {
    const t = texto((v as Record<string, unknown>)[k], max);
    if (t) out[k] = t;
  }
  return Object.keys(out).length ? out : null;
}

/** Campos de texto que la pantalla puede escribir, con su largo máximo. */
export const CAMPOS_TEXTO: Record<string, number> = {
  pacienteNombre: 160,
  pacienteEdad: 40,
  pacienteTelefono: 30,
  alergias: 2000,
  antecedentes: 4000,
  motivo: 4000,
  exploracion: 6000,
  diagnostico: 2000,
  plan: 4000,
  indicaciones: 4000,
};

/** Lo que llega del cuerpo, limpio y solo con lo que se mandó (para crear o editar). */
export function datosDeConsulta(body: Record<string, unknown>, ahora: Date): Record<string, unknown> {
  const d: Record<string, unknown> = {};
  for (const [k, max] of Object.entries(CAMPOS_TEXTO)) if (k in body) d[k] = texto(body[k], max);
  if ("pacienteTelefono" in body && typeof d.pacienteTelefono === "string") d.pacienteTelefono = (d.pacienteTelefono as string).replace(/[^\d+]/g, "").slice(0, 20) || null;
  if ("pacienteSexo" in body) d.pacienteSexo = ["F", "M", "otro"].includes(String(body.pacienteSexo)) ? body.pacienteSexo : null;
  if ("signos" in body) d.signos = limpiarSignos(body.signos);
  if ("receta" in body) d.receta = limpiarReceta(body.receta);
  if ("documentos" in body) d.documentos = limpiarDocumentos(body.documentos, ahora);
  if ("membrete" in body) d.membrete = limpiarMembrete(body.membrete);
  if ("estado" in body && ["borrador", "cerrada"].includes(String(body.estado))) d.estado = body.estado;
  return d;
}

/** CON-2026-000123 */
export const folioConsulta = (anio: number, n: number) => `CON-${anio}-${String(n).padStart(6, "0")}`;

/** Nombre corto para tareas y avisos internos: nombre de pila e inicial del apellido. */
export function nombreCorto(nombre: string | null | undefined): string {
  const partes = String(nombre ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "paciente";
  return partes.length > 1 ? `${partes[0]} ${partes[1][0].toUpperCase()}.` : partes[0];
}

/** Teléfono para wa.me: 10 dígitos de México → 52 + número. */
export function telefonoWa(tel: string | null | undefined): string | null {
  const d = String(tel ?? "").replace(/\D/g, "");
  if (d.length === 10) return `52${d}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

export function enlaceWhatsapp(tel: string | null | undefined, mensaje: string): string | null {
  const n = telefonoWa(tel);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(mensaje)}` : null;
}

export function validarSeguimiento(body: any, hoy: string): { fecha: string; mensaje: string } | string {
  const fecha = typeof body?.fecha === "string" && FECHA.test(body.fecha) ? body.fecha : null;
  if (!fecha) return "Indica la fecha del seguimiento (AAAA-MM-DD).";
  if (fecha < hoy) return "La fecha del seguimiento no puede ser pasada.";
  const mensaje = texto(body?.mensaje, 1000);
  if (!mensaje) return "Escribe el mensaje de seguimiento.";
  return { fecha, mensaje };
}

/** Lo que ve la farmacia en el POS: solo lo que se surte, sin la nota clínica. */
export function pedidoParaFarmacia(c: any) {
  return {
    documentId: c.documentId,
    folio: c.folio,
    paciente: nombreCorto(c.pacienteNombre),
    doctor: c.membrete?.nombre ?? c.doctor?.doctorName ?? null,
    pedidoEn: c.pedidoEn,
    consulta: c.cobroConsulta?.documentId ?? null,
    lineas: (Array.isArray(c.receta) ? c.receta : []).map((l: LineaReceta) => ({
      producto: l.producto,
      nombre: l.nombre,
      presentacion: l.presentacion,
      cantidad: l.cantidad,
      indicaciones: [l.dosis, l.frecuencia, l.duracion].filter(Boolean).join(", ") || null,
    })),
  };
}

export function textoReferencia(c: any, especialidad: string, motivo: string, ahora: string): string {
  const quien = c.membrete?.nombre ?? c.doctor?.doctorName ?? "el médico tratante";
  return [
    `A quien corresponda, especialista en ${especialidad}:`,
    "",
    `Envío a ${c.pacienteNombre ?? "el paciente"}${c.pacienteEdad ? `, de ${c.pacienteEdad}` : ""}, para su valoración.`,
    "",
    `Motivo de la referencia: ${motivo}`,
    c.diagnostico ? `Impresión diagnóstica: ${c.diagnostico}` : null,
    c.alergias ? `Alergias: ${c.alergias}` : null,
    "",
    `Agradezco su atención. ${quien}. ${ahora}.`,
  ]
    .filter((x) => x !== null)
    .join("\n");
}

/**
 * Los medicamentos que más receta un doctor (dic-2026, «hacer una receta
 * rápido»): de sus recetas más recientes primero, agrupados por nombre (sin
 * acentos ni mayúsculas), con la pauta de la última vez que lo recetó. Nada
 * nuevo: sale de lo que él mismo escribió.
 */
export function frecuentesDeRecetas(recetas: unknown[], max = 12): Array<LineaReceta & { veces: number }> {
  const porNombre = new Map<string, LineaReceta & { veces: number }>();
  for (const r of recetas) {
    for (const l of limpiarReceta(r)) {
      const clave = l.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      const ya = porNombre.get(clave);
      if (ya) ya.veces++;
      else porNombre.set(clave, { ...l, cantidad: l.cantidad || 1, veces: 1 });
    }
  }
  return [...porNombre.values()].sort((a, b) => b.veces - a.veces).slice(0, max);
}

const claveTexto = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Lo que este doctor receta para cada diagnóstico (dic-2026, Dr. Parra: «quiero que
 * sugiera»): de sus consultas recientes con diagnóstico y receta, agrupadas por
 * diagnóstico (sin acentos ni mayúsculas), con los medicamentos que más usó para ese
 * diagnóstico y la pauta de la última vez. Solo sale de lo que él mismo recetó.
 */
export function recetasPorDiagnostico(
  consultas: Array<{ diagnostico?: unknown; receta?: unknown }>,
  maxDiagnosticos = 40,
  maxLineas = 6,
): Array<{ diagnostico: string; clave: string; veces: number; lineas: Array<LineaReceta & { veces: number }> }> {
  const grupos = new Map<string, { diagnostico: string; recetas: unknown[] }>();
  for (const c of consultas) {
    const dx = typeof c.diagnostico === "string" ? c.diagnostico.trim() : "";
    const clave = claveTexto(dx);
    if (clave.length < 3 || !limpiarReceta(c.receta).length) continue;
    const g = grupos.get(clave);
    if (g) g.recetas.push(c.receta);
    else grupos.set(clave, { diagnostico: dx, recetas: [c.receta] });
  }
  return [...grupos.entries()]
    .map(([clave, g]) => ({ diagnostico: g.diagnostico, clave, veces: g.recetas.length, lineas: frecuentesDeRecetas(g.recetas, maxLineas) }))
    .sort((a, b) => b.veces - a.veces)
    .slice(0, maxDiagnosticos);
}
