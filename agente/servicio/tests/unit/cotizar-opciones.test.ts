/** Comparar hospitales y correos de la cirugía (1-ene-2027). Datos sintéticos. */
import { describe, expect, it } from "vitest";
import { elegirOpcion, emitirCotizacion, opcionesPublicas, sinElegir } from "../../../../src/api/paquete-cirugia/utils/cotizacion.ts";
import { faltanDe, limpiarHoja, textoHoja } from "../../../../src/api/paquete-cirugia/utils/solicitud.ts";
import { textoAviso } from "../../../../src/api/paquete-cirugia/utils/notificar-cirugia.ts";

const o = (hospital: string, importe: number) => ({ hospital, importe, serviceRate: `r-${hospital}`, conceptos: [], noIncluye: [], precioVersion: 1 });
const datos = { emitidaEn: "x", emitidaPor: "Equipo", serviceRate: "r-A", paquete: null, cirugia: null, cirujano: null, hospital: "A y B", conceptos: [], noIncluye: [], importe: 100, vigenteHasta: "2027-01-20", precioVersion: 1, opciones: [o("A", 100), o("B", 200)] };

describe("comparativo de hospitales", () => {
  it("la hoja acepta varios y la solicitud anterior con uno solo sigue igual", () => {
    const h = limpiarHoja({ hospital: { modo: "elegido", opciones: [{ nombre: "Star" }, { nombre: "UME" }, { nombre: "EMA" }, { nombre: "UME" }] } });
    expect(h.hospital).toMatchObject({ documentId: null, nombre: "Star, UME y EMA" });
    expect(textoHoja(h)).toBe("Cotizar en 3 hospitales: Star, UME y EMA");
    expect(faltanDe(h)).not.toContain("hospital");
    expect(limpiarHoja({ hospital: { modo: "elegido", documentId: "x", nombre: "Star" } }).hospital).toMatchObject({ documentId: "x", nombre: "Star", opciones: [{ documentId: "x", nombre: "Star" }] });
  });
  it("sin elegir es «desde»; al elegir queda esa opción y las demás no cambian; vencida no se elige", () => {
    const r = emitirCotizacion([], datos, null, "2027-01-01") as any;
    expect(sinElegir(r.nueva)).toBe(true);
    const e = elegirOpcion(r.lista, "B", "2027-01-02") as any;
    expect(e.lista[0]).toMatchObject({ elegida: "B", importe: 200, hospital: "B", opciones: datos.opciones });
    expect(opcionesPublicas(e.lista)).toEqual([{ hospital: "A", amount: 100, chosen: false }, { hospital: "B", amount: 200, chosen: true }]);
    expect(elegirOpcion(r.lista, "C", "2027-01-02")).toHaveProperty("error");
    expect(elegirOpcion(r.lista, "B", "2027-01-21")).toHaveProperty("error");
  });
  it("correos: a quien la lleva y al médico; sin teléfono ni dictado", () => {
    const a = { evento: "solicitada" as const, caso: "c", folio: "LYM-1", paciente: "Paciente Prueba", doctorId: "d", doctor: "Dr. Prueba", hospitales: "Star y UME", responsable: { nombre: "Ana", correo: "a@prueba.invalid" }, vence: "2027-01-04" };
    expect(textoAviso(a, "equipo").asunto).toBe("Cirugía nueva por cotizar: Paciente Prueba · LYM-1");
    expect(textoAviso(a, "medico").texto).toBe("La lleva Ana, para el lunes, 4 de enero. Te llega otro correo cuando la cotización esté lista.");
    expect(textoAviso({ ...a, evento: "cotizada" }, "medico").asunto).toBe("Cotización lista: Paciente Prueba · LYM-1");
  });
});
