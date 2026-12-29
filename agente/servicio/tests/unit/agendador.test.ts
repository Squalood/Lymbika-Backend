/** Agendador de citas en línea (api/cita): horas libres, validación, folio y calendario. */
import { describe, expect, it } from "vitest";
import {
  agendaDesdeRegistro,
  archivoIcs,
  comoOcupados,
  estaLibre,
  fechaLegible,
  horasLibres,
  instante,
  reloj,
  siguienteFolio,
  validarSolicitud,
  type Agenda,
} from "../../../../src/api/cita/utils/agendador.ts";

// Lunes 21-dic-2026, 11:00 en Ciudad Juárez (UTC−7 en invierno).
const AHORA = new Date("2026-12-21T18:00:00Z");

const registro = {
  enLinea: true,
  zona: "America/Ciudad_Juarez",
  horario: [
    { dia: "martes", inicio: "15:00:00.000", fin: "20:00:00.000" },
    { dia: "jueves", inicio: "09:00:00.000", fin: "11:00:00.000" },
    { dia: "jueves", inicio: "16:00:00.000", fin: "17:00:00.000" },
  ],
  duracionMin: null,
  anticipacionMin: 120,
  diasAdelante: 30,
  bloqueos: [],
};

const agenda = (cambios: Partial<Agenda> = {}): Agenda => ({ ...(agendaDesdeRegistro(registro, 30) as Agenda), ...cambios });

describe("agendador: reloj del consultorio", () => {
  it("convierte fecha y hora de Juárez a instante y de regreso", () => {
    expect(instante("2026-12-22", "15:00", "America/Ciudad_Juarez").toISOString()).toBe("2026-12-22T22:00:00.000Z");
    expect(instante("2026-07-21", "15:00", "America/Ciudad_Juarez").toISOString()).toBe("2026-07-21T21:00:00.000Z");
    expect(reloj(new Date("2026-12-22T22:00:00Z"), "America/Ciudad_Juarez")).toEqual({ fecha: "2026-12-22", hora: "15:00" });
    expect(fechaLegible("2026-12-22", "16:30")).toBe("martes 22 de diciembre, 4:30 p. m.");
  });
});

describe("agendador: agenda desde Strapi", () => {
  it("toma el horario del admin y la duración de la tarifa si la agenda no tiene", () => {
    const a = agendaDesdeRegistro(registro, 45)!;
    expect(a.duracion).toBe(45);
    expect(a.horario[0]).toEqual({ dia: 2, inicio: "15:00", fin: "20:00" });
    expect(agendaDesdeRegistro({ ...registro, duracionMin: 20 }, 45)!.duracion).toBe(20);
    expect(agendaDesdeRegistro(registro, null)!.duracion).toBe(30);
  });

  it("sin agenda en línea o sin horario no ofrece nada", () => {
    expect(agendaDesdeRegistro({ ...registro, enLinea: false }, 30)).toBeNull();
    expect(agendaDesdeRegistro({ ...registro, horario: [] }, 30)).toBeNull();
    expect(agendaDesdeRegistro({ ...registro, horario: [{ dia: "martes", inicio: "20:00", fin: "15:00" }] }, 30)).toBeNull();
  });
});

describe("agendador: horas libres", () => {
  it("no ofrece la hora de una cita que está en un caso", () => {
    const caso = { inicio: instante("2026-12-22", "16:00", "America/Ciudad_Juarez").toISOString(), duracion: null };
    const cita = { inicio: instante("2026-12-22", "17:00", "America/Ciudad_Juarez").toISOString(), duracion: 30 };
    const ocupados = comoOcupados([cita, caso, { inicio: "sin fecha", duracion: null }], 30);
    expect(ocupados).toHaveLength(2);
    const [dia] = horasLibres(agenda(), ocupados, "2026-12-22", 1, AHORA);
    expect(dia.horas).toEqual(["15:00", "15:30", "16:30", "17:30", "18:00", "18:30", "19:00", "19:30"]);
    expect(estaLibre(agenda(), ocupados, "2026-12-22", "16:00", AHORA)).toBe(false);
  });

  it("parte cada bloque en consultas que caben completas", () => {
    const dias = horasLibres(agenda(), [], "2026-12-22", 1, AHORA);
    expect(dias).toEqual([
      { fecha: "2026-12-22", horas: ["15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30"] },
    ]);
  });

  it("junta los dos turnos de un día y salta los días sin consulta", () => {
    const dias = horasLibres(agenda(), [], "2026-12-23", 2, AHORA); // miércoles sin consulta, jueves dos turnos
    expect(dias).toEqual([{ fecha: "2026-12-24", horas: ["09:00", "09:30", "10:00", "10:30", "16:00", "16:30"] }]);
  });

  it("respeta la anticipación mínima y los días hacia adelante", () => {
    const martes1530 = new Date("2026-12-22T21:10:00Z"); // 14:10 en Juárez: con 2 h, la primera es 16:30
    expect(horasLibres(agenda(), [], "2026-12-22", 1, martes1530)[0].horas[0]).toBe("16:30");
    expect(horasLibres(agenda({ diasAdelante: 2 }), [], "2026-12-22", 10, AHORA).map((d) => d.fecha)).toEqual(["2026-12-22"]);
  });

  it("quita las horas apartadas, las que se empalman y las bloqueadas", () => {
    const ocupados = [{ inicio: instante("2026-12-22", "16:00", "America/Ciudad_Juarez"), duracion: 45 }];
    const bloqueos = [{ inicio: instante("2026-12-22", "18:00", "America/Ciudad_Juarez"), fin: instante("2026-12-22", "20:00", "America/Ciudad_Juarez") }];
    const [dia] = horasLibres(agenda({ bloqueos }), ocupados, "2026-12-22", 1, AHORA);
    expect(dia.horas).toEqual(["15:00", "15:30", "17:00", "17:30"]);
    expect(estaLibre(agenda({ bloqueos }), ocupados, "2026-12-22", "16:30", AHORA)).toBe(false);
    expect(estaLibre(agenda({ bloqueos }), ocupados, "2026-12-22", "17:00", AHORA)).toBe(true);
    expect(estaLibre(agenda(), [], "2026-12-22", "15:10", AHORA)).toBe(false); // fuera de la rejilla
  });
});

describe("agendador: solicitud de la página", () => {
  const base = { doctor: "dra-sintetica", fecha: "2026-12-22", hora: "15:00", nombre: "Paciente Sintética", telefono: "656 000 0000", consentimiento: true };

  it("limpia lo que manda la página", () => {
    const r = validarSolicitud({ ...base, paraQuien: "familiar", motivo: "  Me salió la   creatinina alta ", origen: "landing_medico", pagina: "https://www.ejemplo.com/horario" });
    expect("solicitud" in r && r.solicitud).toMatchObject({ paraQuien: "familiar", motivo: "Me salió la creatinina alta", origen: "landing_medico", pagina: "https://www.ejemplo.com/horario", correo: null });
    const sinOrigen = validarSolicitud({ ...base, origen: "otro", paraQuien: "vecino", pagina: "javascript:alert(1)" });
    expect("solicitud" in sinOrigen && sinOrigen.solicitud).toMatchObject({ origen: "landing_medico", paraQuien: null, pagina: null });
  });

  it("rechaza con un mensaje para el paciente", () => {
    expect(validarSolicitud({ ...base, website: "bot" })).toEqual({ error: "Solicitud inválida." });
    expect(validarSolicitud({ ...base, telefono: "12345" })).toEqual({ error: "Escribe un teléfono o WhatsApp de 10 dígitos." });
    expect(validarSolicitud({ ...base, consentimiento: "sí" })).toEqual({ error: "Necesitamos tu autorización para contactarte." });
    expect(validarSolicitud({ ...base, correo: "no-es-correo" })).toEqual({ error: "Revisa tu correo o déjalo vacío." });
    expect(validarSolicitud({ ...base, hora: "25:00" })).toEqual({ error: "Elige un día y una hora." });
    expect(validarSolicitud({ ...base, doctor: "../admin" })).toEqual({ error: "Falta el médico." });
  });
});

describe("agendador: folio y calendario", () => {
  it("numera por año", () => {
    expect(siguienteFolio(null, 2026)).toBe("CITA-2026-000001");
    expect(siguienteFolio("CITA-2026-000041", 2026)).toBe("CITA-2026-000042");
    expect(siguienteFolio("CITA-2026-000041", 2027)).toBe("CITA-2027-000001");
  });

  it("arma el .ics en UTC y escapa comas", () => {
    const ics = archivoIcs(
      { folio: "CITA-2026-000001", inicio: new Date("2026-12-22T22:00:00Z"), duracion: 30, titulo: "Cita con la Dra. Sintética", lugar: "Consultorio 1, Hospital X", descripcion: "Folio CITA-2026-000001." },
      AHORA
    );
    expect(ics).toContain("DTSTART:20261222T220000Z");
    expect(ics).toContain("DTEND:20261222T223000Z");
    expect(ics).toContain("LOCATION:Consultorio 1\\, Hospital X");
    expect(ics.split("\r\n")[0]).toBe("BEGIN:VCALENDAR");
  });
});
