/** Citas apartadas desde las páginas de farmacia: hora de la farmacia, validación y choques. */
import { describe, expect, it } from "vitest";
import { chocaCon, fechaLegible, instanteEn, relojLocal, validarCita } from "../../../../src/api/case/utils/cita-web.ts";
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
    expect(chocaCon(t, 20, [new Date("2026-12-20T17:40:00Z")])).toBe(true);
    expect(chocaCon(t, 20, [new Date("2026-12-20T17:50:00Z")])).toBe(true);
    expect(chocaCon(t, 20, [new Date("2026-12-20T18:00:00Z"), new Date("2026-12-20T17:20:00Z")])).toBe(false);
  });

  it("escribe la fecha como la lee el paciente", () => {
    expect(fechaLegible("2026-12-20", "11:40")).toBe("domingo 20 de diciembre, 11:40 a. m.");
    expect(fechaLegible("2026-12-21", "19:00")).toBe("lunes 21 de diciembre, 7:00 p. m.");
  });
});
