/**
 * El agente dentro del grupo de WhatsApp del equipo ("Lymbika Equipo").
 *
 * Por cada mensaje del grupo (webhook ya verificado por firma):
 * 1. Solo el grupo configurado (WHATSAPP_GRUPO_ID); cada mensaje una vez (id).
 * 2. Quién escribió: su WhatsApp contra el perfil del equipo en Strapi. Quien no
 *    es del equipo, o llega sin teléfono (Meta puede omitirlo), se ignora.
 * 3. "confirmo N" → guarda la propuesta N, solo si la confirma quien la originó.
 * 4. Si lo mencionan ("asistente", "@asistente") o responden a un mensaje suyo
 *    → contesta con la sesión de esa persona y herramientas de solo lectura.
 * 5. Si no, busca datos de un caso (texto con reglas; foto o PDF con el modelo).
 *    Si hay algo, publica una propuesta numerada y pide "confirmo N" (en grupos
 *    no hay botones). Nada se guarda sin esa confirmación por escrito; la foto
 *    o el PDF nunca se guardan.
 *
 * Todo lo que escribe en Strapi va con un JWT de 15 min de quien escribió
 * (Strapi decide qué puede ver y hacer) y con opKey determinista (un reintento
 * del webhook no duplica). Lo que publica en el grupo nombra a los pacientes
 * solo por folio y nombre de pila.
 */

import type { Config } from "../config.ts";
import type { Contexto } from "../contexto.ts";
import { resolverUsuario } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { buscarCasos } from "../servicios/casos.ts";
import { claveOperacion, diaJuarez } from "../servicios/claves.ts";
import { proponerAltaCaso } from "../servicios/alta.ts";
import { nombreDePila } from "../servicios/privacidad.ts";
import { AlmacenPropuestas, aplicarPropuestaFirmada } from "../servicios/propuestas.ts";
import { sinAcentos } from "../servicios/whatsapp.ts";
import type { ConfigGrupo } from "./config.ts";
import { combinar, detectarEnTexto, hayAlgo, type DatosCaso, type LectorArchivo } from "./extraer.ts";
import type { ClienteGraph } from "./graph.ts";
import type { Miembro, StrapiGrupo } from "./strapi-grupo.ts";
import { AVISO_HECHO, interpretarRespuesta } from "./pm.ts";

const DIA_MS = 24 * 60 * 60_000;
const SESION_MS = 10 * 60_000; // el JWT dura 15 min; se renueva antes
const MIEMBRO_MS = 5 * 60_000;
const MAX_TEXTO = 2000;
/** Lecturas de archivo y respuestas del modelo por persona y minuto (acota el costo). */
const MAX_MODELO_POR_MINUTO = 6;

export type Accion =
  | { k: "estudio"; tipo: string }
  | { k: "cotizacion" }
  | { k: "cita"; fecha: string }
  | { k: "pago" };

export type Propuesta = {
  n: number;
  autorWa: string;
  autor: string;
  mensajeId: string;
  caso: { documentId: string; folio: string | null; nombrePila: string } | null;
  alta: { nombre: string; telefono: string; servicio: string | null } | null;
  acciones: Accion[];
  exp: number;
};

export type Conversar = (ctx: Contexto, mensaje: string) => Promise<string>;

export type Dependencias = {
  config: ConfigGrupo;
  servicio: Pick<Config, "strapiUrl" | "secretoPropuestas">;
  graph: Pick<ClienteGraph, "enviarTextoAlGrupo" | "descargarMedia">;
  strapi: Pick<StrapiGrupo, "identificar" | "sesion"> & Partial<Pick<StrapiGrupo, "pmRespuesta" | "pmPlan" | "pmDetectar">>;
  lector: LectorArchivo | null;
  conversar: Conversar | null;
  ahora?: () => Date;
  log?: (evento: Record<string, unknown>) => void;
};

/** «hoy: …» o «plan: …» al inicio del mensaje (Strapi lo parte en tareas). */
export const ES_PLAN = /^\s*(?:hoy|plan(?: de hoy)?)\s*[:\-–]\s*\S/i;

/** "confirmo 3", "Confirmo 3 nuevo", "confirmo 3 LYM-2026-000012". */
export const CONFIRMA = /^\s*confirmo\s+#?(\d{1,4})(?:\s+(nuevo|LYM-[A-Z0-9-]{2,20}[A-Z0-9]))?\s*[.!]?\s*$/i;

/** Fecha corta para el grupo: 2026-12-09 → 09/12. */
const corta = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

export function describirAccion(a: Accion): string {
  switch (a.k) {
    case "estudio":
      return `estudio ${a.tipo}`;
    case "cotizacion":
      return "cotización";
    case "cita":
      return `cita el ${corta(a.fecha)}`;
    case "pago":
      return "pago (pasa a administración)";
  }
}

export function accionesDe(d: DatosCaso): Accion[] {
  return [
    ...d.estudios.map((tipo) => ({ k: "estudio" as const, tipo })),
    ...(d.cotizacion ? [{ k: "cotizacion" as const }] : []),
    ...(d.cita ? [{ k: "cita" as const, fecha: d.cita }] : []),
    ...(d.pago ? [{ k: "pago" as const }] : []),
  ];
}

/** Texto plano que se publica en el grupo: folio y nombre de pila, nunca teléfono. */
export function textoPropuesta(p: Propuesta): string {
  const quien = p.caso
    ? `${p.caso.folio ?? "caso"} (${p.caso.nombrePila})`
    : `alta de paciente nueva: ${nombreDePila(p.alta!.nombre)}${p.alta!.servicio ? `, ${p.alta!.servicio}` : ""}`;
  const que = p.acciones.map(describirAccion);
  return [
    `Propuesta ${p.n} (de ${nombreDePila(p.autor)}): ${quien}${que.length ? ` — ${que.join("; ")}` : ""}.`,
    `${nombreDePila(p.autor)}, para guardarlo escribe «confirmo ${p.n}». Si no, ignóralo (caduca en 24 h).`,
  ].join("\n");
}

/** Lo que el modelo escriba en el grupo nunca lleva teléfonos completos. */
export function limpiarRespuesta(texto: string): string {
  return texto
    .replace(/(?<!\d)\+?\d[\d\s().-]{8,17}\d(?!\d)/g, (m) => (m.replace(/\D/g, "").length >= 10 ? "[teléfono]" : m))
    .trim()
    .slice(0, 3500);
}

/** Tarea que deja cada acción confirmada (con caso; la reparte Strapi por carga). */
function tareaDe(a: Accion, folio: string | null) {
  const de = folio ? ` — ${folio}` : "";
  switch (a.k) {
    case "estudio":
      return { tipoTrabajo: "estudio", titulo: `Estudio: ${a.tipo}${de}`, vencimiento: null };
    case "cotizacion":
      return { tipoTrabajo: "cotizacion", titulo: `Enviar cotización${de}`, vencimiento: null };
    case "cita":
      return { tipoTrabajo: "agenda", titulo: `Confirmar cita del ${corta(a.fecha)}${de}`, vencimiento: a.fecha };
    case "pago":
      // Confidencial: Strapi la asigna a administración (origen whatsapp, a ciegas para quien la generó).
      return { tipoTrabajo: "pagos", titulo: `Verificar comprobante de pago${de}`, vencimiento: null };
  }
}

export class AgenteGrupo {
  private readonly ahora: () => Date;
  private readonly log: (e: Record<string, unknown>) => void;
  private readonly vistos = new Map<string, number>();
  private readonly enviados = new Map<string, number>();
  private readonly miembros = new Map<string, { m: Miembro | null; hasta: number }>();
  private readonly sesiones = new Map<string, { ctx: Contexto; hasta: number }>();
  private readonly propuestas = new Map<number, Propuesta>();
  private readonly usoModelo = new Map<string, number[]>();
  private readonly almacen = new AlmacenPropuestas();
  private siguiente = 1;

  constructor(private readonly d: Dependencias) {
    this.ahora = d.ahora ?? (() => new Date());
    this.log = d.log ?? ((e) => console.log(JSON.stringify({ origen: "grupo", ...e })));
  }

  /** Para las pruebas y el diagnóstico. */
  propuesta(n: number) {
    return this.propuestas.get(n) ?? null;
  }

  async publicar(texto: string) {
    if (!this.d.config.grupoId) return null;
    const id = await this.d.graph.enviarTextoAlGrupo(this.d.config.grupoId, texto);
    if (id) this.enviados.set(id, this.ahora().getTime());
    return id;
  }

  /** Procesa un cuerpo de webhook ya verificado. No lanza: cada error queda en el log. */
  async procesar(payload: any) {
    this.limpiar();
    for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
      for (const cambio of Array.isArray(entry?.changes) ? entry.changes : []) {
        const v = cambio?.value ?? {};
        if (cambio?.field === "group_lifecycle_update") {
          // El enlace de invitación llega aquí al crear el grupo: solo se avisa que llegó.
          this.log({ evento: "grupo_ciclo", tipo: v?.groups?.[0]?.type ?? v?.type ?? null, conEnlace: JSON.stringify(v).includes("invite_link") });
          continue;
        }
        if (cambio?.field !== "messages") continue;
        for (const m of Array.isArray(v.messages) ? v.messages : []) {
          try {
            await this.mensaje(m, Array.isArray(v.contacts) ? v.contacts : []);
          } catch (error) {
            this.log({ evento: "error", id: m?.id ?? null, error: error instanceof Error ? error.message : String(error) });
          }
        }
      }
    }
  }

  private limpiar() {
    const t = this.ahora().getTime();
    for (const mapa of [this.vistos, this.enviados]) for (const [k, v] of mapa) if (t - v > DIA_MS) mapa.delete(k);
    for (const [k, p] of this.propuestas) if (p.exp < t) this.propuestas.delete(k);
  }

  private telefonoDe(m: any, contactos: any[]): string | null {
    if (typeof m.from === "string" && /^\d{10,15}$/.test(m.from)) return m.from;
    const porUsuario = contactos.find((c) => c?.user_id && c.user_id === m.from_user_id);
    const wa = porUsuario?.wa_id ?? (contactos.length === 1 ? contactos[0]?.wa_id : null);
    return typeof wa === "string" && /^\d{10,15}$/.test(wa) ? wa : null;
  }

  private async miembro(wa: string) {
    const t = this.ahora().getTime();
    const g = this.miembros.get(wa);
    if (g && g.hasta > t) return g.m;
    const m = await this.d.strapi.identificar(wa);
    this.miembros.set(wa, { m, hasta: t + MIEMBRO_MS });
    return m;
  }

  private async contexto(wa: string): Promise<Contexto> {
    const t = this.ahora().getTime();
    const g = this.sesiones.get(wa);
    if (g && g.hasta > t) return { ...g.ctx, aprobadas: new Set(), emitidas: [], tarjetas: [] };
    const s = await this.d.strapi.sesion(wa);
    if (!s?.jwt) throw new ErrorDeNegocio("FORBIDDEN", "No es del equipo.");
    const { usuario, strapi } = await resolverUsuario(this.d.servicio.strapiUrl, s.jwt);
    const ctx: Contexto = {
      usuario,
      strapi,
      secretoPropuestas: this.d.servicio.secretoPropuestas,
      almacen: this.almacen,
      aprobadas: new Set(),
      emitidas: [],
      tarjetas: [],
      ahora: this.ahora,
      canal: "grupo",
    };
    this.sesiones.set(wa, { ctx, hasta: t + SESION_MS });
    return ctx;
  }

  private puedeUsarModelo(wa: string) {
    const t = this.ahora().getTime();
    const usos = (this.usoModelo.get(wa) ?? []).filter((x) => t - x < 60_000);
    if (usos.length >= MAX_MODELO_POR_MINUTO) return false;
    usos.push(t);
    this.usoModelo.set(wa, usos);
    return true;
  }

  private mencionado(texto: string, m: any) {
    if (m?.context?.id && this.enviados.has(m.context.id)) return true;
    const n = sinAcentos(this.d.config.nombreAgente);
    return new RegExp(`(^|[\\s@¿¡,])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(sinAcentos(texto));
  }

  private async mensaje(m: any, contactos: any[]) {
    if (!m?.id || !this.d.config.grupoId || m.group_id !== this.d.config.grupoId) return;
    if (this.vistos.has(m.id)) return;
    this.vistos.set(m.id, this.ahora().getTime());

    const wa = this.telefonoDe(m, contactos);
    if (!wa) return this.log({ evento: "ignorado", motivo: "sin_telefono", id: m.id });
    const quien = await this.miembro(wa);
    if (!quien) return this.log({ evento: "ignorado", motivo: "no_es_del_equipo", id: m.id });

    const texto = String(m.text?.body ?? m.image?.caption ?? m.document?.caption ?? "").slice(0, MAX_TEXTO);
    const confirma = CONFIRMA.exec(texto);
    if (confirma) return this.confirmar(wa, quien, Number(confirma[1]), confirma[2] ?? null);
    // PM: «hoy: a, b, c» = su plan del día (Strapi crea sus tareas y las suma a su lista).
    if (this.d.config.pm?.activo && ES_PLAN.test(texto) && this.d.strapi.pmPlan) {
      this.log({ evento: "pm_plan" });
      const acuse = await this.d.strapi.pmPlan(wa, texto);
      if (acuse) await this.publicar(acuse);
      return;
    }
    // PM: «1 hecho», «2 no contesta»… sobre la lista de hoy de quien escribe (Strapi valida que sea suya).
    const reporte = this.d.config.pm?.activo ? interpretarRespuesta(texto) : null;
    if (reporte) {
      this.log({ evento: "pm_respuesta", accion: reporte.accion, n: reporte.numeros.length });
      const acuse = this.d.strapi.pmRespuesta ? await this.d.strapi.pmRespuesta(wa, reporte) : null;
      if (acuse) await this.publicar(acuse);
      return;
    }
    // PM: «ya envié los PNOs…» = aviso de algo terminado: Strapi lo cruza con sus pendientes y lo cierra.
    if (this.d.config.pm?.activo && AVISO_HECHO.test(texto) && this.d.strapi.pmDetectar) {
      const acuse = await this.d.strapi.pmDetectar(wa, texto);
      if (acuse) {
        this.log({ evento: "pm_aviso_hecho" });
        await this.publicar(acuse);
        return;
      }
    }
    // Sin GRUPO_IA el modelo no contesta en el grupo: contesta el equipo.
    if (this.d.config.ia && texto && this.mencionado(texto, m)) return this.responder(wa, quien, texto);

    const hoy = diaJuarez(this.ahora());
    let datos = detectarEnTexto(texto, hoy);
    const media = m.type === "image" ? m.image : m.type === "document" ? m.document : null;
    if (media?.id && this.d.config.ia && this.d.lector && this.puedeUsarModelo(wa)) {
      // En memoria: se lee y se suelta. Nunca se guarda la foto ni el PDF.
      const archivo = await this.d.graph.descargarMedia(media.id);
      const leido = archivo ? await this.d.lector(archivo, hoy) : null;
      if (leido) datos = combinar(leido, datos);
    }
    if (hayAlgo(datos)) await this.proponer(wa, quien, datos, m.id);
  }

  private async proponer(wa: string, quien: Miembro, datos: DatosCaso, mensajeId: string) {
    const ctx = await this.contexto(wa);
    let caso: Propuesta["caso"] = null;
    if (datos.folio || datos.telefono) {
      const r = await buscarCasos(ctx, datos.folio ? { folio: datos.folio } : { telefono: datos.telefono! });
      if (r.total > 1) {
        await this.publicar(`${nombreDePila(quien.nombre)}, hay varios casos con ese dato (${r.resultados.map((c: any) => c.folio).join(", ")}). Vuelve a mandarlo con el folio.`);
        return;
      }
      if (r.total === 1) caso = { documentId: r.resultados[0].documentId, folio: r.resultados[0].folio, nombrePila: r.resultados[0].nombrePila };
    }
    const alta = !caso && datos.nombre && datos.telefono ? { nombre: datos.nombre, telefono: datos.telefono, servicio: datos.servicio } : null;
    const acciones = accionesDe(datos);
    if (!caso && !alta) {
      if (acciones.length && datos.folio) await this.publicar(`${nombreDePila(quien.nombre)}, no encontré el caso ${datos.folio}. Revisa el folio.`);
      return;
    }
    if (caso && !acciones.length) return;
    const p: Propuesta = { n: this.siguiente++, autorWa: wa, autor: quien.nombre, mensajeId, caso, alta, acciones, exp: this.ahora().getTime() + DIA_MS };
    if (this.siguiente > 9999) this.siguiente = 1;
    this.propuestas.set(p.n, p);
    this.log({ evento: "propuesta", n: p.n, acciones: acciones.map((a) => a.k), alta: Boolean(alta) });
    await this.publicar(textoPropuesta(p));
  }

  private async confirmar(wa: string, quien: Miembro, n: number, extra: string | null) {
    const p = this.propuestas.get(n);
    const pila = nombreDePila(quien.nombre);
    if (!p) return void (await this.publicar(`${pila}, no tengo la propuesta ${n} (caducan en 24 h o el servicio se reinició). Vuelve a mandar el dato.`));
    if (p.autorWa !== wa) return void (await this.publicar(`${pila}, la propuesta ${n} solo la puede confirmar ${nombreDePila(p.autor)}.`));
    try {
      const ctx = await this.contexto(wa);
      let caso = p.caso;
      const hecho: string[] = [];
      if (!caso && extra && /^LYM-/i.test(extra)) {
        const r = await buscarCasos(ctx, { folio: extra.toUpperCase() });
        if (r.total !== 1) return void (await this.publicar(`${pila}, no encontré el caso ${extra.toUpperCase()}.`));
        caso = { documentId: r.resultados[0].documentId, folio: r.resultados[0].folio, nombrePila: r.resultados[0].nombrePila };
      }
      if (!caso && p.alta) {
        const r: any = await proponerAltaCaso(ctx, {
          nombre: p.alta.nombre,
          telefono: p.alta.telefono,
          canal: "whatsapp",
          servicio: p.alta.servicio ?? "Por definir",
          siguientePaso: "Contactar al paciente (registrado desde el grupo del equipo)",
          ...(extra?.toLowerCase() === "nuevo" ? { confirmarNuevo: true } : {}),
        });
        if (r.estado === "posibles_duplicados") {
          const lista = r.coincidencias.map((c: any) => `${c.folio} (${c.nombrePila})`).join(", ");
          return void (await this.publicar(`${pila}, hay casos parecidos: ${lista}. Si es uno de ellos escribe «confirmo ${n} <folio>»; si es paciente nuevo, «confirmo ${n} nuevo».`));
        }
        const token = ctx.emitidas.find((e) => e.propuestaId === r.propuestaId)?.token;
        if (!token) throw new ErrorDeNegocio("UNKNOWN_EFFECT", "No se generó el alta.");
        const creado: any = await aplicarPropuestaFirmada(ctx, token);
        caso = { documentId: creado.caso, folio: creado.folio, nombrePila: nombreDePila(p.alta.nombre) };
        hecho.push("alta");
      }
      if (!caso) throw new ErrorDeNegocio("VALIDATION", "Falta el caso.");
      for (const a of p.acciones) {
        const t = tareaDe(a, caso.folio);
        await ctx.strapi.post("/tareas", {
          data: {
            caso: caso.documentId,
            titulo: t.titulo,
            tipoTrabajo: t.tipoTrabajo,
            vencimiento: t.vencimiento,
            origen: "whatsapp",
            // Determinista por mensaje y acción: un reintento no duplica.
            opKey: claveOperacion("grupo", [p.mensajeId, a.k, a.k === "estudio" ? a.tipo : a.k === "cita" ? a.fecha : null]),
          },
        });
        hecho.push(describirAccion(a));
      }
      this.propuestas.delete(n);
      this.log({ evento: "confirmada", n, hecho: hecho.length });
      await this.publicar(`Listo, ${pila}: ${caso.folio ?? "caso"} (${caso.nombrePila}) — ${hecho.join("; ")}. Queda en el asistente.`);
    } catch (error) {
      const msg = error instanceof ErrorDeNegocio ? error.message : "falló la conexión con el sistema";
      this.log({ evento: "error_confirmar", n, error: error instanceof Error ? error.message : String(error) });
      await this.publicar(`${pila}, no pude guardar la propuesta ${n}: ${msg}. Puedes reintentar con «confirmo ${n}».`);
    }
  }

  private async responder(wa: string, quien: Miembro, texto: string) {
    const pila = nombreDePila(quien.nombre);
    if (!this.d.conversar) return void (await this.publicar(`${pila}, el asistente no está disponible ahora. Usa lymbika.com/dashboard/asistente.`));
    if (!this.puedeUsarModelo(wa)) return;
    try {
      const ctx = await this.contexto(wa);
      const r = await this.d.conversar(ctx, `[Mensaje de ${quien.nombre} en el grupo del equipo. Es su pregunta.]\n${texto}`);
      await this.publicar(limpiarRespuesta(r));
    } catch (error) {
      this.log({ evento: "error_responder", error: error instanceof Error ? error.message : String(error) });
      await this.publicar(`${pila}, no pude responder ahora. Intenta en un momento o usa el asistente en el dashboard.`);
    }
  }
}

// ── Resumen de la mañana ────────────────────────────────────────────────────

/** Día de la semana (0 = domingo) y minutos del día en Juárez. */
export function momentoJuarez(fecha: Date) {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: "America/Ciudad_Juarez", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(fecha);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(v("weekday"));
  return { dia, minutos: Number(v("hour")) * 60 + Number(v("minute")) };
}

/** ¿Toca publicar? Día hábil, desde la hora configurada y hasta 3 h después (si el servicio arrancó tarde). */
export function tocaResumen(c: ConfigGrupo["resumen"], fecha: Date) {
  const { dia, minutos } = momentoJuarez(fecha);
  const desde = c.hora * 60 + c.minuto;
  return c.activo && c.dias.includes(dia) && minutos >= desde && minutos < desde + 180;
}

/**
 * Una pasada del resumen: Strapi dice si ya salió hoy (sobrevive reinicios) y
 * da el texto (pendientes por persona y vencidos de 3+ días). Se marca como
 * enviado solo si Meta aceptó el mensaje.
 */
export async function pasadaResumen(
  c: ConfigGrupo,
  strapi: Pick<StrapiGrupo, "resumen" | "resumenEnviado">,
  agente: Pick<AgenteGrupo, "publicar">,
  ahora: Date,
): Promise<"fuera_de_horario" | "sin_grupo" | "ya_enviado" | "sin_pendientes" | "enviado"> {
  if (!c.grupoId) return "sin_grupo";
  if (!tocaResumen(c.resumen, ahora)) return "fuera_de_horario";
  const r = await strapi.resumen();
  if (!r || r.yaEnviado) return "ya_enviado";
  if (!r.texto) {
    await strapi.resumenEnviado();
    return "sin_pendientes";
  }
  const id = await agente.publicar(r.texto);
  if (!id) throw new Error("Meta no devolvió id del mensaje del resumen.");
  await strapi.resumenEnviado();
  return "enviado";
}

/** Revisa cada 5 min si toca el resumen. Devuelve la función para detenerlo. */
export function programarResumen(c: ConfigGrupo, strapi: StrapiGrupo, agente: AgenteGrupo) {
  let corriendo = false;
  const tic = async () => {
    if (corriendo) return;
    corriendo = true;
    try {
      const r = await pasadaResumen(c, strapi, agente, new Date());
      if (r === "enviado" || r === "sin_pendientes") console.log(JSON.stringify({ origen: "grupo", evento: "resumen", resultado: r }));
    } catch (error) {
      console.error(JSON.stringify({ origen: "grupo", evento: "error_resumen", error: error instanceof Error ? error.message : String(error) }));
    } finally {
      corriendo = false;
    }
  };
  const t = setInterval(tic, 5 * 60_000);
  t.unref();
  void tic();
  return () => clearInterval(t);
}
