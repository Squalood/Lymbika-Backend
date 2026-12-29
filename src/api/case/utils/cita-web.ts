/**
 * Citas apartadas desde las páginas de farmacia (19-dic-2026, Dr. Parra: «que la cita se aparte
 * sola»). El paciente elige día y hora en la guía de la página y la cita queda como caso con
 * `citaConsulta`, `selected_doctor` y `estadoContacto: "agendado"`; el equipo lo ve en Operación
 * y le llega el correo de caso nuevo. La hora ocupada deja de ofrecerse a los demás.
 *
 * Funciones puras (las prueban las unitarias). La hora llega como reloj de pared de la farmacia
 * (`fecha` + `hora` + `zona`), no como instante del teléfono: Delicias (America/Chihuahua, UTC−6
 * todo el año) y Juárez (horario de verano) no siempre coinciden con la hora del paciente.
 */

/** Zonas de las farmacias. Otra farmacia en otra zona se agrega aquí. */
export const ZONAS = ["America/Chihuahua", "America/Ciudad_Juarez"] as const;
export type Zona = (typeof ZONAS)[number];

const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CORREO = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/;
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Cuánto antes hay que apartar y hasta cuántos días adelante. */
export const ANTICIPACION_MIN = 30;
export const MAX_DIAS = 30;
export const DURACION_POR_OMISION = 20;

const partes = (zona: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

function relojDe(d: Date, zona: string) {
  const p = Object.fromEntries(partes(zona).formatToParts(d).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

/** "YYYY-MM-DDTHH:MM" del instante en la zona: así se comparan horarios con la página. */
export function relojLocal(d: Date, zona: string): string {
  const r = relojDe(d, zona);
  return `${r.fecha}T${r.hora}`;
}

/** Instante de "fecha HH:MM" en la zona (dos pasadas por si cae en cambio de horario). */
export function instanteEn(fecha: string, hora: string, zona: string): Date {
  const [y, m, d] = fecha.split("-").map(Number);
  const comoUtc = Date.UTC(y, m - 1, d, Number(hora.slice(0, 2)), Number(hora.slice(3)));
  const desfase = (t: number) => {
    const r = relojDe(new Date(t), zona);
    const [ry, rm, rd] = r.fecha.split("-").map(Number);
    return Date.UTC(ry, rm - 1, rd, Number(r.hora.slice(0, 2)), Number(r.hora.slice(3))) - Math.floor(t / 60_000) * 60_000;
  };
  let t = comoUtc - desfase(comoUtc);
  t = comoUtc - desfase(t);
  return new Date(t);
}

export const esZona = (z: unknown): z is Zona => typeof z === "string" && (ZONAS as readonly string[]).includes(z);

export type SolicitudCita = {
  doctor: string;
  fecha: string;
  hora: string;
  zona: Zona;
  duracion: number;
  nombre: string;
  telefono: string;
  /** Opcional: para mandarle el comprobante. La confirmación va por WhatsApp. */
  correo: string | null;
  paraQuien: string | null;
  pagina: string | null;
};

const PARA_QUIEN = ["Para mí", "Para un familiar", "Para un niño o niña"];
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/**
 * Valida lo que manda la página. Devuelve el error en palabras para el paciente o la solicitud
 * limpia. `ahora` se inyecta para probar.
 */
export function validarCita(cuerpo: unknown, ahora = new Date()): { error: string } | { cita: SolicitudCita; inicio: Date } {
  const b = (cuerpo && typeof cuerpo === "object" ? cuerpo : {}) as Record<string, unknown>;
  if (texto(b.website, 50)) return { error: "Solicitud inválida." };
  const doctor = texto(b.doctor, 120);
  if (!/^[a-z0-9-]{3,120}$/.test(doctor)) return { error: "Falta el doctor." };
  const fecha = texto(b.fecha, 10);
  const hora = texto(b.hora, 5);
  if (!FECHA.test(fecha) || !HORA.test(hora)) return { error: "Elige un día y una hora." };
  if (!esZona(b.zona)) return { error: "Solicitud inválida." };
  const duracion = Number.isInteger(b.duracion) && (b.duracion as number) >= 10 && (b.duracion as number) <= 60 ? (b.duracion as number) : DURACION_POR_OMISION;
  const nombre = texto(b.nombre, 80);
  if (nombre.length < 2) return { error: "Escribe tu nombre." };
  const telefono = texto(b.telefono, 30);
  if (telefono.replace(/\D/g, "").length < 10) return { error: "Escribe un teléfono o WhatsApp de 10 dígitos." };
  const correo = texto(b.correo, 120).toLowerCase();
  if (correo && !CORREO.test(correo)) return { error: "Revisa tu correo o déjalo vacío." };
  if (b.consentimiento !== true) return { error: "Necesitamos tu autorización para contactarte." };
  const inicio = instanteEn(fecha, hora, b.zona);
  if (relojLocal(inicio, b.zona) !== `${fecha}T${hora}`) return { error: "Esa hora no existe ese día. Elige otra." };
  if (inicio.getTime() < ahora.getTime() + ANTICIPACION_MIN * 60_000) return { error: "Esa hora ya pasó o está muy próxima. Elige otra." };
  if (inicio.getTime() > ahora.getTime() + MAX_DIAS * 864e5) return { error: `Solo se aparta con ${MAX_DIAS} días de anticipación como máximo.` };
  const pq = texto(b.paraQuien, 40);
  const pagina = texto(b.pagina, 120);
  return {
    cita: {
      doctor,
      fecha,
      hora,
      zona: b.zona,
      duracion,
      nombre,
      telefono,
      correo: correo || null,
      paraQuien: PARA_QUIEN.includes(pq) ? pq : null,
      pagina: /^\/[a-z0-9/-]{1,119}$/.test(pagina) ? pagina : null,
    },
    inicio,
  };
}

type Apartada = { inicio: string; duracion: number | null };

/** La cita más larga que admite `cita.duracionMin`, en minutos. */
export const MAX_DURACION = 180;

/** ¿Se encima con alguna ya apartada del mismo doctor? Sin duración propia, dura lo mismo que esta. */
export function chocaCon(inicio: Date, duracion: number, apartadas: Apartada[]): boolean {
  const t = inicio.getTime();
  return apartadas.some((a) => {
    const s = new Date(a.inicio).getTime();
    return s < t + duracion * 60_000 && t < s + (a.duracion ?? duracion) * 60_000;
  });
}

/**
 * Horas que se le dicen a la página para que no ofrezca las que se enciman. La guía quita lo que
 * esté a menos de `DURACION_POR_OMISION` de cada marca (sus citas duran eso), así que una cita más
 * larga, como las de 30 min del perfil, lleva otra marca más adelante.
 */
export function marcasOcupadas(a: Apartada): Date[] {
  const paso = DURACION_POR_OMISION;
  const ultima = Math.max(0, (a.duracion ?? paso) - paso);
  const marcas: number[] = [];
  for (let m = 0; m < ultima; m += paso) marcas.push(m);
  return [...marcas, ultima].map((m) => new Date(new Date(a.inicio).getTime() + m * 60_000));
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "sábado 20 de diciembre, 11:40 a. m." */
export function fechaLegible(fecha: string, hora: string): string {
  const [y, m, d] = fecha.split("-").map(Number);
  const dia = DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const h = Number(hora.slice(0, 2));
  const h12 = h > 12 ? h - 12 : h === 0 ? 12 : h;
  return `${dia} ${d} de ${MESES[m - 1]}, ${h12}:${hora.slice(3)} ${h >= 12 ? "p. m." : "a. m."}`;
}
