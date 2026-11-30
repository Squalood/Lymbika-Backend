/**
 * Catálogo público de lymbika.com: servicios médicos (medical-service: cirugías
 * y consultas, la "página de procedimiento" del sitio) con sus paquetes y precios
 * (service-rate: precio por servicio + doctor + clínica), doctores,
 * hospitales, clínicas y productos de la farmacia. Es lo mismo que cualquiera
 * ve en el sitio: se lee sin sesión (`ClienteStrapi.publico`), solo lectura.
 *
 * Búsqueda sin acentos ni mayúsculas: Strapi compara con ILIKE en Postgres
 * ("colecistectomia" no encuentra "Colecistectomía"). Por eso los nombres de
 * servicios médicos, doctores, hospitales y clínicas (cientos, no miles) se bajan
 * una vez cada 10 minutos y se filtran aquí; el detalle se pide solo de los que
 * coinciden. Los productos (~3.000) se buscan en Strapi con el término tal cual
 * y, si no hay resultados, sin acentos.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { sinAcentos } from "./texto.ts";

// "servicio" y no "procedimiento": en el asistente, `procedimiento` es la guía
// operativa interna (guia_operativa); aquí es el servicio médico público.
export const TIPOS_CATALOGO = ["servicio", "doctor", "hospital", "clinica", "producto"] as const;
type TipoCatalogo = (typeof TIPOS_CATALOGO)[number];

export const esquemaCatalogo = z
  .object({
    buscar: z.string().trim().min(2).max(80),
    tipo: z.enum(TIPOS_CATALOGO).optional(),
  })
  .strict();

const SITIO = (process.env.AGENTE_SITIO_URL?.trim() || "https://lymbika.com").replace(/\/$/, "");
const MAX_RESULTADOS = 8;
const VIGENCIA_INDICE_MS = 10 * 60_000;
const PALABRAS_VACIAS = new Set(["de", "del", "la", "las", "el", "los", "en", "y", "con", "para", "por", "un", "una", "dr", "dra", "doctor", "doctora", "precio", "precios", "cuanto", "cuesta"]);

type Entrada = { documentId: string; texto: string };

// ── Índices de nombres (sin datos personales: catálogo público) ───────────

const INDICES: Record<Exclude<TipoCatalogo, "producto">, { ruta: string; consulta: Record<string, string>; texto: (x: any) => string }> = {
  servicio: {
    ruta: "/medical-services",
    consulta: { "fields[0]": "name", "populate[specialty][fields][0]": "serviceName" },
    texto: (x) => `${x.name ?? ""} ${x.specialty?.serviceName ?? ""}`,
  },
  doctor: {
    ruta: "/doctors",
    consulta: { "fields[0]": "doctorName", "populate[services][fields][0]": "serviceName" },
    texto: (x) => `${x.doctorName ?? ""} ${(x.services ?? []).map((s: any) => s.serviceName).join(" ")}`,
  },
  hospital: { ruta: "/hospitals", consulta: { "fields[0]": "hospitalName" }, texto: (x) => x.hospitalName ?? "" },
  clinica: { ruta: "/clinics", consulta: { "fields[0]": "title" }, texto: (x) => x.title ?? "" },
};

const cache = new Map<string, { hasta: number; entradas: Entrada[] }>();

async function indice(ctx: Contexto, tipo: keyof typeof INDICES): Promise<Entrada[]> {
  const guardado = cache.get(tipo);
  if (guardado && guardado.hasta > Date.now()) return guardado.entradas;
  const def = INDICES[tipo];
  const r = await ctx.strapi.publico(def.ruta, { ...def.consulta, "pagination[pageSize]": 1000 });
  const entradas = (r?.data ?? []).map((x: any) => ({ documentId: x.documentId, texto: sinAcentos(def.texto(x)) }));
  cache.set(tipo, { hasta: Date.now() + VIGENCIA_INDICE_MS, entradas });
  return entradas;
}

/** Para pruebas: olvida los índices (p. ej. tras sembrar datos nuevos). */
export function olvidarIndices() {
  cache.clear();
}

export function palabrasDe(buscar: string): string[] {
  const palabras = sinAcentos(buscar)
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length >= 2 && !PALABRAS_VACIAS.has(p));
  return palabras.length ? palabras : [sinAcentos(buscar).trim()];
}

/** Primero los que tienen todas las palabras; si no hay, los que tienen más. */
export function coincidencias(entradas: Entrada[], buscar: string): string[] {
  const palabras = palabrasDe(buscar);
  const puntuadas = entradas
    .map((e) => ({ id: e.documentId, n: palabras.filter((p) => e.texto.includes(p)).length }))
    .filter((e) => e.n > 0)
    .sort((a, b) => b.n - a.n);
  const completas = puntuadas.filter((e) => e.n === palabras.length);
  return (completas.length ? completas : puntuadas).slice(0, MAX_RESULTADOS).map((e) => e.id);
}

function porIds(ids: string[]): Record<string, string> {
  return Object.fromEntries(ids.map((id, i) => [`filters[documentId][$in][${i}]`, id]));
}

const recortar = (t: unknown, max = 300) => (typeof t === "string" && t.length > max ? `${t.slice(0, max)}…` : (t ?? null));
const textos = (lista: unknown) => (Array.isArray(lista) ? lista.map((x: any) => x?.text).filter(Boolean) : []);

// ── Detalle por tipo ───────────────────────────────────────────────────────

async function serviciosMedicos(ctx: Contexto, ids: string[]) {
  const r = await ctx.strapi.publico("/medical-services", {
    ...porIds(ids),
    "fields[0]": "name",
    "fields[1]": "slug",
    "fields[2]": "type",
    "fields[3]": "description",
    "populate[specialty][fields][0]": "serviceName",
    "populate[specialty][fields][1]": "slug",
    "populate[hospitals][fields][0]": "hospitalName",
    "populate[service_rates][fields][0]": "price",
    "populate[service_rates][fields][1]": "package_label",
    "populate[service_rates][fields][2]": "tituloTarjeta",
    "populate[service_rates][fields][3]": "periodo",
    "populate[service_rates][fields][4]": "detallePrecio",
    "populate[service_rates][fields][5]": "textoSinPrecio",
    "populate[service_rates][fields][6]": "duration_min",
    "populate[service_rates][fields][7]": "notes",
    "populate[service_rates][fields][8]": "package_note",
    "populate[service_rates][populate][doctor][fields][0]": "doctorName",
    "populate[service_rates][populate][clinic][fields][0]": "title",
    "populate[service_rates][populate][items]": "true",
    "populate[service_rates][populate][noIncluye]": "true",
  });
  return (r?.data ?? []).map((m: any) => ({
    servicio: m.name,
    especialidad: m.specialty?.serviceName ?? null,
    descripcion: recortar(m.description),
    hospitales: (m.hospitals ?? []).map((h: any) => h.hospitalName),
    paquetes: (m.service_rates ?? []).map((t: any) => ({
      paquete: t.tituloTarjeta || t.package_label || null,
      precioMxn: t.price ?? null,
      ...(t.price == null && t.textoSinPrecio ? { sinPrecio: t.textoSinPrecio } : {}),
      detallePrecio: t.detallePrecio ?? null,
      periodo: t.periodo ?? null,
      doctor: t.doctor?.doctorName ?? null,
      clinica: t.clinic?.title ?? null,
      duracionMin: t.duration_min ?? null,
      incluye: textos(t.items),
      noIncluye: textos(t.noIncluye),
      notas: recortar(t.notes ?? t.package_note, 200),
    })),
    enlace: m.specialty?.slug && m.slug ? `${SITIO}/specialty/${m.specialty.slug}/${m.slug}` : null,
  }));
}

async function doctores(ctx: Contexto, ids: string[]) {
  const r = await ctx.strapi.publico("/doctors", {
    ...porIds(ids),
    "fields[0]": "doctorName",
    "fields[1]": "slug",
    "fields[2]": "priceCon",
    "fields[3]": "location",
    "fields[4]": "languagesSpoken",
    "fields[5]": "credentials",
    "fields[6]": "dayAvailable",
    "fields[7]": "startAvailability",
    "fields[8]": "closedAvailability",
    "populate[services][fields][0]": "serviceName",
    "populate[clinic][fields][0]": "title",
    "populate[service_rates][fields][0]": "price",
    "populate[service_rates][fields][1]": "tituloTarjeta",
    "populate[service_rates][fields][2]": "package_label",
    "populate[service_rates][populate][medical_service][fields][0]": "name",
  });
  return (r?.data ?? []).map((d: any) => ({
    doctor: d.doctorName,
    medicoId: d.documentId,
    especialidades: (d.services ?? []).map((s: any) => s.serviceName),
    consultaMxn: d.priceCon ?? null,
    clinica: d.clinic?.title ?? null,
    ubicacion: d.location ?? null,
    idiomas: d.languagesSpoken ?? null,
    credenciales: recortar(d.credentials, 200),
    horario: [d.dayAvailable, d.startAvailability && d.closedAvailability ? `${d.startAvailability.slice(0, 5)}–${d.closedAvailability.slice(0, 5)}` : null]
      .filter(Boolean)
      .join(" · ") || null,
    servicios: (d.service_rates ?? []).map((t: any) => ({
      servicio: t.medical_service?.name ?? null,
      paquete: t.tituloTarjeta || t.package_label || null,
      precioMxn: t.price ?? null,
    })),
    enlace: d.slug ? `${SITIO}/doctor/${d.slug}` : null,
  }));
}

async function hospitales(ctx: Contexto, ids: string[]) {
  const r = await ctx.strapi.publico("/hospitals", {
    ...porIds(ids),
    "fields[0]": "hospitalName",
    "fields[1]": "precio",
    "fields[2]": "descripcion",
    "fields[3]": "review",
    "populate[clinics][fields][0]": "title",
  });
  return (r?.data ?? []).map((h: any) => ({
    hospital: h.hospitalName,
    nivelDePrecio: h.precio ?? null,
    calificacion: h.review ?? null,
    descripcion: recortar(h.descripcion),
    clinicas: (h.clinics ?? []).map((c: any) => c.title),
    enlace: `${SITIO}/hospitals`,
  }));
}

async function clinicas(ctx: Contexto, ids: string[]) {
  const r = await ctx.strapi.publico("/clinics", {
    ...porIds(ids),
    "fields[0]": "title",
    "fields[1]": "slug",
    "fields[2]": "contactLocation",
    "fields[3]": "contactSchedule",
    "fields[4]": "contactPhone",
    "fields[5]": "scheduleLink",
    "populate[hospitals][fields][0]": "hospitalName",
    "populate[doctorPage][fields][0]": "doctorName",
  });
  return (r?.data ?? []).map((c: any) => ({
    clinica: c.title,
    direccion: recortar(c.contactLocation, 200),
    horario: c.contactSchedule ?? null,
    telefono: c.contactPhone ?? null,
    agenda: c.scheduleLink ?? null,
    doctor: c.doctorPage?.doctorName ?? null,
    hospitales: (c.hospitals ?? []).map((h: any) => h.hospitalName),
    enlace: c.slug ? `${SITIO}/clinics/${c.slug}` : null,
  }));
}

async function productos(ctx: Contexto, buscar: string) {
  const consulta = (termino: string) =>
    ctx.strapi.publico("/products", {
      "filters[active][$eq]": "true",
      "filters[$or][0][productName][$containsi]": termino,
      "filters[$or][1][sal][$containsi]": termino,
      "fields[0]": "productName",
      "fields[1]": "slug",
      "fields[2]": "price",
      "fields[3]": "priceMember",
      "fields[4]": "conReceta",
      "fields[5]": "sal",
      "pagination[pageSize]": MAX_RESULTADOS,
    });
  let r = await consulta(buscar.trim());
  const plano = sinAcentos(buscar).trim();
  if (!r?.data?.length && plano !== buscar.trim().toLowerCase()) r = await consulta(plano);
  return (r?.data ?? []).map((p: any) => ({
    producto: p.productName,
    sustancia: recortar(p.sal, 120),
    precioMxn: p.price ?? null,
    precioMiembroMxn: p.priceMember ?? null,
    conReceta: p.conReceta ?? null,
    enlace: p.slug ? `${SITIO}/product/${p.slug}` : null,
  }));
}

// ── Herramienta ────────────────────────────────────────────────────────────

export async function consultarCatalogo(ctx: Contexto, entrada: z.input<typeof esquemaCatalogo>) {
  const e = esquemaCatalogo.parse(entrada);
  const tipos: TipoCatalogo[] = e.tipo ? [e.tipo] : ["servicio", "doctor", "hospital", "clinica"];
  const resultados: Record<string, unknown[]> = {};
  for (const tipo of tipos) {
    if (tipo === "producto") {
      resultados.productos = await productos(ctx, e.buscar);
      continue;
    }
    const ids = coincidencias(await indice(ctx, tipo), e.buscar);
    if (!ids.length) continue;
    if (tipo === "servicio") resultados.servicios = await serviciosMedicos(ctx, ids);
    if (tipo === "doctor") resultados.doctores = await doctores(ctx, ids);
    if (tipo === "hospital") resultados.hospitales = await hospitales(ctx, ids);
    if (tipo === "clinica") resultados.clinicas = await clinicas(ctx, ids);
  }
  const encontrados = Object.values(resultados).reduce((n, l) => n + l.length, 0);
  return {
    ...resultados,
    encontrados,
    fuente: "Catálogo publicado en lymbika.com (Strapi). Precios en MXN.",
    ...(encontrados
      ? {}
      : { sugerencia: e.tipo === "producto" ? "Sin coincidencias en la farmacia: prueba con la sustancia activa." : "Sin coincidencias en el catálogo: prueba otro término o busca la lista de precios en Drive." }),
  };
}

// ── Tarifas (solo lectura) ─────────────────────────────────────────────────
// Los paquetes públicos (service-rate) de un servicio médico o especialidad, con
// filtro opcional por doctor o clínica. Son los mismos que muestra el sitio. El
// asistente los da como precio de lista: no autoriza precios, descuentos ni
// pagos (eso va a dirección con `escalar`).

export const esquemaTarifas = z
  .object({
    servicio: z.string().trim().min(2).max(80).describe("Servicio médico o especialidad, p. ej. \"hernia\" o \"cirugía general\""),
    doctor: z.string().trim().min(2).max(80).optional(),
    clinica: z.string().trim().min(2).max(80).optional(),
  })
  .strict();

const MAX_TARIFAS = 15;

export const AVISO_TARIFAS =
  "Precio de lista publicado en lymbika.com. No es una cotización ni autoriza precios, descuentos o pagos: si el paciente pide otro precio, un descuento o un plan de pago, usa escalar con tipo direccion.";

const contiene = (texto: unknown, buscar: string | undefined) =>
  !buscar || palabrasDe(buscar).every((p) => sinAcentos(String(texto ?? "")).includes(p));

export async function consultarTarifas(ctx: Contexto, entrada: z.input<typeof esquemaTarifas>) {
  const e = esquemaTarifas.parse(entrada);
  const ids = coincidencias(await indice(ctx, "servicio"), e.servicio);
  const detalle = ids.length ? await serviciosMedicos(ctx, ids) : [];
  const tarifas = detalle
    .flatMap((m: any) =>
      m.paquetes.map((t: any) => ({
        servicio: m.servicio,
        especialidad: m.especialidad,
        ...t,
        fuente: m.enlace ?? `${SITIO}/specialty`,
      })),
    )
    .filter((t: any) => contiene(t.doctor, e.doctor) && contiene(t.clinica, e.clinica))
    .slice(0, MAX_TARIFAS);
  return {
    tarifas,
    encontradas: tarifas.length,
    fuente: "Paquetes publicados en lymbika.com (Strapi › service-rate). Precios en MXN.",
    aviso: AVISO_TARIFAS,
    ...(tarifas.length
      ? {}
      : {
          sugerencia: detalle.length
            ? "El servicio existe pero no tiene paquetes con ese doctor o clínica: prueba sin filtro."
            : "Sin paquetes publicados para eso: prueba otro término, consultar_catalogo o la lista de precios en Drive.",
        }),
  };
}

/**
 * Servicio médico del catálogo para ligar un alta (`case.medical_service`). Solo
 * si el texto coincide con exactamente uno (todas sus palabras): ante la duda
 * no se liga y el servicio queda como texto en las notas.
 */
export async function resolverServicioMedico(ctx: Contexto, texto: string): Promise<{ documentId: string; nombre: string } | null> {
  const palabras = palabrasDe(texto);
  const completos = (await indice(ctx, "servicio")).filter((e) => palabras.every((p) => e.texto.includes(p)));
  if (completos.length !== 1) return null;
  const r = await ctx.strapi.publico("/medical-services", { "filters[documentId][$eq]": completos[0].documentId, "fields[0]": "name" });
  const m = r?.data?.[0];
  return m?.documentId ? { documentId: m.documentId, nombre: m.name } : null;
}
