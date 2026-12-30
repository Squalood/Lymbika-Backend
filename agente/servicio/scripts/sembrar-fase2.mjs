/**
 * Segunda etapa de la semilla (encargo LOS): equipo con perfiles de jornada,
 * casos con cirugías, prospectos, estudios, tareas confidenciales y una
 * sobrecarga. Se corre DESPUÉS de la pasada A (prueba 7 de conteos exactos),
 * sobre la misma BD SQLite: `scripts/strapi-local.sh sembrar-fase2`.
 *
 * Personas sintéticas por rol (ningún nombre real): Mario (seguimiento),
 * Olga (cotizaciones), Vera (agenda), Dra. Delia (dirección médica +
 * administración, ve lo confidencial), Rita (control, 17:00–19:00), Ariel
 * (datos, 09:00–11:00) y Dr. Darío (dirección). Fechas relativas a hoy.
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { hoyJuarez, sumarDias } from "../tests/fixtures/casos-sinteticos.mjs";

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const require = createRequire(path.join(RAIZ, "package.json"));
if (process.env.DATABASE_CLIENT !== "sqlite" || !String(process.env.DATABASE_FILENAME).startsWith(".tmp/")) {
  console.error("[sembrar-fase2] solo con SQLite bajo .tmp/. Usa scripts/strapi-local.sh sembrar-fase2.");
  process.exit(2);
}
const archivoSemilla = path.join(RAIZ, ".tmp", "agente-semilla.json");
const semilla = JSON.parse(fs.readFileSync(archivoSemilla, "utf8"));
if (semilla.fase2) {
  console.error("[sembrar-fase2] ya se sembró la fase 2 en esta BD; vuelve a correr `sembrar` primero.");
  process.exit(2);
}

process.chdir(RAIZ);
const { createStrapi, compileStrapi } = require("@strapi/strapi");
const strapi = await createStrapi(await compileStrapi()).load();

const hoy = hoyJuarez();
const d = (n) => sumarDias(hoy, n);
const instante = (dia, hora = "17:00:00") => `${dia}T${hora}.000Z`;
const U = "plugin::users-permissions.user";

// ── Rol del equipo: permisos de case + users/me (igual que la semilla base) ──
const rol = await strapi.db.query("plugin::users-permissions.role").findOne({ where: { type: "coordinacion-prueba" } });

async function persona(username, nombre, perfil) {
  const u = await strapi.plugin("users-permissions").service("user").add({
    username,
    email: `${username}@prueba.invalid`,
    password: semilla.contrasena,
    provider: "local",
    confirmed: true,
    blocked: false,
    role: rol.id,
    firstName: nombre,
    lastName: "Sintético",
  });
  await strapi.db.query(U).update({ where: { id: u.id }, data: perfil });
  const jwt = strapi.plugin("users-permissions").service("jwt").issue({ id: u.id });
  return { id: u.id, documentId: u.documentId, username, nombre, jwt };
}

const equipo = {
  seguimiento: await persona("seguimiento", "Mario", { horasJornada: 8, areasTrabajo: ["seguimiento"], nivelEquipo: "operativo", whatsapp: "6560000102" }),
  cotizaciones: await persona("cotizaciones", "Olga", { horasJornada: 8, areasTrabajo: ["cotizaciones"], nivelEquipo: "operativo" }),
  agenda: await persona("agenda", "Vera", { horasJornada: 8, areasTrabajo: ["agenda"], nivelEquipo: "operativo", whatsapp: "6560000101" }),
  direccionmedica: await persona("direccionmedica", "Dra. Delia", {
    horasJornada: 8,
    areasTrabajo: ["direccion_medica", "administracion"],
    nivelEquipo: "direccion_medica",
    veConfidencial: true,
  }),
  control: await persona("control", "Rita", { horasJornada: 2, bloqueInicio: "17:00", bloqueFin: "19:00", areasTrabajo: ["control", "regulatorio"], nivelEquipo: "control" }),
  datos: await persona("datos", "Ariel", { horasJornada: 2, bloqueInicio: "09:00", bloqueFin: "11:00", areasTrabajo: ["datos"], nivelEquipo: "tecnico" }),
  direccion: await persona("direccion", "Dr. Darío", { horasJornada: 0, areasTrabajo: ["direccion"], nivelEquipo: "direccion", veConfidencial: true }),
};

// ── Catálogos ───────────────────────────────────────────────────────────────
async function publicado(uid, data) {
  const doc = await strapi.documents(uid).create({ data, status: "published" });
  return doc.documentId;
}
const hospitales = {
  norte: await publicado("api::hospital.hospital", { hospitalName: "Hospital Sintético Norte", slug: "hospital-sintetico-norte" }),
  sur: await publicado("api::hospital.hospital", { hospitalName: "Hospital Sintético Sur", slug: "hospital-sintetico-sur" }),
};
const especialidad = await publicado("api::service.service", { serviceName: "Ortopedia (prueba)", slug: "ortopedia-prueba" });
const especialidad2 = await publicado("api::service.service", { serviceName: "Cirugía general (prueba)", slug: "cirugia-general-prueba" });
const servicios = {
  rodilla: await publicado("api::medical-service.medical-service", { name: "Rodilla (prueba)", slug: "rodilla-prueba", type: "procedure", specialty: especialidad }),
  hernia: await publicado("api::medical-service.medical-service", { name: "Hernia (prueba)", slug: "hernia-prueba", type: "procedure", specialty: especialidad2 }),
};
const laboratorio = await publicado("api::laboratorio.laboratorio", { name: "Laboratorio Sintético" });

// ── Catálogo público (lo que el asistente consulta con consultar_catalogo) ──
// En producción el rol Public ya lee estas colecciones (lymbika.com las pide sin
// sesión); en la BD local se habilitan aquí.
const publico = await strapi.db.query("plugin::users-permissions.role").findOne({ where: { type: "public" } });
for (const uid of ["medical-service", "service-rate", "doctor", "hospital", "clinic", "product", "service"]) {
  for (const accion of ["find", "findOne"]) {
    const action = `api::${uid}.${uid}.${accion}`;
    const ya = await strapi.db.query("plugin::users-permissions.permission").findOne({ where: { action, role: publico.id } });
    if (!ya) await strapi.db.query("plugin::users-permissions.permission").create({ data: { action, role: publico.id } });
  }
}
const doctorA = semilla.doctores.A.documentId;
const doctorB = semilla.doctores.B.documentId;
const medicinaGeneral = await publicado("api::service.service", { serviceName: "Medicina general (prueba)", slug: "medicina-general-prueba" });
const dermatologia = await publicado("api::service.service", { serviceName: "Dermatología (prueba)", slug: "dermatologia-prueba" });
await strapi.documents("api::doctor.doctor").update({ documentId: doctorA, data: { priceCon: 900, location: "Consultorio sintético 101", services: [especialidad2, medicinaGeneral] } });
await strapi.documents("api::doctor.doctor").publish({ documentId: doctorA });
await strapi.documents("api::doctor.doctor").update({ documentId: doctorB, data: { priceCon: 1100, services: [especialidad] } });
await strapi.documents("api::doctor.doctor").publish({ documentId: doctorB });
const clinica = await publicado("api::clinic.clinic", {
  title: "Clínica Sintética Centro",
  slug: "clinica-sintetica-centro",
  contactLocation: "Av. Ficticia 123, Ciudad Juárez",
  contactSchedule: "Lunes a viernes 9:00–18:00",
  contactPhone: "+52 656 000 0000",
  hospitals: [hospitales.norte],
});
await strapi.documents("api::medical-service.medical-service").update({ documentId: servicios.hernia, data: { hospitals: [hospitales.norte, hospitales.sur] } });
await strapi.documents("api::medical-service.medical-service").publish({ documentId: servicios.hernia });
const paquetes = {
  herniaCompleto: (
    await strapi.documents("api::service-rate.service-rate").create({
      data: {
        medical_service: servicios.hernia,
        doctor: doctorA,
        clinic: clinica,
        price: 45900,
        tituloTarjeta: "Hernia inguinal — paquete completo",
        items: [{ text: "Honorarios del cirujano" }, { text: "Hospital, una noche" }],
        noIncluye: [{ text: "Estudios preoperatorios" }],
      },
    })
  ).documentId,
  rodilla: (
    await strapi.documents("api::service-rate.service-rate").create({
      data: { medical_service: servicios.rodilla, doctor: doctorB, price: 120000, package_label: "Artroscopia de rodilla" },
    })
  ).documentId,
};
const producto = await publicado("api::product.product", {
  productName: "Paracetamol Sintético 500 mg",
  slug: "paracetamol-sintetico-500",
  active: true,
  price: 35,
  priceMember: 30,
  sal: "Paracetamol",
});
// Alergias por sustancia (prueba 56): marcas sintéticas; lo que cuenta es la sal o la composición.
const diclofenaco = (await strapi.documents("api::principio-activo.principio-activo").create({ data: { nombre: "Diclofenaco sódico" } })).documentId;
const productosAlergia = {
  bactrim: await publicado("api::product.product", { productName: "Bactrim Sintético F", slug: "bactrim-sintetico-f", active: true, price: 90, sal: "Sulfametoxazol / Trimetoprima" }),
  voltaren: await publicado("api::product.product", { productName: "Voltaren Sintético 50 mg", slug: "voltaren-sintetico-50", active: true, price: 120, composicion: [{ principioActivo: diclofenaco, cantidad: 50, unidad: "mg" }] }),
  sinFicha: await publicado("api::product.product", { productName: "Jarabe Sintético Sin Ficha", slug: "jarabe-sintetico-sin-ficha", active: true, price: 60 }),
};
const catalogo = { clinica, paquetes, producto, servicios, productosAlergia };

// ── Agendas de médicos (triage de WhatsApp) ─────────────────────────────────
// A: médico general con Google Calendar (el simulador de las pruebas hace de
// Google); B: especialista en Doctoralia; C: acuerda su agenda por WhatsApp.
const doctorC = await publicado("api::doctor.doctor", { doctorName: "Dra. Sintética C", slug: "dra-sintetica-c", priceCon: 800, services: [dermatologia] });
const SEMANA = Object.fromEntries(["lun", "mar", "mie", "jue", "vie", "sab"].map((d) => [d, [["09:00", "14:00"]]]));
async function agenda(clave, data) {
  const a = await strapi.documents("api::agenda-medico.agenda-medico").create({ data: { activo: true, ...data } });
  return a.documentId;
}
const agendas = {
  A: await agenda("A", { doctor: doctorA, tipo: "google", calendarioId: "medico-a@calendario.prueba", duracionMin: 30, horario: SEMANA }),
  B: await agenda("B", { doctor: doctorB, tipo: "doctoralia", enlaceDoctoralia: "https://www.doctoralia.com.mx/prueba-sintetica/dr-sintetico-b" }),
  C: await agenda("C", { doctor: doctorC, tipo: "whatsapp", whatsapp: "6560000303" }),
};

// ── Casos (isTest), relativos a hoy ─────────────────────────────────────────
const meta = strapi.db.metadata.get("api::case.case");
const base = { isTest: true, consent: true, fullName: "Paciente Sintético", phone: "+520000000000", city: "Ciudad Juárez", priority: "normal" };
const casos = {};
async function caso(folio, { owner, doctor, hospital, servicio, actualizado, ...campos }) {
  const c = await strapi.documents("api::case.case").create({
    data: {
      ...base,
      caseNumber: `LYM-TEST-${folio}`,
      nextAction: "Dar seguimiento",
      nextActionDue: d(2),
      ...campos,
      ...(owner ? { nextActionOwner: equipo[owner].id } : {}),
      ...(doctor ? { selected_doctor: semilla.doctores[doctor].documentId } : {}),
      ...(hospital ? { hospital: hospitales[hospital] } : {}),
      ...(servicio ? { medical_service: servicios[servicio] } : {}),
    },
  });
  if (actualizado) {
    await strapi.db.connection(meta.tableName).where("document_id", c.documentId).update({ [meta.attributes.updatedAt.columnName]: new Date(actualizado).getTime() });
  }
  casos[folio] = c.documentId;
  return c.documentId;
}
await caso("G01", { owner: "seguimiento", doctor: "A", hospital: "norte", servicio: "rodilla", estado: "scheduled", surgeryDate: instante(d(2)), surgeryDateConfirmed: false, channel: "whatsapp", surgeryIndicated: "yes" });
await caso("G02", { owner: "seguimiento", doctor: "B", hospital: "norte", servicio: "hernia", estado: "closed_won", surgeryDate: instante(d(-1)), surgeryDateConfirmed: true, channel: "phone" });
await caso("G03", { owner: "agenda", doctor: "A", hospital: "sur", servicio: "rodilla", estado: "in_follow_up", surgeryDate: instante(d(-7)), surgeryDateConfirmed: true, channel: "in_person" });
await caso("G04", { owner: "seguimiento", doctor: "B", servicio: "hernia", estado: "in_decision", quotePresented: true, quoteAmount: 64000, surgeryIndicated: "yes", channel: "web", actualizado: instante(d(-5)) });
await caso("G05", { owner: null, doctor: "A", servicio: "rodilla", estado: "in_assessment", intent: "cost", nextAction: null, nextActionDue: null, channel: "whatsapp" });
await caso("G06", { owner: "cotizaciones", doctor: "B", hospital: "sur", servicio: "hernia", estado: "scheduled", surgeryDate: instante(d(5)), surgeryDateConfirmed: true, channel: "phone", surgeryIndicated: "yes" });

// ── Estudios ────────────────────────────────────────────────────────────────
async function estudio(opKey, folio, campos) {
  await strapi.documents("api::estudio.estudio").create({
    data: { caso: casos[folio], laboratorio, responsable: equipo.cotizaciones.id, requeridoParaCirugia: true, opKey, ...campos },
  });
}
await estudio("semilla:est:G01:bh", "G01", { tipo: "Biometría hemática", estado: "solicitado", fechaPrometida: d(-1), costo: 450 });
await estudio("semilla:est:G06:ecg", "G06", { tipo: "Electrocardiograma", estado: "agendado", fechaPrometida: d(1), costo: 600 });
await estudio("semilla:est:G06:val", "G06", { tipo: "Valoración preoperatoria", estado: "resultado_recibido", fechaPrometida: d(-2), fechaResultado: instante(d(-2)) });

// ── Tareas ──────────────────────────────────────────────────────────────────
const tareas = {};
async function tarea(clave, campos) {
  const t = await strapi.documents("api::tarea.tarea").create({
    data: { estado: "pendiente", aceptacion: "aceptada", prioridad: "normal", origen: "manual", opKey: `semilla:tarea:${clave}`, ...campos },
  });
  tareas[clave] = t.documentId;
}
const ahora = Date.now();
await tarea("conciliacion", { titulo: "Conciliar depósitos de la semana", tipoTrabajo: "conciliacion", confidencial: true, minutosEstimados: 60, responsable: equipo.direccionmedica.id, vencimiento: d(-2) });
await tarea("honorarios", { titulo: "Revisar honorarios del Dr. Sintético B", tipoTrabajo: "honorarios", confidencial: true, minutosEstimados: 30, responsable: equipo.direccionmedica.id, vencimiento: d(0) });
await tarea("llamarG04", { caso: casos.G04, titulo: "Llamar por la cotización de hernia", tipoTrabajo: "seguimiento", minutosEstimados: 15, responsable: equipo.seguimiento.id, vencimiento: d(-1) });
await tarea("trasladoG01", { caso: casos.G01, titulo: "Confirmar traslado al hospital", tipoTrabajo: "seguimiento", minutosEstimados: 15, responsable: equipo.seguimiento.id, vencimiento: d(0), estado: "hecha", completadaEn: new Date(ahora - 3600_000).toISOString() });
await tarea("apoyo", { titulo: "Ordenar expedientes administrativos (no confidencial)", tipoTrabajo: "administracion_apoyo", minutosEstimados: 30, responsable: equipo.seguimiento.id, vencimiento: d(0) });
await tarea("cotizG06", { caso: casos.G06, titulo: "Cotización de anestesia", tipoTrabajo: "cotizacion", minutosEstimados: 45, responsable: equipo.cotizaciones.id, vencimiento: d(0), estado: "bloqueada", motivo: "Falta respuesta del hospital", bloqueadaDesde: new Date(ahora - 30 * 3600_000).toISOString() });
await tarea("agendaG03", { caso: casos.G03, titulo: "Agendar consulta de revisión", tipoTrabajo: "agenda", minutosEstimados: 15, responsable: equipo.agenda.id, responsableAnterior: equipo.seguimiento.id, aceptacion: "pendiente_aceptacion", vencimiento: d(0) });
for (let i = 1; i <= 4; i++) {
  await tarea(`incidencia${i}`, { titulo: `Incidencia sintética ${i}: revisar sincronización`, tipoTrabajo: "incidencia", minutosEstimados: 45, responsable: equipo.datos.id, vencimiento: d(0) });
}

// ── Guía operativa (procedimientos sintéticos; enlaces de ejemplo) ───────────
const procedimientos = {};
async function procedimiento(clave, campos) {
  const p = await strapi.documents("api::procedimiento.procedimiento").create({ data: { activo: true, confidencial: false, ...campos } });
  procedimientos[clave] = p.documentId;
}
await procedimiento("cotizacion", {
  titulo: "Preparar y enviar una cotización de cirugía",
  area: "cotizaciones",
  cuando: "El paciente o su médico piden el costo de una cirugía o de un paquete.",
  pasos: "1) Revisa en el expediente el servicio, el hospital y el médico. 2) Toma el precio del catálogo vigente de paquetes; no inventes precios. 3) Llena la plantilla de cotización. 4) Envíala y registra en el caso la fecha de envío. 5) Da seguimiento a las 48 y 96 horas.",
  fuente: "Catálogo de paquetes en el dashboard (Clínicas › Paquetes) y plantilla de cotización en Drive.",
  enlace: "https://drive.google.com/drive/folders/EJEMPLO-cotizaciones",
  responsable: equipo.cotizaciones.id,
  respaldo: equipo.direccion.id,
  escalamiento: "direccion",
});
await procedimiento("agenda", {
  titulo: "Agendar una consulta de valoración",
  area: "agenda",
  cuando: "Un paciente necesita cita con un especialista para valoración.",
  pasos: "1) Confirma folio y especialista en el expediente. 2) Revisa la disponibilidad en la agenda del especialista. 3) Ofrece dos horarios al paciente. 4) Registra la cita como próxima acción del caso con su fecha.",
  fuente: "Agenda de especialistas en Drive (Agenda 2026).",
  enlace: "https://drive.google.com/drive/folders/EJEMPLO-agenda",
  responsable: equipo.agenda.id,
  respaldo: equipo.seguimiento.id,
  escalamiento: "operativo",
});
await procedimiento("estudios", {
  titulo: "Dar seguimiento a estudios pendientes",
  area: "seguimiento",
  cuando: "Un estudio prometido no tiene resultado o ya venció la fecha.",
  pasos: "1) Consulta los estudios pendientes del caso. 2) Llama al paciente o al laboratorio para confirmar la fecha. 3) Registra el resultado de la llamada en la bitácora. 4) No interpretes resultados: si llega uno, avisa a dirección médica.",
  fuente: "Estudios del caso en Strapi (Operación › caso).",
  responsable: equipo.seguimiento.id,
  respaldo: equipo.cotizaciones.id,
  escalamiento: "clinico",
});
await procedimiento("pago", {
  titulo: "Registrar un pago o comprobante",
  area: "administracion",
  cuando: "Un paciente manda comprobante de anticipo o pago.",
  pasos: "1) Verifica el depósito contra el estado de cuenta. 2) Registra el pago en la conciliación. 3) Confirma al paciente. 4) Nunca compartas datos bancarios por chat.",
  fuente: "Conciliación de pagos en Drive (carpeta de administración, confidencial).",
  enlace: "https://drive.google.com/drive/folders/EJEMPLO-administracion",
  responsable: equipo.direccionmedica.id,
  respaldo: equipo.direccion.id,
  escalamiento: "direccion",
  confidencial: true,
});
await procedimiento("sintomas", {
  titulo: "Paciente reporta síntomas o una urgencia",
  area: "direccion_medica",
  cuando: "En una llamada, chat o nota el paciente menciona síntomas, dolor fuerte, fiebre o una urgencia.",
  pasos: "1) No des indicaciones médicas. 2) Escala de inmediato como urgencia (el asistente lo hace con la herramienta escalar). 3) Si es una emergencia, indica al paciente que acuda a urgencias o llame al 911. 4) Registra en la bitácora que se escaló.",
  fuente: "Protocolo de alarma (dirección médica).",
  responsable: equipo.direccionmedica.id,
  respaldo: equipo.direccion.id,
  escalamiento: "urgencia",
});
await procedimiento("triage", {
  clave: "triage-whatsapp",
  titulo: "Atender un mensaje de WhatsApp que el asistente escaló",
  area: "agenda",
  cuando: "El asistente detectó síntomas, una queja, un precio o convenio no autorizado, o no tuvo certeza de qué pide el contacto.",
  pasos: "1) Lee el resumen de la tarea. 2) Revisa el chat en WhatsApp. 3) Si son síntomas, sigue el protocolo de alarma. 4) Responde tú al contacto y deja su estado en el caso.",
  fuente: "Tareas del dashboard (origen WhatsApp).",
  responsable: equipo.agenda.id,
  respaldo: equipo.seguimiento.id,
  escalamiento: "operativo",
});
await procedimiento("incidencia", {
  titulo: "Corregir un dato equivocado o una falla del sistema",
  area: "datos",
  cuando: "Un dato del dashboard está mal o algo del sistema no funciona.",
  pasos: "1) Anota qué pantalla, qué folio y qué esperabas ver. 2) Reporta la incidencia a datos. 3) Si bloquea la atención de un paciente, escala como operativo.",
  fuente: "Dashboard de Operación.",
  responsable: equipo.datos.id,
  respaldo: equipo.control.id,
  escalamiento: "operativo",
});

// ── POS sintético (verdad operativa, prueba 44) ────────────────────────────
// Como el POS: cada venta y caja se crea publicada, y Strapi 5 guarda dos filas
// (borrador y publicada). Hoy: 2 ventas válidas ($100 + $250), 1 cancelada
// ($999) y la caja abierta. Al doble saldría 4 ventas y $700.
const farmaciaVerdad = await strapi.documents("api::pharmacy.pharmacy").create({ data: { nombre: "Farmacia Sintética Verdad", clave: "farmacia-sintetica-verdad", estado: "activo" } });
const ahoraPos = new Date();
for (const [total, estado] of [[100, "completada"], [250, "completada"], [999, "cancelada"]]) {
  await strapi.documents("api::venta-pos.venta-pos").create({ data: { fecha: ahoraPos.toISOString(), total, subtotal: total, iva: 0, metodoPago: "efectivo", estado, operador: "Cajero sintético", pharmacies: [farmaciaVerdad.documentId] }, status: "published" });
}
await strapi.documents("api::caja-pos.caja-pos").create({ data: { fecha: ahoraPos.toISOString(), fondoInicial: 500, estado: "Abierta", operador: "Cajero sintético", pharmacy: farmaciaVerdad.documentId }, status: "published" });
const filasVentas = await strapi.db.query("api::venta-pos.venta-pos").count({ where: { pharmacies: { documentId: farmaciaVerdad.documentId } } });
const pos = { farmacia: "Farmacia Sintética Verdad", farmaciaId: farmaciaVerdad.documentId, filasVentas };

// ── Doctor por activar con el correo sin confirmar (prueba 49) ─────────────────
// Ficha publicada sin cuenta y una cuenta registrada que no abrió su correo de confirmación.
const doctorE = await publicado("api::doctor.doctor", { doctorName: "Dra. Sintética E", slug: "dra-sintetica-e" });
const rolCliente = await strapi.db.query("plugin::users-permissions.role").findOne({ where: { type: "authenticated" } });
const sinConfirmar = await strapi.plugin("users-permissions").service("user").add({
  username: "drsinconfirmar",
  email: "drsinconfirmar@prueba.invalid",
  password: semilla.contrasena,
  provider: "local",
  confirmed: false,
  blocked: false,
  role: rolCliente.id,
});
const porActivar = { doctor: doctorE, email: "drsinconfirmar@prueba.invalid", id: sinConfirmar.id, documentId: sinConfirmar.documentId };

// ── Paquete de cirugía: hernia de disco lumbar (prueba 51, 26-dic-2026) ───
// Hospitales con los nombres de la plantilla para que se liguen solos; formatos sin autorizar
// (EMA tiene los dos declarados pero sin archivo: «Falta formato»). Todo sintético.
const hospPaquete = {
  star: await publicado("api::hospital.hospital", { hospitalName: "Star Médica", slug: "star-medica-prueba" }),
  ema: await publicado("api::hospital.hospital", {
    hospitalName: "Hospital EMA",
    slug: "hospital-ema-prueba",
    formatos: [
      { clave: "nota_posquirurgica", nombre: "Nota posquirúrgica", codigo: "F-CIR-GM-006", archivo: null, autorizado: false },
      { clave: "indicaciones_medicas", nombre: "Indicaciones médicas", codigo: null, archivo: null, autorizado: false },
    ],
  }),
  ume: await publicado("api::hospital.hospital", { hospitalName: "UME", slug: "ume-prueba" }),
};
const neuro = await publicado("api::service.service", { serviceName: "Neurocirugía (prueba)", slug: "neurocirugia-prueba" });
const herniaLumbar = await publicado("api::medical-service.medical-service", { name: "Columna lumbar (prueba)", slug: "cirugia-de-hernias-lumbares", type: "procedure", specialty: neuro });
await strapi.documents("api::medical-service.medical-service").update({ documentId: herniaLumbar, data: { hospitals: [hospPaquete.star, hospPaquete.ema] } });
await strapi.documents("api::medical-service.medical-service").publish({ documentId: herniaLumbar });
const rateLumbarA = await strapi.documents("api::service-rate.service-rate").create({
  data: { medical_service: herniaLumbar, doctor: doctorA, price: 149999, package_label: "1 Nivel · Sin instrumentación", items: [{ text: "Paciente Star Médica" }, { text: "Honorarios del cirujano" }], noIncluye: [{ text: "Estudios preoperatorios" }] },
});
const rateLumbarLymbika = await strapi.documents("api::service-rate.service-rate").create({
  data: { medical_service: herniaLumbar, price: 149999, package_label: "1 Nivel · Sin instrumentación", items: [{ text: "Hospital" }] },
});
// Caso de 45 años, operado por el doctor A en Star Médica con su paquete publicado.
const casoPaquete = await caso("P51", { doctor: "A", estado: "in_assessment", surgeryIndicated: "yes", medical_service: herniaLumbar, hospital: undefined, paqueteCirugia: rateLumbarA.documentId, fechaNacimiento: "1981-06-10" });
await strapi.documents("api::case.case").update({ documentId: casoPaquete, data: { hospital: hospPaquete.ema } });
// Precio del mismo procedimiento de otro cirujano (doctor B): no se puede ligar a un caso del doctor A.
const rateLumbarB = await strapi.documents("api::service-rate.service-rate").create({
  data: { medical_service: herniaLumbar, doctor: doctorB, price: 159999, package_label: "Paquete sintético B", items: [{ text: "Paciente UME" }] },
});
const paquete = { caso: casoPaquete, hospitales: hospPaquete, servicio: herniaLumbar, rateA: rateLumbarA.documentId, rateLymbika: rateLumbarLymbika.documentId, rateB: rateLumbarB.documentId, doctorC };

// ── Agente proactivo del médico (prueba 52, 28-dic-2026) ─────────────────────
// Paciente que refirió el doctor B y que coordinación pasó con el doctor A; fue a su valoración ayer.
// El médico no puede cambiar `selected_doctor` (lo hace coordinación en el admin): por eso va en la semilla.
const referidoB = await strapi.documents("api::case.case").create({
  data: { ...base, caseNumber: "LYM-TEST-R52", fullName: "Paciente Sintético Referido", estado: "in_assessment", selected_doctor: doctorA, doctorReferente: doctorB, citaConsulta: instante(d(-1)), nextAction: null, nextActionDue: null },
});
const proactivo = { referidoB: referidoB.documentId };

// ── Dirección que también atiende (prueba 57, 28-dic-2026) ────────────────────
// Solo la ficha y un caso suyo: la cuenta la crea y la sube a dirección la propia prueba 57, para que
// las pruebas que cuentan a dirección (27, 30, 33) no vean a una persona de más.
const doctorDir = await publicado("api::doctor.doctor", { doctorName: "Dr. Zacarías Director Sintético", slug: "dr-zacarias-director-sintetico" });
const casoDir = await strapi.documents("api::case.case").create({
  data: { ...base, caseNumber: "LYM-TEST-D57", fullName: "Paciente Sintético del Director", estado: "in_assessment", selected_doctor: doctorDir, nextAction: "Valorar", nextActionDue: d(2) },
});
const vistaMedico = { doctor: doctorDir, caso: casoDir.documentId };

// ── Ficha que solo dice la cédula, con servicio de neurocirugía (prueba 60, caso Guinto) ──────
// Solo la ficha: la cuenta la crea y la activa la propia prueba 60.
const perfilCedula = {
  doctor: await publicado("api::doctor.doctor", { doctorName: "Dr. Neuro Cédula Sintético", slug: "dr-neuro-cedula-sintetico", credentials: "Cédula de especialidad 1234567", services: [neuro] }),
};

// ── Médico general en una farmacia de Lymbika (prueba 63, 30-dic-2026) ────────
// Consulta de $70 y aplicación de inyección de $50 en su farmacia; la caja de hoy tiene 3 consultas
// (2 en efectivo, 1 con tarjeta), una cancelada y 1 inyección a su nombre. Todo sintético.
const doctorGeneral = await publicado("api::doctor.doctor", { doctorName: "Dr. General Sintético", slug: "dr-general-sintetico", credentials: "Medicina general", services: [medicinaGeneral] });
const rolEsp = await strapi.db.query("plugin::users-permissions.role").findOne({ where: { type: "especialista-prueba" } });
const cuentaGeneral = await persona("medicogeneral", "General", {});
await strapi.db.query(U).update({ where: { id: cuentaGeneral.id }, data: { doctor: (await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctorGeneral, publishedAt: null } })).id, role: rolEsp.id } });
const servConsulta = await publicado("api::medical-service.medical-service", { name: "Consulta general (prueba)", slug: "consulta-general-prueba", type: "consultation", specialty: medicinaGeneral });
const servInyeccion = await publicado("api::medical-service.medical-service", { name: "Inyección", slug: "inyeccion-prueba", type: "procedure", specialty: medicinaGeneral });
const rateConsulta = await strapi.documents("api::service-rate.service-rate").create({ data: { medical_service: servConsulta, doctor: doctorGeneral, price: 70 } });
const rateInyeccion = await strapi.documents("api::service-rate.service-rate").create({ data: { medical_service: servInyeccion, doctor: doctorGeneral, price: 50 } });
const farmaciaGeneral = await strapi.documents("api::pharmacy.pharmacy").create({ data: { nombre: "R+C Farma Sintética", clave: "rc-farma-sintetica", estado: "activo", consultas: [rateConsulta.documentId, rateInyeccion.documentId] } });
await strapi.documents("api::agenda-cita.agenda-cita").create({
  data: { doctor: doctorGeneral, enLinea: false, enPerfil: false, zona: "America/Ciudad_Juarez", duracionMin: 20, horario: ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"].map((dia) => ({ dia, inicio: "00:00:00", fin: "23:59:00" })) },
});
for (const [tarifa, precio, metodoPago, estado] of [[rateConsulta, 70, "efectivo", "completada"], [rateConsulta, 70, "efectivo", "completada"], [rateConsulta, 70, "tarjeta", "completada"], [rateConsulta, 70, "efectivo", "cancelada"], [rateInyeccion, 50, "efectivo", "completada"]]) {
  await strapi.documents("api::venta-pos.venta-pos").create({
    data: { fecha: new Date().toISOString(), total: precio, subtotal: precio, iva: 0, metodoPago, estado, operador: "Cajero sintético", pharmacies: [farmaciaGeneral.documentId], venta: [{ type: "service", productName: "Servicio sintético", quantity: 1, unitPrice: precio, totalLine: precio, service_rate: tarifa.documentId }] },
    status: "published",
  });
}
const medicoGeneral = { ...cuentaGeneral, doctor: doctorGeneral, farmacia: farmaciaGeneral.documentId, tarifa: rateConsulta.documentId };

semilla.fase2 = { hoy, equipo, casos, tareas, hospitales, laboratorio, procedimientos, catalogo, agendas, doctorC, pos, paquete, porActivar, proactivo, vistaMedico, perfilCedula, medicoGeneral };
fs.writeFileSync(archivoSemilla, JSON.stringify(semilla, null, 2));
console.log(`[sembrar-fase2] listo: ${Object.keys(equipo).length} personas, ${Object.keys(casos).length} casos, ${Object.keys(tareas).length} tareas, 3 estudios, ${Object.keys(procedimientos).length} procedimientos (hoy ${hoy}).`);
await strapi.destroy();
process.exit(0);
