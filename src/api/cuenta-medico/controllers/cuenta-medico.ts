/**
 * Cuenta personal del médico general (30-dic-2026, pedido de un médico de R+C que se hizo su propia
 * app). Dónde consulta, cuánto lleva y cuánto gana.
 *
 * Privado: todo se filtra por la cuenta que entra (`autor`), sin excepción para dirección, y no lo
 * lee ningún reporte. Quien asiste al médico tampoco entra. No escribe en el POS ni en la caja: de
 * ahí solo lee, y solo las líneas con la tarifa de este médico.
 */
import { doctorDelUsuario, esDoctor, FORMATO_OPKEY } from "../../case/utils/alcance";
import { sumarDias } from "../../case/utils/fechas";
import { enFila } from "../../cita/utils/limites";
import { SIN_EJEMPLO } from "../../consulta/utils/primera-vez";
import { acuerdoDe, normalizarAcuerdos } from "../../operacion/utils/acuerdos";
import { leerAjustes } from "../../operacion/utils/ajustes";
import { leerCobrosDeMedico } from "../../operacion/utils/metricas-pos";
import { cuotaAqui, lugaresDe, LUGAR } from "../utils/lugares";
import { comisionDe, limpiarHorario, limpiarProcedimientos, monto, reloj, renglones, tocaAhora, totales, type Cobro, type Movimiento, type TipoLugar } from "../utils/cuenta";

const MOVIMIENTO = "api::cuenta-medico.movimiento-medico" as any;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9]{20,32}$/;
const CLAVE = /^(privada|ajeno:[a-z0-9-]{8,40}|lymbika:[a-z0-9]{20,32})$/;
const MAX_DIAS = 366;
const tipoDe = (clave: string) => clave.split(":")[0] as TipoLugar;

async function medico(ctx: any) {
  const user = ctx.state.user;
  if (!user) {
    ctx.unauthorized();
    return null;
  }
  const doctor = await doctorDelUsuario(strapi, user.id);
  if (!esDoctor(doctor)) {
    ctx.forbidden("Esta cuenta es personal: solo la ve el médico.");
    return null;
  }
  return { userId: user.id as number, doctor: doctor! };
}
type Medico = NonNullable<Awaited<ReturnType<typeof medico>>>;

const aMovimiento = (m: any) => ({
  opKey: m.opKey, tipo: m.tipo, lugar: m.lugar, lugarNombre: m.lugarNombre ?? null, nombre: m.nombre ?? null,
  precio: m.precio == null ? null : Number(m.precio), comision: m.comision == null ? null : Number(m.comision),
  metodo: m.metodo ?? "efectivo", dia: String(m.dia).slice(0, 10), fecha: m.fecha, consulta: m.consulta ?? null,
});

export default {
  /** GET /cuenta-medico?desde&hasta — lugares, el que toca ahora, hoy y el periodo por día y lugar. */
  async ver(ctx: any) {
    const a = await medico(ctx);
    if (!a) return;
    const ahora = new Date();
    const lugares = await lugaresDe(a);
    const zona = lugares[0]?.zona ?? "America/Ciudad_Juarez";
    const hoy = reloj(ahora, zona).dia;
    const q = ctx.query ?? {};
    const hasta = FECHA.test(String(q.hasta ?? "")) && String(q.hasta) < hoy ? String(q.hasta) : hoy;
    let desde = FECHA.test(String(q.desde ?? "")) && String(q.desde) <= hasta ? String(q.desde) : hasta;
    if (desde < sumarDias(hasta, -MAX_DIAS)) desde = sumarDias(hasta, -MAX_DIAS);
    // Un día de margen por la zona horaria; luego se filtra por el día local.
    const isoDesde = `${sumarDias(desde, -1)}T00:00:00.000Z`;
    const isoHasta = `${sumarDias(hasta, 2)}T00:00:00.000Z`;
    const dentro = (dia: string) => dia >= desde && dia <= hasta;
    const diaDe = (f: string | Date) => reloj(new Date(f), zona).dia;
    const [movs, consultas, cobrosPos, ajustes] = await Promise.all([
      strapi.db.query(MOVIMIENTO).findMany({ where: { autor: { id: a.userId }, anulado: { $ne: true }, dia: { $gte: desde, $lte: hasta } }, orderBy: { id: "asc" }, limit: 20000 }) as Promise<any[]>,
      strapi.db.query("api::consulta.consulta").findMany({
        where: { $and: [SIN_EJEMPLO, { doctor: { documentId: a.doctor.documentId } }, { fecha: { $gte: isoDesde, $lt: isoHasta } }] },
        select: ["id", "fecha", "estado", "pacienteNombre", "diagnostico", "pedidoEstado"],
        populate: { farmacia: { select: ["documentId"] } },
        limit: 20000,
      }) as Promise<any[]>,
      lugares.some((l) => l.tipo === "lymbika") ? leerCobrosDeMedico(strapi, a.doctor.documentId, isoDesde, isoHasta) : Promise.resolve([]),
      leerAjustes(strapi) as Promise<any>,
    ]);
    const acuerdos = normalizarAcuerdos(ajustes?.acuerdos);
    const acuerdo = acuerdoDe(acuerdos, a.doctor.documentId, a.doctor.doctorName);
    const cobros: Cobro[] = cobrosPos.map((c) => {
      const tipo = c.servicioTipo === "procedure" ? ("procedimiento" as const) : ("consulta" as const);
      const cuota = cuotaAqui(acuerdos, acuerdo, c.farmacia, tipo === "consulta" ? "cuotaConsulta" : "cuotaProcedimiento");
      return { farmacia: c.farmaciaId ?? "", dia: diaDe(c.fecha), tipo, cantidad: c.cantidad, total: c.total, metodo: c.metodoPago, cuota: cuota == null ? null : cuota * c.cantidad };
    });
    const movimientos = movs.map(aMovimiento);
    const rs = renglones({
      lugares,
      movimientos: movimientos as Movimiento[],
      // Una hoja en blanco no es una consulta: cuenta al terminarla o al escribir algo.
      consultas: consultas.filter((c) => c.estado === "cerrada" || c.pacienteNombre?.trim() || c.diagnostico?.trim() || c.pedidoEstado !== "sin_pedido").map((c) => ({ lugar: c.farmacia?.documentId ?? null, dia: diaDe(c.fecha) })).filter((c) => dentro(c.dia)),
      cobros: cobros.filter((c) => dentro(c.dia)),
    });
    ctx.set("Cache-Control", "private, no-store");
    ctx.body = {
      data: {
        // Para guardar en su navegador lo que falte por mandar, separado por cuenta.
        usuario: a.userId,
        hoy, desde, hasta, lugares, tocaAhora: tocaAhora(lugares, ahora), renglones: rs, total: totales(rs),
        movimientosHoy: movimientos.filter((m) => m.dia === hoy).slice(-300),
      },
    };
  },

  /** PUT /cuenta-medico/lugares/:clave — sus lugares. En uno de Lymbika solo su lista de procedimientos. */
  async guardarLugar(ctx: any) {
    const a = await medico(ctx);
    if (!a) return;
    const clave = String(ctx.params.clave ?? "");
    if (!CLAVE.test(clave)) return ctx.badRequest("Lugar no válido.");
    const b = ctx.request.body?.data ?? {};
    const tipo = tipoDe(clave);
    const datos: any = { autor: a.userId, clave, tipo, activo: b.activo !== false };
    const procs = limpiarProcedimientos(b.procedimientos, tipo !== "lymbika");
    if ("error" in procs) return ctx.badRequest(procs.error);
    if ("procedimientos" in b) datos.procedimientos = procs;
    if (tipo === "lymbika") {
      if (!(await lugaresDe(a)).some((l) => l.clave === clave)) return ctx.notFound("Ese lugar no es tuyo.");
      if ("precio" in b || "comisionValor" in b) return ctx.badRequest("El precio y la comisión de este lugar los define dirección.");
      datos.activo = true;
    } else {
      const nombre = String(b.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
      if (!nombre) return ctx.badRequest("Ponle nombre al lugar.");
      const precio = monto(b.precio);
      const valor = monto(b.comisionValor, b.comisionTipo === "fijo" ? 100_000 : 100);
      if (precio === undefined) return ctx.badRequest("El precio no es válido.");
      if (valor === undefined) return ctx.badRequest(b.comisionTipo === "fijo" ? "La comisión no es válida." : "La comisión va de 0 a 100 %.");
      Object.assign(datos, { nombre, precio, comisionTipo: b.comisionTipo === "fijo" ? "fijo" : "porcentaje", comisionValor: valor, horario: limpiarHorario(b.horario) });
    }
    await enFila(`cuenta:${a.userId}`, async () => {
      const ya = await strapi.db.query(LUGAR).findOne({ where: { autor: { id: a.userId }, clave } });
      if (ya) await strapi.documents(LUGAR).update({ documentId: ya.documentId, data: datos });
      else await strapi.documents(LUGAR).create({ data: datos });
    });
    ctx.body = { data: { lugares: await lugaresDe(a) } };
  },

  /**
   * POST /cuenta-medico/movimientos — suma uno. `opKey` lo pone la pantalla y se repite en cada
   * reintento: doble toque o mala conexión no lo cuentan dos veces. Los montos salen del lugar;
   * solo la consulta privada trae su precio. Nunca crea una venta ni un cobro.
   */
  async contar(ctx: any) {
    const a = await medico(ctx);
    if (!a) return;
    const b = ctx.request.body?.data ?? {};
    const clave = String(b.lugar ?? "");
    if (typeof b.opKey !== "string" || !FORMATO_OPKEY.test(b.opKey) || b.opKey.length > 60) return ctx.badRequest("Falta la clave del conteo.");
    if (!CLAVE.test(clave) || !["consulta", "procedimiento"].includes(b.tipo)) return ctx.badRequest("Conteo no válido.");
    const opKey = `${a.userId}:${b.opKey}`;
    await enFila(`cuenta:${a.userId}`, async () => {
      const previo = await strapi.db.query(MOVIMIENTO).findOne({ where: { opKey } });
      if (previo) {
        ctx.body = { data: { ...aMovimiento(previo), repetido: true } };
        return;
      }
      const lugar = (await lugaresDe(a)).find((l) => l.clave === clave);
      if (!lugar) return ctx.notFound("Ese lugar no es tuyo.");
      if (lugar.tipo === "lymbika" && b.tipo === "consulta") return ctx.badRequest("Aquí las consultas salen del consultorio; no se cuentan aparte.");
      const nombre = String(b.nombre ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      const proc = b.tipo === "procedimiento" ? lugar.procedimientos.find((p) => p.nombre.toLowerCase() === nombre.toLowerCase()) : null;
      if (b.tipo === "procedimiento" && !proc) return ctx.badRequest("Ese procedimiento no está en tu lista.");
      const libre = b.tipo === "consulta" && lugar.tipo === "privada" && b.precio != null ? monto(b.precio) : null;
      if (libre === undefined) return ctx.badRequest("El precio no es válido.");
      const precio = lugar.tipo === "lymbika" ? null : proc ? proc.precio : (libre ?? lugar.precio);
      // Reintento tardío: cuenta el día en que lo tocó, no el día en que llegó (máx. 3 días).
      const ahora = Date.now();
      const en = Date.parse(String(b.fecha ?? ""));
      const fecha = new Date(Number.isFinite(en) && en <= ahora + 60_000 && en > ahora - 3 * 86_400_000 ? Math.min(en, ahora) : ahora);
      const minutos = Number.isInteger(b.minutos) && b.minutos >= 0 && b.minutos <= 600 ? b.minutos : null;
      const m = await strapi.documents(MOVIMIENTO).create({
        data: {
          autor: a.userId, opKey, tipo: b.tipo, lugar: clave, lugarNombre: lugar.nombre, nombre: proc?.nombre ?? null, precio,
          comision: lugar.tipo === "lymbika" ? null : comisionDe(precio, lugar.comisionTipo, lugar.comisionValor),
          metodo: b.metodo === "tarjeta" ? "tarjeta" : "efectivo", fecha: fecha.toISOString(), dia: reloj(fecha, lugar.zona).dia, minutos,
          // Liga a la consulta abierta solo en Lymbika: en un lugar ajeno no hay consulta con paciente.
          consulta: lugar.tipo === "lymbika" ? await consultaPropia(a, b.consulta) : null,
        } as any,
      });
      ctx.body = { data: aMovimiento(m) };
    });
  },

  /** POST /cuenta-medico/movimientos/anular {opKey} — deshacer. Repetirlo no cambia nada. */
  async anular(ctx: any) {
    const a = await medico(ctx);
    if (!a) return;
    const k = String(ctx.request.body?.data?.opKey ?? "");
    const opKey = k.startsWith(`${a.userId}:`) ? k : `${a.userId}:${k}`;
    await enFila(`cuenta:${a.userId}`, async () => {
      const m = await strapi.db.query(MOVIMIENTO).findOne({ where: { opKey, autor: { id: a.userId } } });
      if (!m) return ctx.notFound("Ese conteo no existe.");
      if (!m.anulado) await strapi.documents(MOVIMIENTO).update({ documentId: m.documentId, data: { anulado: true } as any });
      ctx.body = { data: { opKey, anulado: true } };
    });
  },
};

async function consultaPropia(a: Medico, id: unknown): Promise<string | null> {
  if (typeof id !== "string" || !ID.test(id)) return null;
  const c = await strapi.db.query("api::consulta.consulta").findOne({ where: { documentId: id, doctor: { documentId: a.doctor.documentId } }, select: ["documentId"] });
  return c?.documentId ?? null;
}
