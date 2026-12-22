/**
 * «Lo que Lymbika resuelve por ti» (22-dic-2026, visión Lymbika OS: el asistente operativo del
 * médico). El doctor pregunta «¿qué pasó con la cotización?» o «¿ya agendaron el estudio?»; la
 * respuesta sale de lo que de verdad hay en el caso y sus tareas, sin IA y sin inventar nada.
 *
 * Solo lo que el médico necesita: estado del caso en sus palabras, cada encargo con quién lo
 * lleva (nombre de pila) y para cuándo, cotización (monto solo si ya se presentó al paciente) y
 * citas o cirugía con su confirmación. Nada de notas internas, bloqueos ni tareas confidenciales.
 * Lógica pura: la lectura vive en el controller (`consulta.casos`).
 */

export type TareaCaso = {
  titulo?: string | null;
  estado?: string | null;
  aceptacion?: string | null;
  vencimiento?: string | null;
  completadaEn?: string | null;
  confidencial?: boolean | null;
  origen?: string | null;
  responsable?: { firstName?: string | null; username?: string | null } | null;
};

export type CasoMedico = {
  documentId: string;
  caseNumber?: string | null;
  fullName?: string | null;
  estado?: string | null;
  source?: string | null;
  quoteAmount?: number | string | null;
  quotePresented?: boolean | null;
  quoteValidUntil?: string | null;
  citaConsulta?: string | null;
  citaConfirmada?: boolean | null;
  surgeryDate?: string | null;
  surgeryDateConfirmed?: boolean | null;
  updatedAt?: string | null;
  tareas?: TareaCaso[];
};

export type Encargo = {
  que: string;
  estado: "por_aceptar" | "en_curso" | "detenido" | "listo";
  quien: string | null;
  para: string | null;
  atrasado: boolean;
};

export type SituacionCaso = {
  caso: string;
  folio: string | null;
  paciente: string;
  etapa: string;
  encargos: Encargo[];
  cotizacion: { estado: "presentada" | "en_preparacion"; monto: number | null; vigencia: string | null } | null;
  cita: { fecha: string; confirmada: boolean } | null;
  cirugia: { fecha: string; confirmada: boolean } | null;
  /** Lo primero que el médico debería saber, en una línea. */
  resumen: string;
  atencion: boolean;
  actualizado: string | null;
};

const ETAPA: Record<string, string> = {
  new: "Recibido",
  in_coordination: "En coordinación",
  in_assessment: "En valoración",
  in_decision: "El paciente está decidiendo",
  scheduled: "Programado",
  in_surgery: "En cirugía",
  in_follow_up: "En seguimiento",
  closed_won: "Concluido",
  closed_lost: "Cerrado sin avanzar",
};

const CERRADO = new Set(["closed_won", "closed_lost"]);

function nombreDePila(r: TareaCaso["responsable"]): string | null {
  const n = (r?.firstName ?? "").trim().split(/\s+/)[0] || (r?.username ?? "").trim();
  return n || null;
}

function encargo(t: TareaCaso, hoy: string): Encargo | null {
  if (t.confidencial || t.estado === "cancelada" || !t.titulo) return null;
  const listo = t.estado === "hecha";
  const estado: Encargo["estado"] = listo
    ? "listo"
    : t.estado === "bloqueada"
      ? "detenido"
      : t.aceptacion === "pendiente_aceptacion" || !t.responsable
        ? "por_aceptar"
        : "en_curso";
  return {
    que: t.titulo.slice(0, 160),
    estado,
    quien: nombreDePila(t.responsable),
    para: listo ? (t.completadaEn ?? null) : (t.vencimiento ?? null),
    atrasado: !listo && Boolean(t.vencimiento && t.vencimiento < hoy),
  };
}

const ORDEN: Record<Encargo["estado"], number> = { detenido: 0, por_aceptar: 1, en_curso: 2, listo: 3 };

/** `hoy` = YYYY-MM-DD en Juárez; `ahora` para decidir si una cita ya pasó. */
export function situacionDelCaso(c: CasoMedico, hoy: string, ahora: Date): SituacionCaso {
  const encargos = (c.tareas ?? [])
    .map((t) => encargo(t, hoy))
    .filter((e): e is Encargo => Boolean(e))
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || Number(b.atrasado) - Number(a.atrasado));

  const monto = c.quoteAmount == null || c.quoteAmount === "" ? null : Number(c.quoteAmount);
  const cotizando = encargos.some((e) => e.estado !== "listo" && /cotiza/i.test(e.que));
  const cotizacion = c.quotePresented
    ? { estado: "presentada" as const, monto: Number.isFinite(monto) ? monto : null, vigencia: c.quoteValidUntil ?? null }
    : cotizando
      ? { estado: "en_preparacion" as const, monto: null, vigencia: null }
      : null;

  const futura = (f?: string | null) => Boolean(f && new Date(f).getTime() >= ahora.getTime() - 2 * 3600_000);
  const cita = futura(c.citaConsulta) ? { fecha: c.citaConsulta!, confirmada: Boolean(c.citaConfirmada) } : null;
  const cirugia = futura(c.surgeryDate) ? { fecha: c.surgeryDate!, confirmada: Boolean(c.surgeryDateConfirmed) } : null;

  const abiertos = encargos.filter((e) => e.estado !== "listo");
  const detenido = abiertos.find((e) => e.estado === "detenido");
  const atrasado = abiertos.find((e) => e.atrasado);
  const sinDueno = abiertos.find((e) => e.estado === "por_aceptar");

  let resumen: string;
  if (CERRADO.has(c.estado ?? "")) resumen = ETAPA[c.estado!];
  else if (detenido) resumen = `Detenido: ${detenido.que.toLowerCase()}`;
  else if (atrasado) resumen = `Atrasado: ${atrasado.que.toLowerCase()}`;
  else if (cirugia) resumen = cirugia.confirmada ? "Cirugía confirmada" : "Cirugía programada, falta confirmar";
  else if (cotizacion?.estado === "presentada") resumen = "Cotización presentada al paciente";
  else if (sinDueno) resumen = "Recibido por el equipo; falta que alguien lo tome";
  else if (abiertos.length) resumen = `${abiertos.length === 1 ? "1 encargo" : `${abiertos.length} encargos`} en curso`;
  else if (cita) resumen = cita.confirmada ? "Cita confirmada" : "Cita apartada, falta confirmar";
  else if (encargos.length) resumen = "Todo lo que pediste está listo";
  else resumen = ETAPA[c.estado ?? ""] ?? "Recibido";

  return {
    caso: c.documentId,
    folio: c.caseNumber ?? null,
    paciente: (c.fullName ?? "").trim() || "Paciente sin nombre",
    etapa: ETAPA[c.estado ?? ""] ?? "Recibido",
    encargos,
    cotizacion,
    cita,
    cirugia,
    resumen,
    atencion: Boolean(detenido || atrasado || (cirugia && !cirugia.confirmada)),
    actualizado: c.updatedAt ?? null,
  };
}

/**
 * Qué casos le importan al médico: los abiertos donde pidió algo o hay algo en marcha, y los
 * cerrados de los últimos 14 días. Una cita de la página sin nada más ya sale en «Tu día».
 * Primero lo que pide su atención, luego lo más reciente.
 */
export function casosDelMedico(casos: CasoMedico[], hoy: string, ahora: Date): SituacionCaso[] {
  const limite = new Date(ahora.getTime() - 14 * 86_400_000).toISOString();
  return casos
    .filter((c) => !CERRADO.has(c.estado ?? "") || (c.updatedAt ?? "") >= limite)
    .map((c) => ({ c, s: situacionDelCaso(c, hoy, ahora) }))
    .filter(({ c, s }) => c.source !== "farmacia_cita" || s.encargos.length > 0 || s.cotizacion || s.cirugia)
    .map(({ s }) => s)
    .sort((a, b) => Number(b.atencion) - Number(a.atencion) || (b.actualizado ?? "").localeCompare(a.actualizado ?? ""));
}
