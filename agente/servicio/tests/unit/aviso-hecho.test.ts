/** «ya envié los PNOs…» en el grupo, estado del equipo. */
import { describe, expect, it } from "vitest";
import { AVISO_HECHO as AVISO_STRAPI, partesDelAviso, tareaDelAviso, textoAvisoHecho } from "../../../../src/api/operacion/utils/pm-grupo.ts";
import { AVISO_HECHO } from "../../src/grupo/pm.ts";
import { estadoEquipo } from "../../../../src/api/operacion/utils/estado-equipo.ts";

const tareas = [
  { documentId: "a", titulo: "PNOs de la farmacia" },
  { documentId: "b", titulo: "Libro de control de antibióticos" },
  { documentId: "c", titulo: "Bitácoras de temperatura" },
  { documentId: "d", titulo: "Regulaciones sanitarias: aviso de funcionamiento" },
];

describe("aviso de algo terminado", () => {
  it("las dos expresiones (servicio y Strapi) reconocen lo mismo", () => {
    for (const t of ["ya envié los PNOs", "Ya quedó el libro", "listo lo del aviso", "ya mandé la cotización"]) {
      expect(AVISO_HECHO.test(t)).toBe(true);
      expect(AVISO_STRAPI.test(t)).toBe(true);
    }
    for (const t of ["ya voy", "mañana lo mando", "hoy: llamar a Ana"]) {
      expect(AVISO_HECHO.test(t)).toBe(AVISO_STRAPI.test(t));
    }
  });

  it("parte el aviso y cruza cada parte con su pendiente", () => {
    const partes = partesDelAviso("ya envié pnos, regulaciones y libro de antibiotico");
    expect(partes).toEqual(["pnos", "regulaciones", "libro de antibiotico"]);
    expect(tareaDelAviso(partes[0], tareas)?.tarea.documentId).toBe("a");
    expect(tareaDelAviso(partes[1], tareas)?.tarea.documentId).toBe("d");
    expect(tareaDelAviso(partes[2], tareas)?.tarea.documentId).toBe("b");
  });

  it("sin coincidencia clara no cierra nada", () => {
    expect(tareaDelAviso("el paciente de la mañana", tareas)).toBeNull();
    expect(tareaDelAviso("de", tareas)).toBeNull();
  });

  it("acuse", () => {
    expect(textoAvisoHecho("Adilene", ["PNOs de la farmacia"], [])).toBe("Adilene, lo marqué como hecho: «PNOs de la farmacia». Si no era eso, avísame.");
  });
});

describe("estado del equipo", () => {
  const m = (id: number, nombre: string, nivel = "operativo") => ({ id, documentId: `m${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel, veConfidencial: false, whatsapp: null }) as any;
  it("una fila por persona con jornada (sin dirección), atorados primero", () => {
    const HOY = "2026-12-17";
    const s: any = {
      casos: [], estudios: [], entregasHoy: [], facturas: null,
      actividades: [{ autorId: 2, fecha: "2026-12-17T16:00:00.000Z", casoDocumentId: "", folio: "", tipo: "captura", cambios: null }],
      tareas: [
        { documentId: "t1", titulo: "Landing", estado: "pendiente", vencimiento: "2026-11-30", responsableId: 1, confidencial: false, completadaEn: null, iniciadaEn: null },
        { documentId: "t2", titulo: "Citas", estado: "hecha", vencimiento: HOY, responsableId: 2, confidencial: false, completadaEn: "2026-12-17T17:00:00.000Z", iniciadaEn: null },
      ],
    };
    const filas = estadoEquipo(s, [m(1, "Adrián Castro"), m(2, "Marco Pérez"), m(9, "Dr. Parra", "direccion")], HOY, new Map([[2, { items: [{ n: 1, tarea: "t2", preguntadoEn: null, respondidoEn: null, respuesta: null }] }]]));
    expect(filas.map((f) => f.persona)).toEqual(["Adrián Castro", "Marco Pérez"]);
    expect(filas[0]).toMatchObject({ plan: null, vencidas: 1, masAtrasada: { titulo: "Landing", dias: 17 }, cerradas7: 0 });
    expect(filas[1]).toMatchObject({ plan: 1, cerradasHoy: 1, ultimaActividad: "2026-12-17T17:00:00.000Z" });
  });
});
