/**
 * Agendador de citas en línea (dic-2026): lógica pura, sin base de datos (la prueban las unitarias).
 *
 * Una cita es directa con un médico, a diferencia de `case` (el paciente cuenta su problema y
 * coordinación le asigna médico). El horario de cada médico vive en `agenda-cita`, no en
 * `agenda-medico` (esa es del asistente de WhatsApp).
 *
 * Las horas se manejan como reloj de pared del consultorio (`fecha` + `hora` + `zona`), no como la
 * hora del teléfono del paciente.
 */

// ── Zonas y reloj ────────────────────────────────────────────────────────────

export const ZONAS = ["America/Ciudad_Juarez", "America/Chihuahua"] as const;
export type Zona = (typeof ZONAS)[number];
export const esZona = (z: unknown): z is Zona => typeof z === "string" && (ZONAS as readonly string[]).includes(z);

const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const CORREO = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;
const SLUG = /^[a-z0-9-]{3,120}$/;
export const FORMATO_TOKEN = /^[A-Za-z0-9_-]{32}$/;

const formato = (zona: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** Fecha y hora de pared de un instante en la zona. */
export function reloj(d: Date, zona: string): { fecha: string; hora: string } {
  const p = Object.fromEntries(formato(zona).formatToParts(d).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

/** Instante de "fecha HH:MM" en la zona (dos pasadas por si cae en cambio de horario). */
export function instante(fecha: string, hora: string, zona: string): Date {
  const [y, m, d] = fecha.split("-").map(Number);
  const comoUtc = Date.UTC(y, m - 1, d, Number(hora.slice(0, 2)), Number(hora.slice(3, 5)));
  const desfase = (t: number) => {
    const r = reloj(new Date(t), zona);
    const [ry, rm, rd] = r.fecha.split("-").map(Number);
    return Date.UTC(ry, rm - 1, rd, Number(r.hora.slice(0, 2)), Number(r.hora.slice(3))) - Math.floor(t / 60_000) * 60_000;
  };
  let t = comoUtc - desfase(comoUtc);
  t = comoUtc - desfase(t);
  return new Date(t);
}

/** "2026-12-22" + n días (calendario, sin zona). */
export function sumarDias(fecha: string, n: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const DIAS_ENUM = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"] as const;
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const diaDeSemana = (fecha: string) => {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** "martes 22 de diciembre, 4:30 p. m." */
export function fechaLegible(fecha: string, hora: string): string {
  const [, m, d] = fecha.split("-").map(Number);
  const h = Number(hora.slice(0, 2));
  const h12 = h > 12 ? h - 12 : h === 0 ? 12 : h;
  return `${DIAS[diaDeSemana(fecha)]} ${d} de ${MESES[m - 1]}, ${h12}:${hora.slice(3, 5)} ${h >= 12 ? "p. m." : "a. m."}`;
}

// ── Disponibilidad ───────────────────────────────────────────────────────────

/** Configuración de la agenda ya limpia (de `agenda-cita`). */
export type Agenda = {
  zona: Zona;
  /** dia: 0 = domingo … 6 = sábado; inicio/fin "HH:MM" */
  horario: { dia: number; inicio: string; fin: string }[];
  duracion: number;
  anticipacionMin: number;
  diasAdelante: number;
  bloqueos: { inicio: Date; fin: Date }[];
};

/** Lo que ocupa tiempo: citas vigentes (apartadas o confirmadas). */
export type Ocupado = { inicio: Date; duracion: number };

/**
 * Citas del agendador más las que el equipo o la página de la farmacia dejaron en un caso
 * (`case.citaConsulta`). El caso no guarda cuánto dura: ocupa lo que dura una consulta del médico.
 */
export function unirOcupados(citas: { inicio: string; duracionMin: number }[], enCasos: { inicio: string }[], duracion: number): Ocupado[] {
  return [
    ...citas.map((c) => ({ inicio: new Date(c.inicio), duracion: c.duracionMin })),
    ...enCasos.map((c) => ({ inicio: new Date(c.inicio), duracion })),
  ].filter((o) => !Number.isNaN(o.inicio.getTime()) && Number.isInteger(o.duracion));
}

export const DURACION_POR_OMISION = 30;

/** Convierte el registro de Strapi (`agenda-cita` con horario y bloqueos) en Agenda. */
export function agendaDesdeRegistro(r: any, duracionTarifa: number | null): Agenda | null {
  if (!r || r.enLinea === false || !esZona(r.zona)) return null;
  const hhmm = (t: unknown) => (typeof t === "string" && HORA.test(t.slice(0, 5)) ? t.slice(0, 5) : null);
  const horario = (Array.isArray(r.horario) ? r.horario : [])
    .map((b: any) => ({ dia: DIAS_ENUM.indexOf(b?.dia), inicio: hhmm(b?.inicio), fin: hhmm(b?.fin) }))
    .filter((b: any) => b.dia >= 0 && b.inicio && b.fin && b.inicio < b.fin);
  if (!horario.length) return null;
  const bloqueos = (Array.isArray(r.bloqueos) ? r.bloqueos : [])
    .map((b: any) => ({ inicio: new Date(b?.inicio), fin: new Date(b?.fin) }))
    .filter((b: any) => !Number.isNaN(b.inicio.getTime()) && !Number.isNaN(b.fin.getTime()) && b.inicio < b.fin);
  const entero = (v: unknown, min: number, max: number, def: number) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : def;
  return {
    zona: r.zona,
    horario,
    duracion: entero(r.duracionMin, 10, 180, duracionTarifa && duracionTarifa >= 10 ? duracionTarifa : DURACION_POR_OMISION),
    anticipacionMin: entero(r.anticipacionMin, 0, 60 * 24 * 14, 120),
    diasAdelante: entero(r.diasAdelante, 1, 90, 30),
    bloqueos,
  };
}

const chocan = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/**
 * Horas libres por día desde `desde` (fecha del consultorio) durante `dias` días. Una hora es libre
 * si cae dentro de un bloque del horario (y la consulta termina antes del fin del bloque), respeta la
 * anticipación mínima y los días hacia adelante, y no choca con un bloqueo ni con otra cita vigente.
 */
export function horasLibres(agenda: Agenda, ocupados: Ocupado[], desde: string, dias: number, ahora = new Date()) {
  const paso = agenda.duracion * 60_000;
  const minimo = ahora.getTime() + agenda.anticipacionMin * 60_000;
  const maximo = ahora.getTime() + agenda.diasAdelante * 864e5;
  const resultado: { fecha: string; horas: string[] }[] = [];
  for (let i = 0; i < dias; i++) {
    const fecha = sumarDias(desde, i);
    const dia = diaDeSemana(fecha);
    const horas: string[] = [];
    for (const bloque of agenda.horario.filter((b) => b.dia === dia).sort((a, b) => a.inicio.localeCompare(b.inicio))) {
      const finBloque = instante(fecha, bloque.fin, agenda.zona).getTime();
      for (let t = instante(fecha, bloque.inicio, agenda.zona).getTime(); t + paso <= finBloque; t += paso) {
        if (t < minimo || t > maximo) continue;
        if (agenda.bloqueos.some((b) => chocan(t, t + paso, b.inicio.getTime(), b.fin.getTime()))) continue;
        if (ocupados.some((o) => chocan(t, t + paso, o.inicio.getTime(), o.inicio.getTime() + o.duracion * 60_000))) continue;
        const r = reloj(new Date(t), agenda.zona);
        if (r.fecha === fecha && !horas.includes(r.hora)) horas.push(r.hora);
      }
    }
    if (horas.length) resultado.push({ fecha, horas: horas.sort() });
  }
  return resultado;
}

/** ¿Está esa hora entre las libres? Se vuelve a calcular al apartar, dentro del candado del médico. */
export function estaLibre(agenda: Agenda, ocupados: Ocupado[], fecha: string, hora: string, ahora = new Date()) {
  return horasLibres(agenda, ocupados, fecha, 1, ahora).some((d) => d.fecha === fecha && d.horas.includes(hora));
}

// ── Solicitud de la página ───────────────────────────────────────────────────

export const ORIGENES = ["landing_medico", "pagina_principal", "farmacia"] as const;

export type Solicitud = {
  doctor: string;
  fecha: string;
  hora: string;
  nombre: string;
  telefono: string;
  correo: string | null;
  paraQuien: "mi" | "familiar" | null;
  motivo: string | null;
  origen: (typeof ORIGENES)[number];
  pagina: string | null;
};

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** Valida lo que manda la página. Devuelve el error en palabras para el paciente o la solicitud limpia. */
export function validarSolicitud(cuerpo: unknown): { error: string } | { solicitud: Solicitud } {
  const b = (cuerpo && typeof cuerpo === "object" ? cuerpo : {}) as Record<string, unknown>;
  if (texto(b.website, 50)) return { error: "Solicitud inválida." }; // campo trampa: un humano no lo llena
  const doctor = texto(b.doctor, 120);
  if (!SLUG.test(doctor)) return { error: "Falta el médico." };
  const fecha = texto(b.fecha, 10);
  const hora = texto(b.hora, 5);
  if (!FECHA.test(fecha) || !HORA.test(hora)) return { error: "Elige un día y una hora." };
  const nombre = texto(b.nombre, 80);
  if (nombre.length < 2) return { error: "Escribe el nombre del paciente." };
  const telefono = texto(b.telefono, 30);
  if (telefono.replace(/\D/g, "").length < 10) return { error: "Escribe un teléfono o WhatsApp de 10 dígitos." };
  const correo = texto(b.correo, 120).toLowerCase();
  if (correo && !CORREO.test(correo)) return { error: "Revisa tu correo o déjalo vacío." };
  if (b.consentimiento !== true) return { error: "Necesitamos tu autorización para contactarte." };
  const pq = texto(b.paraQuien, 20);
  const origen = texto(b.origen, 30);
  const pagina = texto(b.pagina, 200);
  return {
    solicitud: {
      doctor,
      fecha,
      hora,
      nombre,
      telefono,
      correo: correo || null,
      paraQuien: pq === "mi" || pq === "familiar" ? pq : null,
      motivo: texto(b.motivo, 500) || null,
      origen: (ORIGENES as readonly string[]).includes(origen) ? (origen as Solicitud["origen"]) : "landing_medico",
      pagina: /^(https?:\/\/[a-z0-9.-]+)?\/[\w\-/.]{0,150}$/i.test(pagina) ? pagina : null,
    },
  };
}

// ── Folio y calendario ───────────────────────────────────────────────────────

/** CITA-<año>-<consecutivo de 6 dígitos>, reiniciando cada año (como LYM-… de los casos). */
export function siguienteFolio(ultimo: string | null, anio: number): string {
  const prefijo = `CITA-${anio}-`;
  const n = ultimo?.startsWith(prefijo) ? Number(ultimo.slice(prefijo.length)) + 1 : 1;
  return `${prefijo}${String(Number.isFinite(n) && n > 0 ? n : 1).padStart(6, "0")}`;
}

const icsTexto = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsFecha = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Archivo .ics para "Agregar a calendario" (en UTC; cada calendario lo muestra en su zona). */
export function archivoIcs(c: { folio: string; inicio: Date; duracion: number; titulo: string; lugar: string | null; descripcion: string }, ahora = new Date()): string {
  const fin = new Date(c.inicio.getTime() + c.duracion * 60_000);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lymbika//Agendador//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${c.folio}@lymbika.com`,
    `DTSTAMP:${icsFecha(ahora)}`,
    `DTSTART:${icsFecha(c.inicio)}`,
    `DTEND:${icsFecha(fin)}`,
    `SUMMARY:${icsTexto(c.titulo)}`,
    ...(c.lugar ? [`LOCATION:${icsTexto(c.lugar)}`] : []),
    `DESCRIPTION:${icsTexto(c.descripcion)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
