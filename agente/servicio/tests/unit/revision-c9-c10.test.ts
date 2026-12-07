/**
 * Revisión de Adrián, C9 y C10 (sin Strapi ni modelo):
 * - C9: el equipo de las rutinas exige un rol del equipo (el que lee casos).
 * - C10: el correo de las rutinas lleva folio y conteos; títulos de tareas,
 *   próximas acciones y tipos de estudio, solo en el panel.
 */

import { describe, expect, it } from "vitest";
import { cargarEquipo, type Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import { brief, excepciones } from "../../../../src/api/operacion/utils/rutinas.ts";
import { avisoVencidosPersona } from "../../../../src/api/operacion/utils/vencidos.ts";
import { paraCorreo, enCorreo } from "../../../../src/api/operacion/utils/modo-correo.ts";
import { aHtml } from "../../../../src/api/operacion/utils/entregar.ts";
import { aTexto } from "../../../../src/api/operacion/utils/rutinas.ts";
import { combinarProyectos } from "../../../../src/api/operacion/utils/proyectos.ts";
import type { CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-10";
const AHORA = new Date("2026-12-10T16:00:00.000Z");

const marco: Miembro = {
  id: 2, documentId: "u2", nombre: "Marco", email: null, horasJornada: 8, inicio: "09:00", fin: "17:00",
  bloque: false, areas: ["seguimiento", "cotizaciones"], nivel: "operativo", whatsapp: null, veConfidencial: false,
};

let n = 0;
const tarea = (extra: Partial<TareaOp>): TareaOp => ({
  documentId: `t${++n}`, titulo: `Tarea ${n}`, estado: "pendiente", tipo: "seguimiento", confidencial: false, prioridad: "normal",
  vencimiento: HOY, minutos: 30, responsableId: 2, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null,
  bloqueadaDesde: null, iniciadaEn: null, origen: null, opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-12-01T10:00:00.000Z",
  ...extra,
});
const caso = (extra: Partial<CasoOp>): CasoOp => ({
  id: ++n, documentId: `c${n}`, folio: `LYM-TEST-C${n}`, estado: "in_assessment", abierto: true, priority: "normal", emergencyFlag: false,
  nextAction: null, ownerId: 2, coordinadorId: null, nextActionDue: null, nextReviewDate: null, blocker: null, surgeryDate: null,
  surgeryDateConfirmed: false, quotePresented: false, surgeryIndicated: null, intent: null, channel: "whatsapp", closeReason: null,
  especialista: null, hospital: null, especialidad: null, createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-09T10:00:00.000Z", ultimaActividad: null,
  ...extra,
});
const snap = (extra: Partial<Snapshot>): Snapshot => ({
  casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: [], proyectos: combinarProyectos(null), ...extra,
});

describe("C9: cargarEquipo exige el rol del equipo", () => {
  function strapiFalso(roles: number[], usuarios: any[]) {
    const consultas: any[] = [];
    return {
      consultas,
      db: {
        query: (uid: string) => ({
          findMany: async (q: any) => {
            consultas.push({ uid, where: q.where });
            if (uid === "plugin::users-permissions.permission") return roles.map((id) => ({ role: { id } }));
            const permitidos: number[] = q.where.role?.id?.$in ?? [];
            return usuarios.filter((u) => permitidos.includes(u.role) && !u.blocked && u.horasJornada != null);
          },
        }),
      },
    };
  }
  const u = (id: number, role: number, extra = {}) => ({ id, documentId: `u${id}`, firstName: `P${id}`, role, horasJornada: 8, ...extra });

  it("quien dejó el equipo (sin rol del equipo, no bloqueado) ya no entra", async () => {
    const s = strapiFalso([3], [u(1, 3), u(2, 1), u(3, 3, { blocked: true })]);
    const equipo = await cargarEquipo(s);
    expect(equipo.map((m) => m.id)).toEqual([1]);
    const q = s.consultas.find((c) => c.uid === "plugin::users-permissions.user");
    expect(q.where).toMatchObject({ horasJornada: { $notNull: true }, blocked: { $ne: true }, role: { id: { $in: [3] } } });
  });

  it("sin ningún rol con acceso a casos, nadie", async () => {
    expect(await cargarEquipo(strapiFalso([], [u(1, 3)]))).toEqual([]);
  });
});

describe("C10: correo con folio y conteos; el detalle, en el panel", () => {
  const titulo = "Llamar a María López por sangrado";
  const s = snap({
    casos: [
      caso({ documentId: "cx", folio: "LYM-TEST-X1", nextAction: "Confirmar con María si ya tiene la biopsia", nextActionDue: HOY }),
      caso({ documentId: "cy", folio: "LYM-TEST-Y1", estado: "scheduled", surgeryDate: "2026-12-12T15:00:00.000Z" }),
    ],
    tareas: [
      tarea({ titulo, folio: "LYM-TEST-X1", casoDocumentId: "cx" }),
      tarea({ titulo: "Revisar nómina de Ana", tipo: "nomina", confidencial: true, vencimiento: "2026-12-08" }),
      tarea({ titulo: `Bloqueo con ${titulo}`, estado: "bloqueada", folio: "LYM-TEST-X1", casoDocumentId: "cx" }),
    ],
    estudios: [{ documentId: "e1", casoDocumentId: "cy", folio: "LYM-TEST-Y1", tipo: "Biopsia de mama", estado: "solicitado", fechaPrometida: "2026-12-05", requeridoParaCirugia: true, responsableId: 2 } as any],
  });

  it("panel con detalle; correo sin títulos, próximas acciones ni tipos de estudio", () => {
    const panel = brief(marco, s, HOY, AHORA)!;
    const correo = paraCorreo(() => brief(marco, s, HOY, AHORA))!;
    expect(enCorreo()).toBe(false);
    expect(aTexto(panel)).toContain(titulo);
    expect(aTexto(panel)).toContain("Biopsia");
    const cuerpo = aTexto(correo) + aHtml(correo, "brief", "Marco");
    for (const libre of ["María", "sangrado", "biopsia", "Biopsia", "nómina", "Ana"]) expect(cuerpo).not.toContain(libre);
    expect(cuerpo).toContain("LYM-TEST-X1");
    expect(correo.items.length).toBe(panel.items.length);
  });

  it("excepciones y vencidos también", () => {
    for (const r of [paraCorreo(() => excepciones(marco, s, HOY)), paraCorreo(() => avisoVencidosPersona(marco, s, HOY))]) {
      if (!r) continue;
      expect(aTexto(r)).not.toMatch(/María|sangrado|nómina/);
    }
  });
});
