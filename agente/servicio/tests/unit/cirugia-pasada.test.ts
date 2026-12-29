/** «¿Ya se realizó?» (28-dic-2026): día de Ciudad Juárez y tareas que se proponen cerrar. */
import { describe, expect, it } from "vitest";
import { diaDe, leerRespuestaRealizada, preguntarRealizada, tareasPreoperatorias, type TareaAbierta } from "../../../../src/api/entrega/utils/cirugia-pasada.ts";

describe("día de Ciudad Juárez (surgeryDate se guarda en UTC)", () => {
  it("17:30 y 23:00 de Juárez son ese día, aunque en UTC ya sea el siguiente", () => {
    expect(diaDe("2026-12-28T00:30:00.000Z")).toBe("2026-12-27"); // 17:30 del 27 (UTC−7)
    expect(diaDe("2026-12-28T06:00:00.000Z")).toBe("2026-12-27"); // 23:00 del 27
    expect(diaDe("2026-07-15T05:00:00.000Z")).toBe("2026-07-14"); // 23:00 del 14 en verano (UTC−6)
    expect(diaDe("2026-12-26")).toBe("2026-12-26");
    expect(diaDe(null)).toBeNull();
  });
  it("no pregunta antes de tiempo y «Sí, ese día» guarda el día de Juárez", () => {
    const hoy = "2026-12-28";
    // Hoy a las 17:30 de Juárez (en UTC ya es el 29): todavía no.
    expect(preguntarRealizada({ surgeryDate: "2026-12-29T00:30:00.000Z", estado: "scheduled" }, hoy)).toBe(false);
    // Ayer a las 23:00 de Juárez (en UTC es hoy): ya se pregunta, y es el día de ayer.
    const ayer23 = { surgeryDate: "2026-12-28T06:00:00.000Z", estado: "scheduled" };
    expect(preguntarRealizada(ayer23, hoy)).toBe(true);
    expect(leerRespuestaRealizada({ respuesta: "si_ese_dia" }, ayer23, hoy)).toMatchObject({ realizadaEn: "2026-12-27" });
    // Respondido como reprogramada para ese día: ya no.
    expect(preguntarRealizada({ ...ayer23, registro: [{ respuesta: "reprogramada", fechaCirugia: "2026-12-27", por: 1, nombre: "x", origen: "operacion", en: "" }] }, hoy)).toBe(false);
  });
});

describe("tareas que se proponen cerrar", () => {
  const t = (titulo: string, tipoTrabajo = "logistica_quirurgica", extra: Partial<TareaAbierta> = {}): TareaAbierta => ({ documentId: titulo, titulo, tipoTrabajo, estado: "pendiente", ...extra });
  it("propone lo preoperatorio marcado; lo que sirve al salir o después, nunca", () => {
    const r = tareasPreoperatorias([
      t("Confirmar quirófano y valoración preanestésica"),
      t("Coordinar cirugía"),
      t("Programar egreso y alta"),
      t("Traslado de regreso a casa"),
      t("Devolver equipo de osteosíntesis"),
      t("Entregar material al proveedor"),
      t("Medicamentos para el alta"),
      t("Tramitar incapacidad"),
      t("Reembolso del seguro"),
      t("Enviar pieza a patología"),
      t("Cobrar anticipo", "pagos"),
      t("Pedir resultado", "estudio"),
      t("Seguimiento a 7 días", "seguimiento"),
      t("Hablar con la familia"),
      t("Comprar algo", "agenda"),
    ]);
    expect(r.filter((x) => x.marcada).map((x) => x.titulo)).toEqual(["Confirmar quirófano y valoración preanestésica", "Coordinar cirugía"]);
    // El tipo logística solo no basta: en duda, desmarcada.
    expect(r.filter((x) => !x.marcada).map((x) => x.titulo)).toEqual(["Hablar con la familia"]);
  });
  it("cerradas o con estudio ligado, no", () => {
    expect(tareasPreoperatorias([t("Confirmar quirófano", "logistica_quirurgica", { estado: "hecha" }), t("Conseguir resonancia", "logistica_quirurgica", { estudio: { documentId: "e1" } })])).toEqual([]);
  });
});
