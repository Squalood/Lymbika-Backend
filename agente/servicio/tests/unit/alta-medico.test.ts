/** Alta de médicos desde la liga pública: validación, slug y correo (lógica pura). */
import { describe, expect, it } from "vitest";
import { AltaInvalida, correoAlta, excedeLimiteAlta, horaStrapi, normalNombre, slugDe, validarAlta, validarArchivos } from "../../../../src/api/alta-medico/utils/alta-medico.ts";

const base = { nombre: "Dra. Ana Pérez López", especialidad: "Ginecología", cedula: "12345678", whatsapp: "+52 656 123 4567", correo: "Ana@Ejemplo.com", ciudad: "Ciudad Juárez", consentimiento: "true" };

describe("alta de médico", () => {
  it("limpia los datos", () => {
    const d = validarAlta({ ...base, precioConsulta: "$1,200", horaInicio: "09:00", horaFin: "18:30" });
    expect(d).toMatchObject({ whatsapp: "6561234567", correo: "ana@ejemplo.com", precioConsulta: 1200, horaInicio: "09:00" });
    expect(horaStrapi(d.horaInicio)).toBe("09:00:00.000");
  });

  it("pide lo obligatorio con un mensaje claro", () => {
    expect(() => validarAlta({ ...base, cedula: "12" })).toThrow(/cédula/);
    expect(() => validarAlta({ ...base, whatsapp: "123" })).toThrow(/WhatsApp/);
    expect(() => validarAlta({ ...base, consentimiento: undefined })).toThrow(AltaInvalida);
    expect(() => validarAlta({ ...base, horaInicio: "9am" })).toThrow(/09:00/);
  });

  it("archivos: foto obligatoria, documentos PDF o imagen y con tope", () => {
    const img = { nombre: "a.jpg", mime: "image/jpeg", bytes: 1000 };
    const pdf = { nombre: "cedula.pdf", mime: "application/pdf", bytes: 1000 };
    expect(() => validarArchivos(null, [pdf])).toThrow(/foto/);
    expect(() => validarArchivos(pdf, [pdf])).toThrow(/imagen/);
    expect(() => validarArchivos(img, [])).toThrow(/cédula/);
    expect(() => validarArchivos(img, [{ ...pdf, mime: "application/zip" }])).toThrow(/PDF/);
    expect(() => validarArchivos(img, [{ ...pdf, bytes: 9 * 1024 * 1024 }])).toThrow(/8 MB/);
    expect(() => validarArchivos(img, [pdf, pdf])).not.toThrow();
  });

  it("slug y nombre normalizado como las fichas que ya existen", () => {
    expect(slugDe("Dra. Ana Pérez López")).toBe("dra-ana-perez-lopez");
    expect(slugDe("Hiram Guerrero")).toBe("dr-hiram-guerrero");
    expect(normalNombre("Dr. Hiram Guerrero")).toBe(normalNombre("hiram  GUERRERO"));
  });

  it("correo con estado de la ficha y enlace al admin", () => {
    const c = correoAlta(validarAlta(base), { documentId: "abc", nueva: true, nombre: "x" }, "https://api.ejemplo.com/", 2);
    expect(c.asunto).toContain("Ginecología");
    expect(c.html).toContain("/admin/content-manager/collection-types/api::doctor.doctor/abc");
    expect(c.texto).toContain("borrador");
  });

  it("límite por IP", () => {
    const t = 1_000_000;
    for (let i = 0; i < 4; i++) expect(excedeLimiteAlta("ip-prueba", t)).toBe(false);
    expect(excedeLimiteAlta("ip-prueba", t)).toBe(true);
    expect(excedeLimiteAlta("ip-prueba", t + 61 * 60 * 1000)).toBe(false);
  });
});
