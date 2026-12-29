/** Citas apartadas desde las páginas de farmacia: hora de la farmacia, validación y choques. */
import { describe, expect, it } from "vitest";
import { chocaCon, fechaLegible, instanteEn, marcasOcupadas, relojLocal, validarCita } from "../../../../src/api/case/utils/cita-web.ts";
import { choqueConApartadas } from "../../src/servicios/triage.ts";
import { armarComprobante } from "../../../../src/api/case/utils/correo-cita.ts";

const AHORA = new Date("2026-12-19T18:00:00Z"); // 12:00 en Delicias, 11:00 en Juárez
const base = { doctor: "dr-sintetico-a", fecha: "2026-12-20", hora: "11:40", zona: "America/Chihuahua", duracion: 20, nombre: "Paciente Sintética", telefono: "6390000000", consentimiento: true };

describe("citas desde la página de la farmacia", () => {
  it("convierte el reloj de la farmacia a instante según su zona", () => {
    // Delicias es UTC−6 todo el año; Juárez en invierno UTC−7 y en verano UTC−6.
    expect(instanteEn("2026-12-20", "11:40", "America/Chihuahua").toISOString()).toBe("2026-12-20T17:40:00.000Z");
    expect(instanteEn("2026-12-20", "11:40", "America/Ciudad_Juarez").toISOString()).toBe("2026-12-20T18:40:00.000Z");
    expect(instanteEn("2026-07-20", "11:40", "America/Ciudad_Juarez").toISOString()).toBe("2026-07-20T17:40:00.000Z");
    expect(relojLocal(new Date("2026-12-20T17:40:00Z"), "America/Chihuahua")).toBe("2026-12-20T11:40");
  });

  it("valida lo que manda la página", () => {
    const ok = validarCita({ ...base, paraQuien: "Para mí", pagina: "/rc-farma-delicias" }, AHORA);
    expect("error" in ok).toBe(false);
    if (!("error" in ok)) {
      expect(ok.cita).toMatchObject({ paraQuien: "Para mí", pagina: "/rc-farma-delicias", duracion: 20 });
      expect(ok.inicio.toISOString()).toBe("2026-12-20T17:40:00.000Z");
    }
    expect(validarCita({ ...base, nombre: "" }, AHORA)).toHaveProperty("error");
    expect(validarCita({ ...base, telefono: "123" }, AHORA)).toHaveProperty("error");
    expect(validarCita({ ...base, consentimiento: false }, AHORA)).toHaveProperty("error");
    expect(validarCita({ ...base, zona: "Europe/Madrid" }, AHORA)).toHaveProperty("error");
    expect(validarCita({ ...base, website: "spam" }, AHORA)).toHaveProperty("error");
    expect(validarCita({ ...base, hora: "25:00" }, AHORA)).toHaveProperty("error");
    // Ya pasó o falta menos de media hora; demasiado lejos.
    expect(validarCita({ ...base, fecha: "2026-12-19", hora: "12:10" }, AHORA)).toHaveProperty("error");
    expect("error" in validarCita({ ...base, fecha: "2026-12-19", hora: "12:40" }, AHORA)).toBe(false);
    expect(validarCita({ ...base, fecha: "2027-02-01" }, AHORA)).toHaveProperty("error");
    // Lo que no está en la lista no se guarda.
    const raro = validarCita({ ...base, paraQuien: "<script>", pagina: "https://otro.com" }, AHORA);
    if (!("error" in raro)) expect(raro.cita).toMatchObject({ paraQuien: null, pagina: null });
  });

  it("el correo es opcional y se valida si viene", () => {
    const sin = validarCita(base, AHORA);
    if (!("error" in sin)) expect(sin.cita.correo).toBeNull();
    const con = validarCita({ ...base, correo: "  Paciente@Ejemplo.MX " }, AHORA);
    expect("error" in con).toBe(false);
    if (!("error" in con)) expect(con.cita.correo).toBe("paciente@ejemplo.mx");
    expect(validarCita({ ...base, correo: "no-es-correo" }, AHORA)).toHaveProperty("error");
    expect(validarCita({ ...base, correo: "a@b.mx<script>" }, AHORA)).toHaveProperty("error");
  });

  it("el comprobante solo lleva datos del sistema y cómo confirmar", () => {
    const c = armarComprobante({ correo: "p@ejemplo.mx", caseNumber: "LYM-2026-000123", cuando: "lunes 21 de diciembre, 9:00 a. m.", doctor: "Dr. Sintético A" });
    expect(c.texto).toContain("Confirmo mi cita LYM-2026-000123");
    expect(c.html).toContain("Dr. Sintético A");
    expect(c.asunto).toContain("lunes 21 de diciembre");
  });

  it("detecta choques con citas del mismo doctor", () => {
    const t = new Date("2026-12-20T17:40:00Z");
    const a = (hora: string, duracion: number | null = null) => ({ inicio: `2026-12-20T${hora}:00Z`, duracion });
    expect(chocaCon(t, 20, [a("17:40")])).toBe(true);
    expect(chocaCon(t, 20, [a("17:50")])).toBe(true);
    expect(chocaCon(t, 20, [a("18:00"), a("17:20")])).toBe(false);
    // Una de 30 min del perfil del doctor sigue ocupando 20 minutos después de empezar.
    expect(chocaCon(t, 20, [a("17:20", 30)])).toBe(true);
    expect(chocaCon(t, 20, [a("17:10", 30)])).toBe(false);
  });

  it("el asistente respeta la duración de cada cita y no confunde una sin caso con la suya", () => {
    const de = (h: string) => new Date(`2026-12-20T${h}:00Z`);
    const perfil = { inicio: de("17:00").toISOString(), duracion: 60, folio: "CITA-2026-000009", caso: null, desdeLaPagina: true, confirmada: false };
    expect(choqueConApartadas(de("17:40"), de("18:00"), [perfil], 20, "caso1")).toBe(perfil);
    expect(choqueConApartadas(de("18:00"), de("18:20"), [perfil], 20, "caso1")).toBeNull();
    // La de un caso no trae duración: dura lo que la consulta del médico, y no choca consigo misma.
    const deCaso = { ...perfil, duracion: null, caso: "caso1" };
    expect(choqueConApartadas(de("17:40"), de("18:00"), [deCaso], 20)).toBeNull();
    expect(choqueConApartadas(de("17:00"), de("17:20"), [deCaso], 20, "caso1")).toBeNull();
  });

  it("la página no ofrece ninguna hora que se encime, dure lo que dure la cita", () => {
    // La misma regla de farmacia-guia.js: libre si está a 20 min o más de cada marca.
    const min = (d: Date) => (d.getTime() - Date.parse("2026-12-20T17:00:00Z")) / 60_000;
    for (const [desde, duracion] of [[0, null], [0, 20], [0, 30], [10, 30], [0, 45], [20, 60], [0, 10], [0, 180]] as const) {
      const marcas = marcasOcupadas({ inicio: new Date(Date.parse("2026-12-20T17:00:00Z") + desde * 60_000).toISOString(), duracion }).map(min);
      for (let m = -40; m <= 240; m += 20) {
        const ofrecida = marcas.every((t) => Math.abs(t - m) >= 20);
        const encima = m < desde + (duracion ?? 20) && m + 20 > desde;
        // Con citas más cortas que 20 min puede quitar una hora de más; nunca ofrece una ocupada.
        if (encima) expect(ofrecida, `${desde}+${duracion} a los ${m}`).toBe(false);
        else if ((duracion ?? 20) >= 20) expect(ofrecida, `${desde}+${duracion} a los ${m}`).toBe(true);
      }
    }
  });

  it("escribe la fecha como la lee el paciente", () => {
    expect(fechaLegible("2026-12-20", "11:40")).toBe("domingo 20 de diciembre, 11:40 a. m.");
    expect(fechaLegible("2026-12-21", "19:00")).toBe("lunes 21 de diciembre, 7:00 p. m.");
  });
});
