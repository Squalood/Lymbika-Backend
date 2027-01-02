/**
 * Verdad operativa del POS (21-dic-2026, P0). «¿Cómo nos fue hoy?» dio
 * $16,849 y 82 operaciones; el real era la mitad.
 *
 * Causa: `venta-pos`, `caja-pos`, `devolucion-pos` y `compra-pos` tienen
 * draft & publish. En Strapi 5 cada documento publicado vive en DOS filas (la
 * versión borrador y la publicada, mismo `documentId`), y `strapi.db.query`
 * devuelve las dos. Panorama, revisión de farmacias, puntos y cortes leían con
 * `db.query` sin filtrar: todo salía al doble. No es «dividir entre dos»: un
 * documento que solo existe como borrador (p. ej. creado con status=draft) es
 * una sola fila, y uno con borrador editado tiene dos filas distintas.
 *
 * Regla única (aquí y solo aquí): una fila por `documentId`, la publicada si
 * existe; si no, la del borrador. Toda lectura de operación sobre esas
 * colecciones pasa por `unaPorDocumento` (o por los lectores de abajo).
 *
 * Además, cada cifra de ventas sale con su evidencia: fuente, periodo, método,
 * registros, duplicados descartados, canceladas, devoluciones y un estado:
 *   VERIFICADO     todas las cajas del día cerradas y sin diferencias;
 *   PROVISIONAL    el día sigue abierto (hay caja abierta hoy);
 *   INCOMPLETO     quedó una caja sin corte o hay farmacias activas sin dato;
 *   INCONSISTENTE  un corte con diferencia, o ventas sin caja abierta ese día;
 *   SIN_INFORMACION no hay registros del POS: no es $0.
 * El modelo interpreta estas cifras; nunca las recalcula.
 */
import { diaLocal } from "../../case/utils/fechas";

export const ESTADOS_METRICA = ["VERIFICADO", "PROVISIONAL", "INCOMPLETO", "INCONSISTENTE", "SIN_INFORMACION"] as const;
export type EstadoMetrica = (typeof ESTADOS_METRICA)[number];

/** Diferencia de corte que ya se señala (igual que la revisión de farmacias). */
export const DIFERENCIA_CORTE = 50;

// ── Una fila por documento ──────────────────────────────────────────────────

type ConVersion = { id?: number; documentId?: string | null; publishedAt?: unknown };

/**
 * Una fila por `documentId`: la publicada si existe; si no, el borrador. Entre
 * dos filas del mismo estado (no debería pasar), la de id mayor. Filas sin
 * documentId se quedan tal cual (no hay con qué agruparlas).
 */
export function unaPorDocumento<T extends ConVersion>(filas: T[]): { filas: T[]; descartadas: number } {
  const porDoc = new Map<string, T>();
  const sueltas: T[] = [];
  for (const f of filas) {
    if (!f.documentId) {
      sueltas.push(f);
      continue;
    }
    const ya = porDoc.get(f.documentId);
    if (!ya) {
      porDoc.set(f.documentId, f);
      continue;
    }
    const pubF = f.publishedAt != null;
    const pubYa = ya.publishedAt != null;
    if ((pubF && !pubYa) || (pubF === pubYa && (f.id ?? 0) > (ya.id ?? 0))) porDoc.set(f.documentId, f);
  }
  const unicas = [...porDoc.values(), ...sueltas];
  return { filas: unicas, descartadas: filas.length - unicas.length };
}

/** Campos que hacen falta para `unaPorDocumento` en cada lectura con `select`. */
export const CAMPOS_VERSION = ["documentId", "publishedAt"];

// ── Lectores ────────────────────────────────────────────────────────────────

export type VentaPOS = {
  documentId: string | null;
  fecha: string;
  total: number;
  estado: string;
  operador: string | null;
  farmacia: string;
  farmaciaId: string | null;
  metodoPago: string | null;
};
export type DevolucionPOS = { documentId: string | null; fecha: string; monto: number; estado: string; farmacia: string; farmaciaId: string | null };
export type Calidad = { filasLeidas: number; duplicadasDescartadas: number };

const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? 0 : Number(v));
const iso = (v: unknown) => new Date(v as any).toISOString();

/** Ventas desde `desdeIso` (una por documento). `where` extra opcional (p. ej. por farmacia). */
export async function leerVentasPOS(strapi: any, desdeIso: string, where: Record<string, unknown> = {}): Promise<{ ventas: VentaPOS[]; calidad: Calidad }> {
  const filas = await strapi.db.query("api::venta-pos.venta-pos").findMany({
    where: { fecha: { $gte: desdeIso }, ...where },
    select: ["id", ...CAMPOS_VERSION, "fecha", "total", "estado", "operador", "metodoPago"],
    populate: { pharmacies: { select: ["documentId", "nombre"] } },
    limit: 50000,
  });
  const { filas: unicas, descartadas } = unaPorDocumento<any>(filas);
  return {
    ventas: unicas.map((v: any) => ({
      documentId: v.documentId ?? null,
      fecha: iso(v.fecha),
      total: num(v.total),
      estado: String(v.estado ?? "completada"),
      operador: v.operador ?? null,
      farmacia: v.pharmacies?.[0]?.nombre ?? "Sin farmacia",
      farmaciaId: v.pharmacies?.[0]?.documentId ?? null,
      metodoPago: v.metodoPago ?? null,
    })),
    calidad: { filasLeidas: filas.length, duplicadasDescartadas: descartadas },
  };
}

/** Devoluciones desde `desdeIso` (una por documento). */
export async function leerDevolucionesPOS(strapi: any, desdeIso: string): Promise<{ devoluciones: DevolucionPOS[]; calidad: Calidad }> {
  const filas = await strapi.db
    .query("api::devolucion-pos.devolucion-pos")
    .findMany({
      where: { fecha: { $gte: desdeIso } },
      select: ["id", ...CAMPOS_VERSION, "fecha", "montoReembolso", "estado"],
      populate: { pharmacies: { select: ["documentId", "nombre"] } },
      limit: 20000,
    })
    .catch(() => []);
  const { filas: unicas, descartadas } = unaPorDocumento<any>(filas);
  return {
    devoluciones: unicas.map((d: any) => ({
      documentId: d.documentId ?? null,
      fecha: iso(d.fecha),
      monto: num(d.montoReembolso),
      estado: String(d.estado ?? "Completada"),
      farmacia: d.pharmacies?.[0]?.nombre ?? "Sin farmacia",
      farmaciaId: d.pharmacies?.[0]?.documentId ?? null,
    })),
    calidad: { filasLeidas: filas.length, duplicadasDescartadas: descartadas },
  };
}

/** Cajas desde `desdeIso` (una por documento), filas completas con su farmacia. */
export async function leerCajasPOS(strapi: any, desdeIso: string, where: Record<string, unknown> = {}): Promise<{ cajas: any[]; calidad: Calidad }> {
  const filas = await strapi.db.query("api::caja-pos.caja-pos").findMany({
    where: { fecha: { $gte: desdeIso }, ...where },
    populate: { pharmacy: { select: ["documentId", "nombre"] } },
    orderBy: [{ fecha: "desc" }],
    limit: 5000,
  });
  const { filas: unicas, descartadas } = unaPorDocumento<any>(filas);
  return { cajas: unicas, calidad: { filasLeidas: filas.length, duplicadasDescartadas: descartadas } };
}

// ── Métrica de ventas con evidencia ────────────────────────────────────────

export type CajaMetrica = { fecha: string; estado: string; farmacia: string; diffMXN: number | null; diffCard: number | null; diffTransfe: number | null; operador: string | null };

export type MetricaVentas = {
  indicador: "ventas_pos";
  periodo: { desde: string; hasta: string };
  moneda: "MXN";
  /** Venta registrada: suma de `total` de ventas no canceladas. */
  ventaRegistrada: number;
  devoluciones: number;
  /** Venta registrada − devoluciones completadas del periodo. */
  ventaNeta: number;
  operaciones: number;
  canceladas: number;
  estado: EstadoMetrica;
  motivoEstado: string;
  inconsistencias: string[];
  porFarmacia: Array<{ farmacia: string; ventaRegistrada: number; devoluciones: number; ventaNeta: number; operaciones: number; estado: EstadoMetrica; motivo: string }>;
  fuente: string;
  metodo: string;
  registros: { ventas: number; devoluciones: number; cajas: number; duplicadasDescartadas: number };
  actualizado: string;
};

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Ventas de los días [desde, hasta] (YYYY-MM-DD, zona de operación) con su
 * estado. `hoy` decide si el día sigue abierto. `excluir` = farmacias que no
 * son venta de Lymbika (solo proveeduría): no entran al total.
 */
export function metricaVentas(e: {
  ventas: VentaPOS[];
  devoluciones: DevolucionPOS[];
  cajas: CajaMetrica[];
  desde: string;
  hasta: string;
  hoy: string;
  farmaciasActivas?: string[];
  excluir?: string[];
  duplicadasDescartadas?: number;
  ahora?: Date;
}): MetricaVentas {
  const dentro = (f: string) => {
    const d = diaLocal(f);
    return d >= e.desde && d <= e.hasta;
  };
  const fuera = new Set(e.excluir ?? []);
  const ventas = e.ventas.filter((v) => dentro(v.fecha) && !fuera.has(v.farmacia));
  const validas = ventas.filter((v) => v.estado !== "cancelada");
  const devs = e.devoluciones.filter((d) => dentro(d.fecha) && d.estado !== "Cancelada" && !fuera.has(d.farmacia));
  const cajas = e.cajas.filter((c) => dentro(c.fecha) && !fuera.has(c.farmacia));
  const nombres = [...new Set([...validas.map((v) => v.farmacia), ...cajas.map((c) => c.farmacia), ...(e.farmaciasActivas ?? []).filter((f) => !fuera.has(f))])].sort();

  const porFarmacia = nombres.map((farmacia) => {
    const vs = validas.filter((v) => v.farmacia === farmacia);
    const ds = devs.filter((d) => d.farmacia === farmacia);
    const cs = cajas.filter((c) => c.farmacia === farmacia);
    const venta = r2(vs.reduce((a, v) => a + v.total, 0));
    const dev = r2(ds.reduce((a, d) => a + d.monto, 0));
    const { estado, motivo } = estadoFarmacia(vs, cs, e.desde, e.hasta, e.hoy);
    return { farmacia, ventaRegistrada: venta, devoluciones: dev, ventaNeta: r2(venta - dev), operaciones: vs.length, estado, motivo };
  });

  const inconsistencias = porFarmacia.filter((f) => f.estado === "INCONSISTENTE" || f.estado === "INCOMPLETO").map((f) => `${f.farmacia}: ${f.motivo}`);
  const ventaRegistrada = r2(validas.reduce((a, v) => a + v.total, 0));
  const devoluciones = r2(devs.reduce((a, d) => a + d.monto, 0));
  const { estado, motivo } = estadoGlobal(porFarmacia, validas.length + cajas.length === 0);
  return {
    indicador: "ventas_pos",
    periodo: { desde: e.desde, hasta: e.hasta },
    moneda: "MXN",
    ventaRegistrada,
    devoluciones,
    ventaNeta: r2(ventaRegistrada - devoluciones),
    operaciones: validas.length,
    canceladas: ventas.length - validas.length,
    estado,
    motivoEstado: motivo,
    inconsistencias,
    porFarmacia,
    fuente: "POS de Lymbika (venta-pos, devolucion-pos, caja-pos), una fila por documento (versión publicada).",
    metodo: "Venta registrada = suma de total de ventas no canceladas del periodo (fecha de la venta, hora de Ciudad Juárez); venta neta = registrada − devoluciones completadas. Farmacias de solo proveeduría fuera del total. Estado por cortes de caja del periodo.",
    registros: { ventas: validas.length, devoluciones: devs.length, cajas: cajas.length, duplicadasDescartadas: e.duplicadasDescartadas ?? 0 },
    actualizado: (e.ahora ?? new Date()).toISOString(),
  };
}

function estadoFarmacia(ventas: VentaPOS[], cajas: CajaMetrica[], desde: string, hasta: string, hoy: string): { estado: EstadoMetrica; motivo: string } {
  if (!ventas.length && !cajas.length) return { estado: "SIN_INFORMACION", motivo: "sin ventas ni cajas registradas en el POS (no significa $0 si no se usó el POS)" };
  const conDiferencia = cajas.filter((c) => c.estado === "Cerrada" && [c.diffMXN, c.diffCard, c.diffTransfe].some((d) => Math.abs(d ?? 0) >= DIFERENCIA_CORTE));
  const diasConCaja = new Set(cajas.map((c) => diaLocal(c.fecha)));
  const diasSinCaja = [...new Set(ventas.map((v) => diaLocal(v.fecha)))].filter((d) => !diasConCaja.has(d));
  if (conDiferencia.length) {
    const d = conDiferencia[0];
    return { estado: "INCONSISTENTE", motivo: `corte del ${diaLocal(d.fecha)} con diferencia (efectivo ${d.diffMXN ?? 0}); por revisar, no es faltante confirmado` };
  }
  if (diasSinCaja.length) return { estado: "INCONSISTENTE", motivo: `ventas sin caja abierta el ${diasSinCaja.join(", ")}` };
  const abiertas = cajas.filter((c) => c.estado !== "Cerrada");
  if (abiertas.some((c) => diaLocal(c.fecha) < hoy)) return { estado: "INCOMPLETO", motivo: "caja de un día anterior sin corte" };
  if (abiertas.length && hasta >= hoy) return { estado: "PROVISIONAL", motivo: "caja abierta: el día no ha cerrado" };
  if (!cajas.length) return { estado: "INCOMPLETO", motivo: "sin corte de caja en el periodo" };
  return { estado: "VERIFICADO", motivo: desde === hasta ? "cajas del día cerradas sin diferencias" : "cajas del periodo cerradas sin diferencias" };
}

const ORDEN: EstadoMetrica[] = ["INCONSISTENTE", "INCOMPLETO", "PROVISIONAL", "VERIFICADO", "SIN_INFORMACION"];

function estadoGlobal(fs: Array<{ farmacia: string; estado: EstadoMetrica; motivo: string }>, vacio: boolean): { estado: EstadoMetrica; motivo: string } {
  if (vacio) return { estado: "SIN_INFORMACION", motivo: "no hay registros del POS en el periodo" };
  const conDato = fs.filter((f) => f.estado !== "SIN_INFORMACION");
  const peor = ORDEN.find((e) => conDato.some((f) => f.estado === e)) ?? "SIN_INFORMACION";
  const sinDato = fs.filter((f) => f.estado === "SIN_INFORMACION").map((f) => f.farmacia);
  const motivos = conDato.filter((f) => f.estado === peor).map((f) => `${f.farmacia}: ${f.motivo}`);
  // Farmacias activas sin ningún registro: el total no las incluye.
  if (peor === "VERIFICADO" && sinDato.length) return { estado: "INCOMPLETO", motivo: `sin registros del POS en ${sinDato.join(", ")}` };
  return { estado: peor, motivo: [motivos.join("; "), sinDato.length ? `sin registros en ${sinDato.join(", ")}` : ""].filter(Boolean).join("; ") };
}

export const aCajaMetrica = (c: any): CajaMetrica => ({
  fecha: iso(c.fecha),
  estado: String(c.estado ?? ""),
  farmacia: c.pharmacy?.nombre ?? "Sin farmacia",
  diffMXN: c.diffMXN == null ? null : num(c.diffMXN),
  diffCard: c.diffCard == null ? null : num(c.diffCard),
  diffTransfe: c.diffTransfe == null ? null : num(c.diffTransfe),
  operador: c.operador ?? null,
});

// ── Líneas de venta (utilidad y «¿de qué fue?») ─────────────────────────────

export type LineaPOS = {
  nombre: string;
  tipo: string;
  cantidad: number;
  precio: number;
  costo: number | null;
  totalLinea: number;
  /** Médico de la tarifa (service-rate) si la línea es su consulta o procedimiento: ese cobro es suyo. */
  doctorId?: string | null;
  doctorNombre?: string | null;
  /** Tipo del servicio médico de la tarifa: consultation, procedure o study. */
  servicioTipo?: string | null;
};
export type VentaConLineas = { fecha: string; farmacia: string; total: number; esProveedor: boolean; managementFee: number | null; lineas: LineaPOS[] };

/**
 * Ventas no canceladas desde `desdeIso` con sus líneas (una por documento).
 * Solo lectura del POS (22-dic-2026, Dr. Parra: «también utilidad, y de qué
 * fue en breve»). Aparte de `leerVentasPOS` para no cargar las líneas en cada
 * panorama que no las usa.
 */
export async function leerLineasPOS(strapi: any, desdeIso: string): Promise<VentaConLineas[]> {
  const filas = await strapi.db
    .query("api::venta-pos.venta-pos")
    .findMany({
      where: { fecha: { $gte: desdeIso } },
      select: ["id", ...CAMPOS_VERSION, "fecha", "total", "estado", "esProveedor", "managementFee"],
      populate: {
        pharmacies: { select: ["nombre"] },
        venta: { populate: { service_rate: { select: ["id"], populate: { doctor: { select: ["documentId", "doctorName"] }, medical_service: { select: ["type"] } } } } },
      },
      limit: 20000,
    })
    .catch(() => []);
  return unaPorDocumento<any>(filas)
    .filas.filter((v: any) => v.estado !== "cancelada")
    .map((v: any) => ({
      fecha: iso(v.fecha),
      farmacia: v.pharmacies?.[0]?.nombre ?? "Sin farmacia",
      total: num(v.total),
      esProveedor: v.esProveedor === true,
      managementFee: v.managementFee == null || v.managementFee === "" ? null : num(v.managementFee),
      lineas: (Array.isArray(v.venta) ? v.venta : []).map((l: any) => ({
        nombre: String(l.productName ?? "").trim() || (l.type === "service" ? "Servicio" : "Producto"),
        tipo: String(l.type ?? "product"),
        cantidad: num(l.quantity) || 1,
        precio: num(l.unitPrice),
        costo: l.unitCost == null || l.unitCost === "" ? null : num(l.unitCost),
        totalLinea: l.totalLine == null ? num(l.unitPrice) * (num(l.quantity) || 1) : num(l.totalLine),
        doctorId: l.service_rate?.doctor?.documentId ?? null,
        doctorNombre: l.service_rate?.doctor?.doctorName ?? null,
        servicioTipo: l.service_rate?.medical_service?.type ?? null,
      })),
    }));
}

export type CobroMedico = { fecha: string; farmacia: string; farmaciaId: string | null; metodoPago: string | null; cantidad: number; total: number; servicioTipo: string | null };

/**
 * Lo que la caja cobró a nombre de un médico (líneas con su tarifa), una venta por documento, sin
 * canceladas ni devueltas por completo. Solo lectura; lo usa su cuenta personal (`/cuenta-medico`).
 */
export async function leerCobrosDeMedico(strapi: any, doctorId: string, desdeIso: string, hastaIso: string): Promise<CobroMedico[]> {
  const filas = await strapi.db.query("api::venta-pos.venta-pos").findMany({
    where: { fecha: { $gte: desdeIso, $lt: hastaIso }, venta: { service_rate: { doctor: { documentId: doctorId } } } },
    select: ["id", ...CAMPOS_VERSION, "fecha", "total", "estado", "metodoPago"],
    populate: {
      pharmacies: { select: ["documentId", "nombre"] },
      devolucion_pos: { select: ["id", ...CAMPOS_VERSION, "montoReembolso", "estado"] },
      venta: { populate: { service_rate: { select: ["id"], populate: { doctor: { select: ["documentId"] }, medical_service: { select: ["type"] } } } } },
    },
    limit: 20000,
  });
  return unaPorDocumento<any>(filas).filas.flatMap((v: any) => {
    if (v.estado === "cancelada") return [];
    const devuelto = unaPorDocumento<any>(v.devolucion_pos ?? []).filas.filter((d: any) => !/cancel/i.test(String(d.estado ?? ""))).reduce((s: number, d: any) => s + num(d.montoReembolso), 0);
    if (devuelto > 0 && devuelto >= num(v.total)) return [];
    return (v.venta ?? [])
      .filter((l: any) => l.service_rate?.doctor?.documentId === doctorId)
      .map((l: any) => ({
        fecha: iso(v.fecha),
        farmacia: v.pharmacies?.[0]?.nombre ?? "Sin farmacia",
        farmaciaId: v.pharmacies?.[0]?.documentId ?? null,
        metodoPago: v.metodoPago ?? null,
        cantidad: num(l.quantity) || 1,
        total: l.totalLine == null ? num(l.unitPrice) * (num(l.quantity) || 1) : num(l.totalLine),
        servicioTipo: l.service_rate?.medical_service?.type ?? null,
      }));
  });
}

export type Utilidad = { venta: number; utilidad: number; margen: number | null; sinCosto: number; administrado: number; sinAcuerdo: number };

/** Cuota de Lymbika por una línea de médico (acuerdos.ts); se inyecta para no acoplar este archivo a los acuerdos. */
export type CuotaMedico = (l: LineaPOS) => number | null;

/**
 * Utilidad estimada de Lymbika en un grupo de ventas (22-dic-2026, Dr. Parra:
 * «no nos quedamos con lo del doc»; Lymbika administra su cobro):
 * - línea de un médico (consulta o procedimiento con su tarifa): el cobro es
 *   suyo y va a «administrado»; lo de Lymbika es la cuota del acuerdo
 *   (`cuota`); sin acuerdo capturado, va a «sinAcuerdo»;
 * - venta de proveedor sin línea de médico: lo de Lymbika es `managementFee`;
 *   el resto es administrado;
 * - producto: (precio − costo) × cantidad; sin costo capturado, a «sinCosto».
 * Es estimada: el POS guarda el precio con IVA y el costo como se capturó.
 */
export function utilidadDe(ventas: VentaConLineas[], cuota?: CuotaMedico): Utilidad {
  let venta = 0;
  let utilidad = 0;
  let sinCosto = 0;
  let administrado = 0;
  let sinAcuerdo = 0;
  let base = 0;
  let deProductos = 0;
  for (const v of ventas) {
    venta += v.total;
    const delMedico = v.lineas.filter((l) => l.doctorId || l.doctorNombre);
    if (v.esProveedor && !delMedico.length) {
      administrado += v.total;
      if (v.managementFee != null) utilidad += v.managementFee;
      continue;
    }
    for (const l of v.lineas) {
      if (l.doctorId || l.doctorNombre) {
        administrado += l.totalLinea;
        const c = cuota ? cuota(l) : null;
        if (c == null) sinAcuerdo += l.totalLinea;
        else utilidad += c;
        continue;
      }
      if (l.costo == null) sinCosto += l.totalLinea;
      else {
        utilidad += (l.precio - l.costo) * l.cantidad;
        deProductos += (l.precio - l.costo) * l.cantidad;
        base += l.totalLinea;
      }
    }
  }
  // Margen de farmacia: solo productos con costo. Lo administrado no es venta propia y las cuotas no tienen costo.
  return { venta: r2(venta), utilidad: r2(utilidad), margen: base > 0 ? Math.round((deProductos / base) * 1000) / 10 : null, sinCosto: r2(sinCosto), administrado: r2(administrado), sinAcuerdo: r2(sinAcuerdo) };
}

/** Las `n` líneas que más vendieron (por nombre), con lo que le queda a Lymbika si se sabe. */
export function deQueFue(ventas: VentaConLineas[], n = 5, cuota?: CuotaMedico) {
  const por = new Map<string, { nombre: string; cantidad: number; venta: number; utilidad: number | null }>();
  for (const v of ventas) {
    for (const l of v.lineas) {
      const k = l.nombre.toLowerCase();
      const f = por.get(k) ?? { nombre: l.nombre, cantidad: 0, venta: 0, utilidad: 0 };
      f.cantidad += l.cantidad;
      f.venta += l.totalLinea;
      const u =
        l.doctorId || l.doctorNombre
          ? cuota
            ? cuota(l)
            : null
          : v.esProveedor
            ? v.managementFee != null && v.lineas.length === 1
              ? v.managementFee
              : null
            : l.costo != null
              ? (l.precio - l.costo) * l.cantidad
              : null;
      f.utilidad = f.utilidad == null || u == null ? null : f.utilidad + u;
      por.set(k, f);
    }
  }
  return [...por.values()]
    .sort((a, b) => b.venta - a.venta)
    .slice(0, n)
    .map((f) => ({ ...f, venta: r2(f.venta), utilidad: f.utilidad == null ? null : r2(f.utilidad) }));
}
