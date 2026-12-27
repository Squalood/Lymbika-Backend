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

/**
 * `hospital`: lo pone el formato autorizado del hospital («Falta formato» si no hay).
 * `lymbika`: plantilla propia (consentimiento, resumen clínico); hasta que dirección médica la
 * apruebe, «Plantilla pendiente de aprobar». Nunca se redacta sola.
 */
export type DocumentoPlantilla = { clave: string; nombre: string; origen?: "hospital" | "lymbika"; plantillaAprobadaPor?: string | null; plantillaAprobadaEn?: string | null };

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
      { clave: "nota_posquirurgica", nombre: "Nota posquirúrgica", origen: "hospital" },
      { clave: "indicaciones_medicas", nombre: "Indicaciones médicas", origen: "hospital" },
      { clave: "consentimiento_informado", nombre: "Consentimiento informado", origen: "lymbika" },
      { clave: "resumen_clinico", nombre: "Resumen clínico", origen: "lymbika" },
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

// ── Precio por hospital ────────────────────────────────────────────────────────────────────

/**
 * Un precio por hospital (26-dic-2026, Dr. Parra): si el cirujano elige tres hospitales, dirección
 * ve tres renglones con su costo y su total, y se publica un service-rate por hospital aprobado.
 * Un precio ya publicado queda solo en su hospital.
 *
 * Costo = honorarios + hospital + insumos + otros + equipo quirúrgico (primer ayudante, segundo
 * ayudante y anestesiólogo, cada uno un porcentaje de los honorarios que define dirección por
 * cirugía; no se supone ninguno). Si falta algo: «Faltan costos». Nunca cambia un precio.
 */

export type Porcentajes = { primerAyudante: number | null; segundoAyudante: number | null; anestesiologo: number | null };
export const ROLES_COSTO: Array<{ clave: keyof Porcentajes; rol: string }> = [
  { clave: "primerAyudante", rol: "Primer ayudante" },
  { clave: "segundoAyudante", rol: "Segundo ayudante" },
  { clave: "anestesiologo", rol: "Anestesiólogo" },
];
export type CostosHospital = { hospital: number | null; insumos: number | null; otros: number | null; precioPropuesto: number | null };
export type HospitalFicha = { nombre: string; hospital: string | null; estado: "por_confirmar" | "confirmado"; fuente: string; serviceRate?: string | null; aprobadoEn?: string | null };

export type Renglon = {
  nombre: string;
  hospital: string | null;
  estado: HospitalFicha["estado"];
  serviceRate: string | null;
  aprobado: boolean;
  precioActual: number | null;
  precioPropuesto: number | null;
  /** Lo que verá el paciente: el propuesto si hay, si no el publicado. */
  total: number | null;
  honorarios: number | null;
  costos: CostosHospital;
  /** `participa` null = el cirujano no dijo Sí ni No: falta, nunca cuenta como $0. */
  equipo: Array<{ clave: keyof Porcentajes; rol: string; participa: boolean | null; aplica: boolean; porcentaje: number | null; monto: number | null }>;
  costo: number;
  margen: number | null;
  margenPct: number | null;
  /** Lo que se pierde en este hospital (margen negativo), con o sin precio publicado. */
  perdida: number | null;
  faltan: string[];
  aviso: string | null;
};

const n0 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const pesosTxt = (n: number | null) => (n == null ? "sin precio" : `$${n.toLocaleString("es-MX", { maximumFractionDigits: 0 })}`);
const PALABRAS_ROL: Record<keyof Porcentajes, RegExp> = { primerAyudante: /^(primer )?ayudante$|primer ayudante/, segundoAyudante: /segundo ayudante/, anestesiologo: /anestesi/ };

export type MiembroEquipo = { rol: string; nombre?: string | null; participa?: boolean | null };

/**
 * ¿Participa este rol? Sí si el cirujano lo eligió (o dijo Sí), No solo si lo dijo explícitamente;
 * sin respuesta, null. Nunca se toma la ausencia como «no participa» (= $0 en silencio).
 */
export function participaRol(equipo: MiembroEquipo[], clave: keyof Porcentajes): boolean | null {
  const filas = equipo.filter((e) => PALABRAS_ROL[clave].test(sinAcentos(e.rol ?? "")));
  if (filas.some((e) => e.participa !== false)) return true;
  if (filas.some((e) => e.participa === false)) return false;
  return null;
}

/** Roles con costo sin Sí ni No. */
export function sinRespuestaDeEquipo(equipo: MiembroEquipo[]): string[] {
  return ROLES_COSTO.filter(({ clave }) => participaRol(equipo, clave) === null).map(({ rol }) => rol);
}

export function porcentajesDe(v: unknown): Porcentajes {
  const o = (v && typeof v === "object" ? (v as any) : {}) as Record<string, unknown>;
  const p = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 100 ? x : null);
  return { primerAyudante: p(o.primerAyudante), segundoAyudante: p(o.segundoAyudante), anestesiologo: p(o.anestesiologo) };
}

export function costosDe(v: unknown): CostosHospital {
  const o = (v && typeof v === "object" ? (v as any) : {}) as Record<string, unknown>;
  return { hospital: n0(o.hospital), insumos: n0(o.insumos), otros: n0(o.otros), precioPropuesto: n0(o.precioPropuesto) };
}

export function renglonesPorHospital(args: {
  hospitales: HospitalFicha[];
  honorarios: number | null;
  porcentajes: Porcentajes;
  equipoQuirurgico: MiembroEquipo[];
  costos: Record<string, unknown> | null | undefined;
  precios: Record<string, number | null>;
}): Renglon[] {
  return args.hospitales.map((h) => {
    const c = costosDe(args.costos?.[h.nombre]);
    const precioActual = h.serviceRate ? (args.precios[h.serviceRate] ?? null) : null;
    const faltan: string[] = [];
    if (args.honorarios == null) faltan.push("Honorarios del cirujano");
    if (c.hospital == null) faltan.push("Hospital");
    if (c.insumos == null) faltan.push("Insumos");
    const equipo = ROLES_COSTO.map(({ clave, rol }) => {
      const participa = participaRol(args.equipoQuirurgico, clave);
      const aplica = participa === true;
      const porcentaje = args.porcentajes[clave];
      if (participa === null) faltan.push(`¿Participa ${rol.toLowerCase()}? (Sí o No)`);
      if (aplica && porcentaje == null) faltan.push(`Porcentaje de ${rol.toLowerCase()} (lo define dirección)`);
      const monto = participa === false ? 0 : aplica && porcentaje != null && args.honorarios != null ? Math.round((args.honorarios * porcentaje) / 100) : null;
      return { clave, rol, participa, aplica, porcentaje, monto };
    });
    const costo = (args.honorarios ?? 0) + (c.hospital ?? 0) + (c.insumos ?? 0) + (c.otros ?? 0) + equipo.reduce((t, e) => t + (e.monto ?? 0), 0);
    const total = c.precioPropuesto ?? precioActual;
    if (total == null) faltan.push("Precio de Lymbika");
    const completo = !faltan.length;
    const margen = completo && total != null ? total - costo : null;
    const margenPct = margen != null && total ? Math.round((margen / total) * 1000) / 10 : null;
    const perdida = margen != null && margen < 0 ? -margen : null;
    let aviso: string | null = null;
    // Con precio publicado: si no alcanza o Lymbika propone otro, decide dirección.
    if (completo && precioActual != null && (precioActual < costo || (c.precioPropuesto != null && c.precioPropuesto !== precioActual)))
      aviso = `Precio actual ${pesosTxt(precioActual)} / precio propuesto ${pesosTxt(c.precioPropuesto ?? costo)}. Costo interno ${pesosTxt(costo)}.`;
    // Paquete nuevo con pérdida: también avisa.
    else if (completo && perdida != null) aviso = `Pierdes ${pesosTxt(perdida)} en ${h.nombre}. Precio de Lymbika ${pesosTxt(total)} / costo interno ${pesosTxt(costo)}.`;
    return {
      nombre: h.nombre,
      hospital: h.hospital ?? null,
      estado: h.estado,
      serviceRate: h.serviceRate ?? null,
      aprobado: Boolean(h.aprobadoEn),
      precioActual,
      precioPropuesto: c.precioPropuesto,
      total,
      honorarios: args.honorarios,
      costos: c,
      equipo,
      costo,
      margen,
      margenPct,
      perdida,
      faltan,
      aviso,
    };
  });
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
