/**
 * Preparar la cirugía con una sola entrada (fase 1 del agente proactivo, 28-dic-2026, Dr. Parra):
 * el cirujano escribe o dicta («L4-L5 izquierda, alérgica a penicilina, igual que la última vez»)
 * y aquí se acomoda. El médico no llena, confirma:
 *  - lo leído queda «por confirmar» y se guarda al momento (autoguardado);
 *  - lo que falta se pregunta una cosa a la vez, con botones, máximo 3 seguidas;
 *  - «Igual que la última vez» copia de su cirugía anterior con el mismo paquete solo lo que no es
 *    crítico (dieta, soluciones, cuidados y los «No aplica» de estudios). Medicamentos, dosis,
 *    alergias, lado y nivel nunca se copian ni se suponen;
 *  - «Que lo llene mi asistente / Lymbika» crea una tarea; al terminar, el médico la revisa.
 * Solo el cirujano del caso, con su interruptor encendido. Las escrituras del paquete pasan por sus
 * propias acciones (`llamar`), con la sesión del médico: mismos permisos y mismo registro.
 */

import { doctorDelUsuario, type DoctorAsignado } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { folioConsulta } from "../../consulta/utils/consulta";
import { contextoDeAsignacion, crearTareaServidor } from "../../operacion/utils/tareas";
import { llamar } from "../utils/llamar";
import { diaDe } from "../utils/cirugia-pasada";
import { CRITICOS, TIPO_AVISO, interruptorActivo, limpiarConfirmaciones, opKeyAviso, type Confirmacion, type Critico } from "../utils/avisos-medico";
import { NOMBRES, campos, confirmar, esColumna, leerClinico, preguntas, textos, validarAlergias, validarLado, validarNivel, type Valores } from "../utils/clinico-cirugia";

const CASE = "api::case.case" as any;
const CONSULTA = "api::consulta.consulta" as any;
const ESTUDIO = "api::estudio.estudio" as any;
const TAREA = "api::tarea.tarea" as any;
const ENTREGA = "api::entrega.entrega" as any;
const USER = "plugin::users-permissions.user";
const PAQUETES = "api::paquete-cirugia.paquete-cirugia";
const ID = /^[a-z0-9]{20,32}$/;
const DE_CASO: Critico[] = ["lado", "nivel"];

type Acceso = { userId: number; doctor: DoctorAsignado; nombre: string };

const primerNombre = (u: any) => String(u?.firstName || u?.username || "").trim().split(/\s+/)[0] || "Tu asistente";

export default ({ strapi }) => {
  async function acceso(ctx): Promise<Acceso | null> {
    const user = ctx.state.user;
    if (!user) {
      ctx.unauthorized();
      return null;
    }
    const doctor = await doctorDelUsuario(strapi, user.id);
    // Solo el médico (quien le asiste no confirma datos clínicos) y con su interruptor encendido.
    if (!doctor || doctor.asistente) {
      ctx.notFound("Caso no encontrado.");
      return null;
    }
    const doc = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctor.documentId }, select: ["slug"] });
    if (!interruptorActivo(doc?.slug)) {
      ctx.notFound("Caso no encontrado.");
      return null;
    }
    return { userId: user.id, doctor, nombre: doctor.doctorName };
  }

  /** Solo el cirujano del caso: los casos que refirió no se preparan aquí. */
  async function casoDelCirujano(a: Acceso, id: unknown) {
    if (typeof id !== "string" || !ID.test(id)) return null;
    return strapi.db.query(CASE).findOne({
      where: { documentId: id, selected_doctor: { documentId: a.doctor.documentId } },
      select: ["id", "documentId", "fullName", "caseNumber", "surgeryDate", "confirmacionesClinicas"],
      populate: { paqueteCirugia: { select: ["documentId", "package_label", "tituloTarjeta"], populate: { medical_service: { select: ["name"] } } }, medical_service: { select: ["documentId", "name"] } },
    });
  }

  const consultaDe = (caso: any) => strapi.db.query(CONSULTA).findOne({ where: { caso: caso.id }, orderBy: { id: "desc" }, select: ["id", "documentId", "alergias", "documentos", "confirmaciones"] });

  async function crearConsulta(caso: any, a: Acceso) {
    const ahora = new Date();
    const anio = Number(hoyLocal(ahora).slice(0, 4));
    for (let intento = 0; intento < 3; intento++) {
      const n = await strapi.db.query(CONSULTA).count({ where: { folio: { $startsWith: `CON-${anio}-` } } });
      try {
        await strapi.documents(CONSULTA).create({
          data: { folio: folioConsulta(anio, n + 1), fecha: ahora.toISOString(), autor: a.userId, estado: "borrador", pedidoEstado: "sin_pedido", caso: caso.documentId, pacienteNombre: caso.fullName ?? null, doctor: a.doctor.documentId } as any,
        });
        return consultaDe(caso);
      } catch (error: any) {
        if (!/unique/i.test(String(error?.message))) throw error;
      }
    }
    return null;
  }

  const indicacionesDe = (consulta: any) => (Array.isArray(consulta?.documentos) ? consulta.documentos.find((d: any) => d?.clave === "indicaciones_medicas") : null);

  function valoresDe(caso: any, consulta: any): Valores {
    const cc = caso.confirmacionesClinicas ?? {};
    const meds = indicacionesDe(consulta)?.datos?.medicamentos;
    return {
      lado: cc.valores?.lado ?? null,
      nivel: cc.valores?.nivel ?? null,
      alergias: consulta?.alergias ?? null,
      medicamentos: Array.isArray(meds) ? meds.map((m: any) => ({ nombre: String(m?.nombre ?? ""), dosis: String(m?.dosis ?? "") })).filter((m) => m.nombre) : [],
    };
  }

  const confirmacionesDe = (caso: any, consulta: any): Record<string, Confirmacion> => ({ ...(consulta?.confirmaciones ?? {}), ...(caso.confirmacionesClinicas?.confirmaciones ?? {}) });

  /** Guarda confirmaciones donde vive cada dato (lado y nivel en el caso; lo demás en la consulta). */
  async function guardarConfirmaciones(caso: any, consulta: any, conf: Record<string, Confirmacion>, valores?: { lado: string | null; nivel: string | null }, frases?: Record<string, string | null>) {
    const delCaso: Record<string, Confirmacion> = {};
    const deConsulta: Record<string, Confirmacion> = {};
    for (const k of CRITICOS) if (conf[k]) (DE_CASO.includes(k) ? delCaso : deConsulta)[k] = conf[k];
    const cc = caso.confirmacionesClinicas ?? {};
    await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { confirmacionesClinicas: { valores: valores ?? cc.valores ?? {}, confirmaciones: delCaso, frases: frases ?? cc.frases ?? {} } } });
    if (consulta) await strapi.db.query(CONSULTA).update({ where: { id: consulta.id }, data: { confirmaciones: deConsulta } });
  }

  /** Su cirugía anterior con el mismo paquete (o el mismo procedimiento), para «Igual que la última vez». */
  async function anterior(a: Acceso, caso: any) {
    const mismo = caso.paqueteCirugia?.documentId
      ? { paqueteCirugia: { documentId: caso.paqueteCirugia.documentId } }
      : caso.medical_service?.documentId
        ? { medical_service: { documentId: caso.medical_service.documentId } }
        : null;
    if (!mismo) return null;
    const previos = await strapi.db.query(CASE).findMany({
      where: { ...mismo, selected_doctor: { documentId: a.doctor.documentId }, id: { $ne: caso.id }, ...(process.env.NODE_ENV === "production" ? { isTest: { $ne: true } } : {}) },
      orderBy: { id: "desc" },
      limit: 5,
      select: ["id", "documentId", "fullName", "caseNumber"],
    });
    for (const p of previos) {
      const consulta = await consultaDe(p);
      const ind = indicacionesDe(consulta)?.datos;
      const noAplica = await strapi.db.query(ESTUDIO).findMany({ where: { caso: p.id, requisito: { $notNull: true }, estado: "no_aplica" }, select: ["requisito", "noAplicaMotivo"] });
      if (ind || noAplica.length) return { caso: p, indicaciones: ind ?? null, noAplica };
    }
    return null;
  }

  async function asistenteDe(a: Acceso) {
    return strapi.db.query(USER).findOne({ where: { asisteA: { documentId: a.doctor.documentId }, blocked: { $ne: true } }, select: ["id", "firstName", "lastName", "username"] });
  }

  /** El nivel solo se pide en cirugía de columna. */
  const aplicaNivel = (caso: any) => esColumna([caso.paqueteCirugia?.medical_service?.name, caso.paqueteCirugia?.tituloTarjeta, caso.paqueteCirugia?.package_label, caso.medical_service?.name]);

  async function vista(a: Acceso, caso: any) {
    const consulta = await consultaDe(caso);
    const v = valoresDe(caso, consulta);
    // Junto a las alergias leídas del texto va lo que él dijo, tal cual (nunca se confirma solo).
    const frases = caso.confirmacionesClinicas?.frases ?? {};
    const cs = campos(v, confirmacionesDe(caso, consulta), true, aplicaNivel(caso)).map((c) => (c.clave === "alergias" ? { ...c, frase: frases.alergias ?? null } : c));
    const prev = await anterior(a, caso);
    const asis = await asistenteDe(a);
    const encargo = await strapi.db.query(TAREA).findOne({ where: { opKey: `clinico:${caso.documentId}:indicaciones` }, select: ["estado", "vencimiento", "revisionMedico"], populate: { responsable: { select: ["firstName", "username"] } } });
    return {
      caso: caso.documentId,
      paciente: caso.fullName ?? null,
      campos: cs,
      preguntas: preguntas(cs),
      porConfirmar: cs.filter((c) => c.estado === "por_confirmar" && !["medicamentos", "dosis"].includes(c.clave)).map((c) => c.clave),
      igual: prev ? { desde: prev.caso.fullName ?? prev.caso.caseNumber ?? "tu cirugía anterior", folio: prev.caso.caseNumber ?? null, copia: [...(prev.indicaciones ? ["dieta, soluciones y cuidados"] : []), ...(prev.noAplica.length ? [`${prev.noAplica.length} estudio${prev.noAplica.length === 1 ? "" : "s"} que no aplicaron`] : [])] } : null,
      asistente: asis ? primerNombre(asis) : null,
      encargo: encargo ? { estado: encargo.estado, quien: primerNombre(encargo.responsable), vence: encargo.vencimiento ?? null, revision: encargo.revisionMedico ?? null } : null,
    };
  }

  return {
    async ver(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoDelCirujano(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      ctx.body = { data: await vista(a, caso) };
    },

    /**
     * Un solo POST para todo (autoguardado): `texto` (lo escrito o dictado), `lado`/`nivel`/`alergias`
     * (botón o lo que escribió), `confirmar` (datos a confirmar con su valor actual), `igual: true` y
     * `quien: "asistente" | "lymbika"` (que llene las indicaciones y él las revisa).
     */
    async guardar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      let caso = await casoDelCirujano(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      const b = ctx.request.body?.data ?? {};
      const avisos: string[] = [];

      // 1) Lo que dijo: lo leído del texto y lo que eligió con un botón (el botón gana).
      const leido = typeof b.texto === "string" && b.texto.trim() ? leerClinico(b.texto.slice(0, 2000)) : null;
      if (leido) avisos.push(...leido.avisos);
      const nuevo: { lado?: string | null; nivel?: string | null; alergias?: string | null } = {};
      if (leido?.lado) nuevo.lado = leido.lado;
      const conNivel = aplicaNivel(caso);
      if (leido?.nivel && conNivel) nuevo.nivel = leido.nivel;
      // Alergias: lo leído con certeza queda «por confirmar»; con duda se deja vacío («Falta») aunque
      // antes hubiera otro valor, y se le pide que lo escriba. La frase original se guarda para mostrarla.
      let fraseAlergias: string | null | undefined;
      if (leido?.fraseAlergias) {
        fraseAlergias = leido.fraseAlergias;
        nuevo.alergias = leido.alergias ?? null;
      }
      if ("lado" in b) {
        const l = validarLado(b.lado);
        if (l === undefined) return ctx.badRequest("Lado no válido.");
        nuevo.lado = l;
      }
      if ("nivel" in b && conNivel) {
        const n = validarNivel(b.nivel);
        if (n === undefined) return ctx.badRequest("No entendí el nivel. Escríbelo como L4-L5.");
        nuevo.nivel = n;
      }
      if ("alergias" in b) {
        const al = validarAlergias(b.alergias);
        if (al === undefined) return ctx.badRequest("Alergias no válidas.");
        nuevo.alergias = al;
        fraseAlergias = null; // lo eligió o escribió él: ya no hay frase leída
      }
      const confirmarPedido = Array.isArray(b.confirmar) ? b.confirmar.filter((k: unknown): k is Critico => typeof k === "string" && (CRITICOS as readonly string[]).includes(k) && (k !== "nivel" || conNivel)) : [];
      if (b.quien != null && b.quien !== "asistente" && b.quien !== "lymbika") return ctx.badRequest("Quién lo llena no es válido.");

      let consulta = await consultaDe(caso);
      // Vaciar alergias sin consulta no necesita abrir una.
      if (!consulta && "alergias" in nuevo && nuevo.alergias == null) delete nuevo.alergias;
      if (!consulta && ("alergias" in nuevo || b.igual === true)) consulta = await crearConsulta(caso, a);
      if (!consulta && "alergias" in nuevo) return ctx.serviceUnavailable("No se pudo abrir la consulta del caso. No se guardó nada; intenta de nuevo.");

      // 2) Autoguardado. Si un valor cambia, su confirmación se borra y se pide otra vez.
      const antes = valoresDe(caso, consulta);
      const despues: Valores = { ...antes, ...nuevo } as Valores;
      const cc = caso.confirmacionesClinicas ?? {};
      const valoresCaso = { lado: despues.lado ?? null, nivel: despues.nivel ?? null };
      if ("alergias" in nuevo && consulta && (consulta.alergias ?? null) !== (nuevo.alergias ?? null)) {
        await strapi.db.query(CONSULTA).update({ where: { id: consulta.id }, data: { alergias: nuevo.alergias } });
        consulta = { ...consulta, alergias: nuevo.alergias };
      }
      let conf = limpiarConfirmaciones(confirmacionesDe(caso, consulta), textos(despues));
      if (confirmarPedido.length) {
        const r = confirmar(conf, despues, confirmarPedido, { id: a.userId, nombre: a.nombre });
        conf = r.confirmaciones;
        const vacios = confirmarPedido.filter((k) => !r.hechos.includes(k));
        if (vacios.length) avisos.push(`Falta ${vacios.map((k) => NOMBRES[k].toLowerCase()).join(", ")}: no se confirma vacío.`);
      }
      await guardarConfirmaciones(caso, consulta, conf, { ...cc.valores, ...valoresCaso }, fraseAlergias !== undefined ? { ...(cc.frases ?? {}), alergias: fraseAlergias } : undefined);

      // 3) «Igual que la última vez»: solo lo que no es crítico.
      let copiado: string[] = [];
      if (b.igual === true || leido?.igual) {
        const prev = await anterior(a, caso);
        if (!prev) avisos.push("No encontré una cirugía tuya anterior con este paquete para copiar.");
        else {
          if (prev.indicaciones) {
            const actual = indicacionesDe(await consultaDe(caso))?.datos ?? {};
            const res = await llamar(strapi, PAQUETES, "documento", { id: a.userId }, { caso: caso.documentId, clave: "indicaciones_medicas" }, {
              // Los medicamentos (y sus dosis) se quedan como estaban: nunca se copian.
              datos: { dieta: prev.indicaciones.dieta ?? "", soluciones: prev.indicaciones.soluciones ?? [], cuidados: prev.indicaciones.cuidados ?? [], medicamentos: actual.medicamentos ?? [] },
            });
            if (res.status === 200) copiado.push("dieta, soluciones y cuidados");
            else if (res.status !== 404) avisos.push(res.mensaje ?? "No se pudieron copiar las indicaciones.");
          }
          for (const e of prev.noAplica) {
            const res = await llamar(strapi, PAQUETES, "requisito", { id: a.userId }, { caso: caso.documentId, clave: e.requisito }, { estado: "no_aplica", motivo: `Igual que la última vez (${prev.caso.caseNumber ?? "cirugía anterior"}).` });
            if (res.status === 200) copiado.push(e.requisito);
          }
          const n = copiado.filter((x) => x !== "dieta, soluciones y cuidados").length;
          copiado = [...(copiado.includes("dieta, soluciones y cuidados") ? ["dieta, soluciones y cuidados"] : []), ...(n ? [`${n} estudio${n === 1 ? "" : "s"} que no aplica${n === 1 ? "" : "n"}`] : [])];
        }
      }

      // 4) «Que lo llene mi asistente / Lymbika»: las indicaciones; al terminar, las revisa él.
      let encargado: string | null = null;
      if (b.quien) {
        const hoy = hoyLocal();
        let responsableFijoId: number | undefined;
        if (b.quien === "asistente") {
          const asis = await asistenteDe(a);
          if (!asis) return ctx.badRequest("No tienes asistente registrado. Lo puede llenar Lymbika.");
          responsableFijoId = asis.id;
          encargado = primerNombre(asis);
        }
        const vence = caso.surgeryDate ? [sumarDias(hoy, 1), sumarDias(diaDe(caso.surgeryDate)!, -1)].sort()[0] : sumarDias(hoy, 1);
        const titulo = `Llenar indicaciones médicas de ${caso.fullName ?? "su paciente"} (las revisa ${a.nombre})`.slice(0, 200);
        const alta = await crearTareaServidor(
          strapi,
          {
            casoDocumentId: caso.documentId,
            titulo,
            tipo: "logistica_quirurgica",
            vencimiento: vence < hoy ? hoy : vence,
            origen: "medico",
            motivo: `Lo pidió ${a.nombre}. Abrir: /dashboard/asistente/cirugia/${caso.documentId}. Medicamentos y dosis según lo que indique el médico; no copiar de otro paciente.`.slice(0, 1000),
            opKey: `clinico:${caso.documentId}:indicaciones`,
            autorId: a.userId,
            ...(responsableFijoId ? { responsableFijoId } : {}),
          },
          await contextoDeAsignacion(strapi, hoy),
        );
        const t = await strapi.db.query(TAREA).findOne({ where: { documentId: alta.documentId }, select: ["id"], populate: { responsable: { select: ["firstName", "username"] } } });
        if (t) await strapi.db.query(TAREA).update({ where: { id: t.id }, data: { revisionMedico: "pendiente" } });
        encargado = encargado ?? (t?.responsable ? primerNombre(t.responsable) : "Lymbika");
        // El aviso en su Inicio dice en qué va y, al terminar, le pide revisarlo.
        try {
          await strapi.db.query(ENTREGA).create({
            data: {
              tipo: TIPO_AVISO,
              destinatario: a.userId,
              fecha: hoy,
              titulo: `Indicaciones de ${caso.fullName ?? "tu paciente"}`.slice(0, 200),
              contenido: {
                clave: `ind:${caso.documentId}`,
                texto: `Indicaciones de ${caso.fullName ?? "tu paciente"}`,
                detalle: "Las llena " + (b.quien === "asistente" ? encargado : "Lymbika") + "; tú las revisas.",
                preparado: "",
                href: `/dashboard/asistente/cirugia/${caso.documentId}`,
                accion: { tipo: "tarea", tipoTrabajo: "logistica_quirurgica", titulo },
                caso: caso.documentId,
                paciente: caso.fullName ?? null,
                revision: true,
                que: "las indicaciones",
                prioridad: 2,
              },
              correo: "solo_panel",
              estadoAviso: "en_curso",
              tarea: t?.id ?? null,
              opKey: opKeyAviso(a.doctor.documentId, `ind:${caso.documentId}`),
            },
          });
        } catch (error: any) {
          if (!/unique/i.test(String(error?.message))) throw error;
        }
      }

      caso = await casoDelCirujano(a, caso.documentId);
      ctx.body = { data: { ...(await vista(a, caso)), avisos, copiado, encargado } };
    },
  };
};
