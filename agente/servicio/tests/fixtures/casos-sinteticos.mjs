/**
 * Conjunto sintético de casos (todos isTest = true, nombres y teléfonos
 * inventados). Lo usan la semilla (scripts/sembrar.mjs) y las pruebas.
 *
 * Todas las fechas son relativas a una fecha de referencia R = miércoles de la
 * semana pasada (hora de Ciudad Juárez). Fijar el día de la semana hace que los
 * conteos esperados (escritos a mano en tests/integracion/07-*.test.ts) sean
 * los mismos cualquier día que se corra la prueba.
 *
 * Doctores: A y B. Responsables: c1, c2 (coordinación), e1 (especialista A).
 */

export function sumarDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function hoyJuarez(ahora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Ciudad_Juarez",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/** Miércoles de la semana ISO anterior a la de `hoy`. */
export function referencia(hoy = hoyJuarez()) {
  const d = new Date(`${hoy}T12:00:00Z`);
  const lunes = sumarDias(hoy, -((d.getUTCDay() + 6) % 7));
  return sumarDias(lunes, -5);
}

// Instantes a mediodía local aprox. (17:00Z = 10:00 MST / 11:00 MDT): mismo día en cualquier época.
const instante = (dia, hora = "17:00:00") => `${dia}T${hora}.000Z`;

export function casosSinteticos(R) {
  const d = (n) => sumarDias(R, n);
  const base = (folio, extra) => ({
    folio,
    fullName: `Paciente${folio} Prueba Sintética`,
    phone: `656 000 00${folio.slice(1)}`,
    isTest: true,
    consent: true,
    nextAction: "Dar seguimiento",
    priority: "normal",
    source: "coordinacion",
    creado: instante(d(-1)),
    ...extra,
  });
  return [
    base("F01", { doctor: "A", owner: "c1", estado: "in_coordination", estadoContacto: "esperando_respuesta", nextActionDue: d(-2), channel: "whatsapp", originType: "campaign", utm: { utm_source: "facebook", utm_campaign: "rodilla" }, creado: instante(d(-7), "19:00:00") }),
    base("F02", { doctor: "A", owner: "c1", estado: "in_assessment", nextActionDue: R, channel: "phone", originType: "doctor", creado: instante(d(-7), "19:00:00") }),
    base("F03", { doctor: "A", owner: null, estado: "new", nextAction: null, nextActionDue: null, channel: null, originType: "pending", creado: instante(d(-7), "19:00:00") }),
    base("F04", { doctor: "B", owner: "c2", estado: "in_coordination", nextActionDue: d(3), channel: "web", originType: "company", source: "procedure_page", landingPath: "/servicios/rodilla", creado: instante(d(-7), "19:00:00"), detenido: true }),
    base("F05", { doctor: "B", owner: "c2", estado: "in_assessment", estadoContacto: "escalado", nextActionDue: d(2), blocker: "Esperando estudios", channel: "whatsapp", originType: "campaign", utm: { utm_source: "facebook", utm_campaign: "cadera" } }),
    base("F06", { doctor: "A", owner: "e1", estado: "scheduled", nextActionDue: d(1), surgeryDate: instante(d(3)), surgeryDateConfirmed: false, channel: "in_person", originType: "referral" }),
    base("F07", { doctor: "B", owner: "c1", estado: "in_decision", nextActionDue: d(1), quoteValidUntil: d(2), quotePresented: true, quoteAmount: 85000, channel: "whatsapp", originType: "campaign", utm: { utm_source: "google", utm_campaign: "rodilla" } }),
    base("F08", { doctor: "B", owner: "c2", estado: "in_coordination", nextActionDue: d(5), priority: "urgent", channel: "phone", originType: "node" }),
    base("F09", { doctor: "A", owner: "c1", estado: "new", nextActionDue: d(4), emergencyFlag: true, surgeryIndicated: "yes", channel: "web", originType: "community", source: "procedure_page", landingPath: "/servicios/rodilla" }),
    base("F10", { doctor: "B", owner: "c2", estado: "in_assessment", nextActionDue: d(6), intent: "cost", channel: null, originType: null }),
    base("F11", { doctor: "A", owner: "c1", estado: "closed_lost", estadoContacto: "declino", closeReason: "price", nextActionDue: d(-10), surgeryIndicated: "yes", channel: "whatsapp", originType: "campaign", utm: { utm_source: "facebook", utm_campaign: "rodilla" } }),
    base("F12", { doctor: "B", owner: "c2", estado: "closed_won", surgeryDate: instante(d(5)), surgeryDateConfirmed: true, nextReviewDate: d(-1), nextActionDue: d(8), channel: "web", originType: "doctor", source: "procedure_page", landingPath: "/servicios/cadera" }),
    base("F13", { doctor: "A", owner: "e1", estado: "in_follow_up", nextActionDue: d(10), nextReviewDate: d(-1), channel: "phone", originType: "other" }),
    base("F14", { doctor: "B", owner: "c1", estado: "in_decision", nextActionDue: d(2), quoteValidUntil: d(5), quotePresented: true, quoteAmount: 120000, channel: "whatsapp", originType: "campaign", utm: { utm_source: "google", utm_campaign: "columna" } }),
    base("F15", { doctor: "B", owner: null, estado: "closed_lost", closeReason: "no_contact", nextAction: null, nextActionDue: null, channel: "phone", originType: "other", creado: instante(d(-30)) }),
  ];
}

/** Cambios de etapa de la semana anterior a R (para cierres y avances del semanal). */
export function cambiosDeEtapa(R) {
  const fecha = instante(sumarDias(R, -6));
  return [
    { folio: "F11", de: "in_decision", a: "closed_lost", fecha },
    { folio: "F12", de: "in_surgery", a: "closed_won", fecha },
    { folio: "F02", de: "new", a: "in_assessment", fecha },
  ];
}

/** Casos que las pruebas de escritura pueden modificar sin afectar los conteos de la prueba 7. */
export const CASOS_MUTABLES = ["M01", "M02", "M03", "M04"];
export function casosMutables(R) {
  return CASOS_MUTABLES.map((folio, i) => ({
    folio,
    fullName: `Mutable${i + 1} Ejemplo Sintético`,
    phone: `656 999 10${String(i).padStart(2, "0")}`,
    isTest: true,
    consent: true,
    doctor: i === 3 ? "B" : "A",
    owner: "c1",
    estado: "in_coordination",
    nextAction: "Llamar para confirmar estudios",
    nextActionDue: sumarDias(R, 20),
    channel: "whatsapp",
    originType: "campaign",
    source: "coordinacion",
    priority: "normal",
    creado: `${sumarDias(R, -60)}T17:00:00.000Z`,
  }));
}
