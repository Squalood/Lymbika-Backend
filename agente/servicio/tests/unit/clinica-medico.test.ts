/** Servicios y tarifas que el médico edita desde Mi práctica: qué se guarda y qué se vuelve solicitud. */
import { describe, expect, it } from "vitest";
import {
  duracionesQueCambian,
  limpiarPerfil,
  limpiarPrecioConsulta,
  limpiarTarifas,
  solicitudesDePrecio,
  type TarifaPropia,
} from "../../../../src/api/consulta/utils/clinica-medico.ts";

const A = "a".repeat(24);
const B = "b".repeat(24);
const AJENA = "c".repeat(24);
const propias: TarifaPropia[] = [
  { documentId: A, nombre: "Consulta general", precio: 199, duracion: 30 },
  { documentId: B, nombre: "Valoración", precio: null, duracion: null },
];

describe("perfil del médico", () => {
  it("solo campos permitidos; vacío borra; horas a formato time", () => {
    const r = limpiarPerfil({ about: "  Atiendo adultos ", dayAvailable: "", startAvailability: "09:00", closedAvailability: "19:30", priceCon: 999, doctorName: "Otro" });
    expect(r).toEqual({ about: "Atiendo adultos", dayAvailable: null, startAvailability: "09:00:00.000", closedAvailability: "19:30:00.000" });
  });
  it("rechaza horas mal escritas, cierre antes que inicio y redes que no son https", () => {
    expect(typeof limpiarPerfil({ startAvailability: "9am" })).toBe("string");
    expect(typeof limpiarPerfil({ startAvailability: "18:00", closedAvailability: "09:00" })).toBe("string");
    expect(typeof limpiarPerfil({ web: "javascript:alert(1)" })).toBe("string");
    expect(typeof limpiarPerfil({ web: "http://x.com" })).toBe("string");
    expect(limpiarPerfil({ instagram: "@dra.prueba", web: "https://prueba.mx" })).toEqual({ instagram: "@dra.prueba", web: "https://prueba.mx" });
  });
  it("texto demasiado largo es error", () => {
    expect(typeof limpiarPerfil({ about: "x".repeat(2001) })).toBe("string");
  });
});

describe("tarifas", () => {
  it("una tarifa ajena es error, no se ignora", () => {
    expect(limpiarTarifas([{ documentId: AJENA, precio: 100 }], propias)).toBe("Esa tarifa no es tuya.");
  });
  it("valida precio y duración", () => {
    expect(typeof limpiarTarifas([{ documentId: A, precio: 0 }], propias)).toBe("string");
    expect(typeof limpiarTarifas([{ documentId: A, duracion: 2 }], propias)).toBe("string");
    expect(limpiarTarifas([{ documentId: A, precio: "250", duracion: 40 }], propias)).toEqual([{ documentId: A, precio: 250, duracion: 40 }]);
  });
  it("precio igual no es solicitud; precio distinto sí, con antes y después", () => {
    const cambios = limpiarTarifas([{ documentId: A, precio: 199 }, { documentId: B, precio: 1500 }], propias) as any;
    const s = solicitudesDePrecio(199, 199, propias, cambios);
    expect(s).toHaveLength(1);
    expect(s[0].texto).toBe("Valoración: sin precio → $1,500");
  });
  it("precio de consulta del perfil", () => {
    expect(limpiarPrecioConsulta("")).toBeUndefined();
    expect(typeof limpiarPrecioConsulta(-5)).toBe("string");
    expect(solicitudesDePrecio(199, 250, propias, [])[0].texto).toBe("Precio de consulta en su perfil: $199 → $250");
  });
  it("solo las duraciones que cambian se escriben", () => {
    const cambios = limpiarTarifas([{ documentId: A, duracion: 30 }, { documentId: B, duracion: 45 }], propias) as any;
    expect(duracionesQueCambian(propias, cambios)).toEqual([{ documentId: B, duracion: 45 }]);
  });
});
