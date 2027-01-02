/** Dónde consulta el médico: lo que pone dirección (punto, tarifa, acuerdo) y lo que él guardó. */
import type { DoctorAsignado } from "../../case/utils/alcance";
import { esZona } from "../../cita/utils/agendador";
import { acuerdoDe, normalizarAcuerdos } from "../../operacion/utils/acuerdos";
import { leerAjustes } from "../../operacion/utils/ajustes";
import { leerPuntos } from "../../operacion/utils/puntos";
import { comisionDe, ganaDe, limpiarHorario, PROCEDIMIENTOS_INICIALES, type Lugar } from "./cuenta";

export const LUGAR = "api::cuenta-medico.lugar-medico" as any;
const ID = /^[a-z0-9]{20,32}$/;
export type Medico = { userId: number; doctor: DoctorAsignado };

/** Lugares de Lymbika (los pone dirección: punto o tarifa en la farmacia) y los suyos. */
export async function lugaresDe(a: Medico): Promise<Lugar[]> {
  const [guardados, ajustes, agenda, tarifas] = await Promise.all([
    strapi.db.query(LUGAR).findMany({ where: { autor: { id: a.userId } }, orderBy: { id: "asc" }, limit: 60 }) as Promise<any[]>,
    leerAjustes(strapi) as Promise<any>,
    strapi.db.query("api::agenda-cita.agenda-cita").findOne({ where: { doctor: { documentId: a.doctor.documentId } }, populate: { horario: true } }) as Promise<any>,
    strapi.db.query("api::service-rate.service-rate").findMany({
      where: { doctor: { documentId: a.doctor.documentId } },
      select: ["id", "documentId", "price", "package_label", "tituloTarjeta", "publishedAt"],
      populate: { medical_service: { select: ["name", "type"] }, pharmacies: { select: ["documentId"] } },
      limit: 200,
    }) as Promise<any[]>,
  ]);
  const zona = esZona(agenda?.zona) ? agenda.zona : "America/Ciudad_Juarez";
  const ids = new Set<string>([
    ...leerPuntos(ajustes?.puntos).filter((p) => p.doctores.includes(a.doctor.documentId)).flatMap((p) => p.farmacias),
    ...tarifas.flatMap((t) => (t.pharmacies ?? []).map((f: any) => f.documentId)),
  ]);
  const farmacias: any[] = ids.size ? await strapi.db.query("api::pharmacy.pharmacy").findMany({ where: { documentId: { $in: [...ids] }, estado: "activo" }, select: ["documentId", "nombre"] }) : [];
  const acuerdos = normalizarAcuerdos(ajustes?.acuerdos);
  const acuerdo = acuerdoDe(acuerdos, a.doctor.documentId, a.doctor.doctorName);

  const lymbika = [...new Map(farmacias.map((f) => [f.documentId, f])).values()].map((f): Lugar => {
    const clave = `lymbika:${f.documentId}`;
    const suyo = guardados.find((g) => g.clave === clave);
    const aqui = [...new Map(tarifas.filter((t) => (t.pharmacies ?? []).some((x: any) => x.documentId === f.documentId)).sort((x, y) => Number(Boolean(x.publishedAt)) - Number(Boolean(y.publishedAt))).map((t) => [t.documentId, t])).values()];
    const consultas = aqui.filter((t) => t.medical_service?.type !== "procedure" && t.medical_service?.type !== "study");
    // Con dos tarifas de consulta no se adivina cuál: se elige al cobrar.
    const tarifa = consultas.length === 1 ? consultas[0] : null;
    const precio = tarifa?.price == null ? null : Number(tarifa.price);
    const comision = cuotaAqui(acuerdos, acuerdo, f.nombre, "cuotaConsulta");
    const deTarifa = aqui.filter((t) => t.medical_service?.type === "procedure").map((t) => ({ nombre: String(t.tituloTarjeta || t.medical_service?.name || t.package_label || "Procedimiento").slice(0, 60), precio: t.price == null ? null : Number(t.price) }));
    const propios = (Array.isArray(suyo?.procedimientos) ? suyo.procedimientos : PROCEDIMIENTOS_INICIALES).filter((p: any) => !deTarifa.some((t) => t.nombre.toLowerCase() === String(p.nombre).toLowerCase()));
    return {
      clave, tipo: "lymbika", nombre: f.nombre, zona,
      // La agenda en línea no dice en qué farmacia: solo se usa cuando tiene una.
      horario: farmacias.length === 1 ? limpiarHorario(agenda?.horario) : limpiarHorario(suyo?.horario),
      precio, comision, comisionTipo: "fijo", comisionValor: comision, gana: ganaDe(precio, comision),
      procedimientos: [...deTarifa, ...propios.map((p: any) => ({ nombre: p.nombre, precio: null }))],
      farmacia: f.documentId, tarifa: tarifa?.documentId ?? null,
    };
  });
  const propios = guardados.filter((g) => g.activo !== false && g.tipo !== "lymbika").map((g) => aLugar(g, zona));
  if (!propios.some((l) => l.tipo === "privada")) propios.push(aLugar({ clave: "privada", tipo: "privada", nombre: "Consulta privada", comisionTipo: "fijo", comisionValor: 0 }, zona));
  return [...lymbika, ...propios.filter((l) => l.tipo === "ajeno"), ...propios.filter((l) => l.tipo === "privada")];
}

/**
 * Cuota de Lymbika en esta farmacia. El acuerdo general es del Consultorio 631 (`acuerdos.farmacia`):
 * en otra farmacia solo vale el acuerdo propio del médico; sin él, falta capturarlo.
 */
export function cuotaAqui(acuerdos: { farmacia: string }, acuerdo: ReturnType<typeof acuerdoDe>, farmacia: string, cual: "cuotaConsulta" | "cuotaProcedimiento") {
  const igual = farmacia.trim().toLowerCase() === acuerdos.farmacia.trim().toLowerCase();
  return acuerdo.propio || igual ? acuerdo[cual] : null;
}

function aLugar(g: any, zona: string): Lugar {
  const precio = g.precio == null ? null : Number(g.precio);
  const valor = g.comisionValor == null ? null : Number(g.comisionValor);
  const tipo = g.comisionTipo === "fijo" ? "fijo" : "porcentaje";
  const comision = comisionDe(precio, tipo, valor);
  return {
    clave: g.clave, tipo: g.tipo, nombre: g.nombre || "Consulta privada", zona, horario: limpiarHorario(g.horario), precio, comision, comisionTipo: tipo, comisionValor: valor, gana: ganaDe(precio, comision),
    procedimientos: Array.isArray(g.procedimientos) ? g.procedimientos : PROCEDIMIENTOS_INICIALES, farmacia: null, tarifa: null,
  };
}

/** Farmacias de Lymbika donde este médico consulta: la hoja solo puede quedar en una de ellas. */
export async function lugarDeConsulta(userId: number, doctor: Medico["doctor"], farmacia: unknown): Promise<{ farmacia: string; tarifa: string | null } | null> {
  if (typeof farmacia !== "string" || !ID.test(farmacia)) return null;
  const l = (await lugaresDe({ userId, doctor })).find((x) => x.farmacia === farmacia);
  return l ? { farmacia, tarifa: l.tarifa } : null;
}
