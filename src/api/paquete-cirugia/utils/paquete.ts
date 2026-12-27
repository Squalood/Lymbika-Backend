/**
 * Paquetes de cirugía (26-dic-2026, Dr. Parra): reglas puras, sin Strapi.
 *
 * - El paquete público ES el service-rate (landing y precio). `paquete-cirugia` es su ficha
 *   interna (requisitos, documentos, honorarios, costos). Nunca se copia lo que ya tiene el
 *   service-rate (nombre, precio, médico, hospital, qué incluye y qué no).
 * - Requisitos por procedimiento: una plantilla sirve a todos sus hospitales y médicos; la ficha
 *   de cada paquete solo guarda sus diferencias ({ agregar, quitar }).
 * - Nada de contenido inventado: lo que no dio el Dr. Parra queda vacío y marcado «pendiente».
 */

// ── Requisitos ─────────────────────────────────────────────────────────────────────────────

export type Regla = { siempre: true } | { edadMin: number };

export type Requisito = {
  clave: string;
  nombre: string;
  tipo: "estudio" | "valoracion" | "protocolo";
  regla: Regla;
  /** Solo protocolos: lista configurable; null = falta que dirección médica la apruebe. */
  contenido?: string[] | null;
  contenidoAprobadoPor?: string | null;
  contenidoAprobadoEn?: string | null;
};

export type Diferencias = { agregar?: Requisito[]; quitar?: string[] };

export type DocumentoPlantilla = { clave: string; nombre: string };

export type Plantilla = {
  /** Slug del medical-service al que pertenece. */
  servicio: string;
  nombre: string;
  hospitales: string[];
  requisitos: Requisito[];
  documentos: DocumentoPlantilla[];
};

/**
 * Plantillas dadas por el Dr. Parra. Hernia de disco lumbar (26-dic-2026): siempre resonancia
 * lumbar y radiografías dinámicas; desde 40 años, protocolo preoperatorio y VPO. El contenido
 * del protocolo lo aprueba dirección médica: aquí va vacío.
 */
export const PLANTILLAS: Plantilla[] = [
  {
    servicio: "cirugia-de-hernias-lumbares",
    nombre: "Hernia de disco lumbar",
    hospitales: ["Star Médica", "Hospital EMA", "UME"],
    requisitos: [
      { clave: "resonancia_lumbar", nombre: "Resonancia magnética de columna lumbar", tipo: "estudio", regla: { siempre: true } },
      { clave: "rx_dinamicas_lumbar", nombre: "Radiografías dinámicas de columna lumbar", tipo: "estudio", regla: { siempre: true } },
      { clave: "protocolo_preoperatorio", nombre: "Protocolo preoperatorio", tipo: "protocolo", regla: { edadMin: 40 }, contenido: null },
      { clave: "vpo", nombre: "Valoración preoperatoria (VPO)", tipo: "valoracion", regla: { edadMin: 40 } },
    ],
    documentos: [
      { clave: "nota_posquirurgica", nombre: "Nota posquirúrgica" },
      { clave: "indicaciones_medicas", nombre: "Indicaciones médicas" },
    ],
  },
];

export const plantillaDe = (slugServicio: string | null | undefined) => PLANTILLAS.find((p) => p.servicio === slugServicio) ?? null;

const CLAVE = /^[a-z0-9_]{2,60}$/;

/** Requisitos de un paquete: los de la plantilla, menos los quitados, más los agregados. */
export function requisitosDelPaquete(base: Requisito[], dif: Diferencias | null | undefined): Requisito[] {
  const quitar = new Set((dif?.quitar ?? []).filter((c) => typeof c === "string"));
  const lista = base.filter((r) => !quitar.has(r.clave));
  for (const r of dif?.agregar ?? []) if (r && CLAVE.test(r.clave) && !lista.some((x) => x.clave === r.clave)) lista.push(r);
  return lista;
}

/** Lo que el médico escribe en «lo que siempre pide»: solo nombre y regla; la clave la arma el servidor. */
export function limpiarAgregados(v: unknown): Requisito[] {
  if (!Array.isArray(v)) return [];
  const out: Requisito[] = [];
  for (const x of v.slice(0, 20)) {
    const nombre = typeof x?.nombre === "string" ? x.nombre.trim().slice(0, 120) : "";
    if (!nombre) continue;
    const edad = Number(x?.edadMin);
    const clave = `extra_${nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 50)}`;
    if (!CLAVE.test(clave) || out.some((r) => r.clave === clave)) continue;
    out.push({ clave, nombre, tipo: x?.tipo === "valoracion" ? "valoracion" : "estudio", regla: Number.isInteger(edad) && edad > 0 && edad < 120 ? { edadMin: edad } : { siempre: true } });
  }
  return out;
}

// ── Edad ───────────────────────────────────────────────────────────────────────────────────

/** Años cumplidos el día `hoy` (YYYY-MM-DD). null si falta o no es fecha. */
export function edadEn(fechaNacimiento: string | null | undefined, hoy: string): number | null {
  if (!fechaNacimiento || !/^\d{4}-\d{2}-\d{2}/.test(fechaNacimiento)) return null;
  const [a, m, d] = fechaNacimiento.slice(0, 10).split("-").map(Number);
  const [ha, hm, hd] = hoy.split("-").map(Number);
  const edad = ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
  return edad >= 0 && edad < 130 ? edad : null;
}

// ── Estado de cada requisito en un caso ────────────────────────────────────────────────────

export type EstadoRequisito = "falta" | "pedido" | "recibido" | "revisado" | "no_aplica";

/** Fila de `estudio` ligada al requisito (`estudio.requisito` = clave). */
export type EstudioRequisito = {
  documentId: string;
  requisito: string;
  estado: string;
  revisadoEn?: string | null;
  fechaPrometida?: string | null;
  responsable?: { id: number; nombre: string } | null;
  noAplicaMotivo?: string | null;
  noAplicaPor?: string | null;
  updatedAt?: string | null;
};

export function estadoDeEstudio(e: EstudioRequisito | null | undefined): EstadoRequisito {
  if (!e) return "falta";
  if (e.estado === "no_aplica") return "no_aplica";
  if (e.estado === "resultado_recibido" || e.estado === "realizado") return e.revisadoEn ? "revisado" : "recibido";
  if (e.estado === "solicitado" || e.estado === "agendado") return "pedido";
  return "falta";
}

/** Por qué aplica en este caso; `falta_fecha` = depende de la edad y no hay fecha de nacimiento. */
export type Aplica = "siempre" | "por_edad" | "pedido_por_medico" | "falta_fecha" | "no";

export function aplicaEnCaso(r: Requisito, edad: number | null, pedidoPorMedico: boolean): Aplica {
  if ("siempre" in r.regla) return "siempre";
  if (edad != null && edad >= r.regla.edadMin) return "por_edad";
  if (pedidoPorMedico) return "pedido_por_medico";
  // Sin fecha de nacimiento no se supone que tiene menos de la edad: queda marcado.
  return edad == null ? "falta_fecha" : "no";
}

export type RequisitoCaso = Requisito & {
  aplica: Aplica;
  estado: EstadoRequisito;
  estudio: EstudioRequisito | null;
  /** Protocolo sin contenido aprobado por dirección médica. */
  pendienteDireccionMedica: boolean;
};

export function requisitosDelCaso(reqs: Requisito[], estudios: EstudioRequisito[], edad: number | null): RequisitoCaso[] {
  return reqs.map((r) => {
    const e = estudios.find((x) => x.requisito === r.clave) ?? null;
    // Un estudio creado para un requisito por edad = lo pidió el médico (vale a cualquier edad).
    const aplica = aplicaEnCaso(r, edad, Boolean(e && e.estado !== "no_aplica" && !("siempre" in r.regla)));
    return { ...r, aplica, estado: estadoDeEstudio(e), estudio: e, pendienteDireccionMedica: r.tipo === "protocolo" && !(r.contenido && r.contenido.length && r.contenidoAprobadoPor) };
  });
}

/** Qué impide «Listo para operar». Vacío = el médico puede confirmarlo. */
export function impideListo(reqs: RequisitoCaso[], tieneFechaNacimiento: boolean): string[] {
  const faltan: string[] = [];
  if (!tieneFechaNacimiento) faltan.push("Falta fecha de nacimiento");
  for (const r of reqs) {
    if (r.aplica === "no") continue;
    if (r.estado !== "revisado" && r.estado !== "no_aplica") faltan.push(`${r.nombre}: ${ETIQUETA[r.estado]}`);
  }
  return faltan;
}

export const ETIQUETA: Record<EstadoRequisito, string> = { falta: "Falta", pedido: "Pedido", recibido: "Recibido", revisado: "Revisado", no_aplica: "No aplica" };

/** Estado pedido por la pantalla → cómo queda la fila de `estudio`. */
export function aEstudio(estado: EstadoRequisito): { estado: string; revisado: boolean } {
  switch (estado) {
    case "pedido":
      return { estado: "solicitado", revisado: false };
    case "recibido":
      return { estado: "resultado_recibido", revisado: false };
    case "revisado":
      return { estado: "resultado_recibido", revisado: true };
    case "no_aplica":
      return { estado: "no_aplica", revisado: false };
    default:
      return { estado: "falta", revisado: false };
  }
}

// ── Hospitales ─────────────────────────────────────────────────────────────────────────────

const sinAcentos = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
/** La misma convención que la página (`lib/case/opciones.ts`): «Paciente Star Médica», con alias. */
const ALIAS: Record<string, string> = { ce: "Cirugía Especializada", ema: "Hospital EMA", "star medica": "Star Médica" };

/** El hospital que nombra el concepto «Paciente X» de un service-rate, tal cual (sin adivinar). */
export function hospitalDeConceptos(conceptos: Array<string | null | undefined>): string | null {
  const crudo = conceptos.map((c) => (c ?? "").trim()).find((c) => /^paciente\s+/i.test(c))?.replace(/^paciente\s+/i, "").trim();
  return crudo ? (ALIAS[sinAcentos(crudo)] ?? crudo) : null;
}

export type HospitalPropuesto = { nombre: string; hospital: string | null; estado: "por_confirmar" | "confirmado"; fuente: "concepto" | "servicio" | "plantilla" | "medico" };

/**
 * Propuesta de hospitales para la ficha de un paquete. Nada queda confirmado solo: el concepto
 * del precio, los hospitales ligados al servicio o la plantilla solo proponen.
 */
export function proponerHospitales(
  conceptos: Array<string | null | undefined>,
  delServicio: string[],
  dePlantilla: string[],
  fichas: Array<{ documentId: string; hospitalName: string }>,
): HospitalPropuesto[] {
  const buscar = (n: string) => fichas.find((f) => sinAcentos(f.hospitalName) === sinAcentos(n))?.documentId ?? null;
  const concepto = hospitalDeConceptos(conceptos);
  const lista: HospitalPropuesto[] = [];
  const poner = (nombre: string, fuente: HospitalPropuesto["fuente"]) => {
    if (!lista.some((h) => sinAcentos(h.nombre) === sinAcentos(nombre))) lista.push({ nombre, hospital: buscar(nombre), estado: "por_confirmar", fuente });
  };
  if (concepto) poner(concepto, "concepto");
  else {
    for (const n of dePlantilla) poner(n, "plantilla");
    for (const n of delServicio) poner(n, "servicio");
  }
  return lista;
}

// ── Formatos del hospital ──────────────────────────────────────────────────────────────────

export type Formato = { clave: string; nombre: string; codigo?: string | null; archivo?: string | null; autorizado?: boolean; autorizadoPor?: string | null; autorizadoEn?: string | null };

/** Sin formato autorizado del hospital → «Falta formato». */
export function formatoDe(formatos: unknown, clave: string): { estado: "autorizado" | "falta_formato"; formato: Formato | null } {
  const lista = Array.isArray(formatos) ? (formatos as Formato[]) : [];
  const f = lista.find((x) => x?.clave === clave) ?? null;
  return { estado: f?.autorizado && f.archivo ? "autorizado" : "falta_formato", formato: f };
}

// ── Precio ─────────────────────────────────────────────────────────────────────────────────

export type Costos = { hospital?: number | null; insumos?: number | null; otros?: number | null };

/**
 * ¿Cuadran honorarios + costos internos con el precio publicado? Nunca cambia el precio: si no
 * cuadra, devuelve el aviso para dirección con «precio actual / precio propuesto».
 */
export function cuadre(precioActual: number | null, honorarios: number | null, costos: Costos | null, precioPropuesto: number | null) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const costo = num(honorarios) + num(costos?.hospital) + num(costos?.insumos) + num(costos?.otros);
  const completo = honorarios != null && costos?.hospital != null && costos?.insumos != null;
  if (!completo) return { completo, costo, cuadra: null as boolean | null, aviso: null as string | null };
  const cuadra = precioActual != null && precioActual >= costo && (precioPropuesto == null || precioPropuesto === precioActual);
  const fmt = (n: number | null) => (n == null ? "sin precio" : `$${n.toLocaleString("es-MX")}`);
  const aviso = cuadra ? null : `Precio actual ${fmt(precioActual)} / precio propuesto ${fmt(precioPropuesto ?? costo)}. Costo interno ${fmt(costo)}.`;
  return { completo, costo, cuadra, aviso };
}

// ── Perfil del médico ──────────────────────────────────────────────────────────────────────

export type Perfil = "general" | "especialista" | "cirujano";

/**
 * El perfil sale de la especialidad (las mismas que operan en el consultorio del front:
 * neurocirugía/columna, ortopedia, ginecología, urología, más cualquier «cirugía»). Dirección
 * puede corregirlo (`ajuste-operacion.perfilesMedicos`).
 */
export function perfilDeEspecialidad(especialidad: string | null | undefined): Perfil {
  const e = sinAcentos(especialidad ?? "");
  if (!e || /medicina general|medico general|familiar|^general$/.test(e)) return "general";
  if (/neurocir|columna|ortoped|traumat|gineco|obstet|urolog|cirug/.test(e)) return "cirujano";
  return "especialista";
}

export const PERFILES: Perfil[] = ["general", "especialista", "cirujano"];
