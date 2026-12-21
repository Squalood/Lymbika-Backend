import { describe, expect, it } from "vitest";
import { armarPanorama } from "../../../../src/api/operacion/utils/panorama.ts";

// Datos sintéticos.
const HOY = "2026-12-17"; // jueves
const m = (id: number, nombre: string) => ({ id, documentId: `m${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel: "operativo", veConfidencial: false, whatsapp: null }) as any;

function entrada() {
  const s: any = {
    estudios: [], entregasHoy: [], facturas: null,
    casos: [
      { estado: "valoracion", abierto: true, nextAction: null, surgeryDate: "2026-12-20", createdAt: "2026-12-17T16:00:00.000Z" },
      { estado: "cotizacion", abierto: true, nextAction: "Llamar", surgeryDate: null, createdAt: "2026-12-01T16:00:00.000Z" },
      { estado: "closed_won", abierto: false, nextAction: null, surgeryDate: null, createdAt: "2026-12-16T16:00:00.000Z" },
    ],
    actividades: [{ autorId: 1, fecha: "2026-12-16T18:00:00.000Z", casoDocumentId: "", folio: "", tipo: "captura", cambios: null, tipoRegistro: "llamada" }],
    tareas: [
      { documentId: "t1", titulo: "Requisito sanitario", estado: "pendiente", vencimiento: "2026-12-10", responsableId: 1, confidencial: false, completadaEn: null, iniciadaEn: null, proyecto: "regulatorio" },
      { documentId: "t2", titulo: "Secreto", estado: "pendiente", vencimiento: "2026-12-15", responsableId: null, confidencial: true, completadaEn: null, iniciadaEn: null },
    ],
  };
  return {
    hoy: HOY,
    farmacias: ["Farmacia Uno", "Farmacia Dos"],
    ventas: [
      { fecha: "2026-12-17T17:00:00.000Z", total: 100, operador: "Cajera Uno", farmacia: "Farmacia Uno" },
      { fecha: "2026-12-17T18:00:00.000Z", total: 50.4, operador: "cajera  uno", farmacia: "Farmacia Uno" },
      { fecha: "2026-12-16T18:00:00.000Z", total: 200, operador: "Cajero Dos", farmacia: "Farmacia Uno" },
    ],
    cajas: [
      { fecha: "2026-12-17T15:00:00.000Z", estado: "Abierta", operador: "Cajera Uno", cerro: null, farmacia: "Farmacia Uno" },
      { fecha: "2026-12-15T15:00:00.000Z", estado: "Abierta", operador: "Cajero Dos", cerro: null, farmacia: "Farmacia Dos" },
    ],
    consultas: [{ fecha: "2026-12-17T17:00:00.000Z", doctor: "Doctor A" }],
    snapshot: s,
    equipo: [m(1, "Persona Uno")],
    sinPerfil: ["Persona Caja (Cajero)"],
    listas: new Map(),
    detalles: new Map([["t1", { motivo: "Aviso de funcionamiento para la farmacia", criterio: null }], ["t2", { motivo: "No debe salir", criterio: null }]]),
  };
}

describe("panorama de dirección", () => {
  it("ventas por farmacia y total, días sin venta y cajas sin corte", () => {
    const p = armarPanorama(entrada());
    const uno = p.ventas.farmacias[0];
    expect(uno).toMatchObject({ hoy: { ventas: 2, monto: 150 }, ayer: { ventas: 1, monto: 200 }, semana: { ventas: 3, monto: 350 }, ticketPromedio: 117, cajaAbiertaHoy: true });
    expect(uno.diasSinVenta).toEqual(["2026-12-11", "2026-12-12", "2026-12-14", "2026-12-15"]);
    expect(p.ventas.farmacias[1]).toMatchObject({ semana: { ventas: 0, monto: 0 }, cajasSinCorte: 1 });
    expect(p.ventas.total.hoy).toEqual({ ventas: 2, monto: 150 });
  });

  it("personal de caja junta el mismo nombre escrito distinto y ordena por monto", () => {
    const p = armarPanorama(entrada());
    expect(p.personalCaja.map((x) => x.persona)).toEqual(["Cajero Dos", "Cajera Uno"]);
    expect(p.personalCaja[1]).toMatchObject({ hoy: { ventas: 2, monto: 150 }, abrioHoy: true });
  });

  it("pacientes solo en números", () => {
    const p = armarPanorama(entrada());
    expect(p.pacientes).toMatchObject({ consultasHoy: 1, consultas7: 1, casosNuevosHoy: 1, casosNuevos7: 2, casosAbiertos: 2, casosSinSiguienteAccion: 1, cirugiasProximas7: 1, registros7: { llamada: 1 } });
    expect(JSON.stringify(p.pacientes)).not.toMatch(/fullName|phone/);
  });

  it("no cumplido explica qué es, sin texto de las confidenciales, y cuenta las sin responsable", () => {
    const p = armarPanorama(entrada());
    expect(p.noCumplido.vencidas).toBe(2);
    expect(p.noCumplido.sinResponsable).toBe(1);
    expect(p.noCumplido.lista[0]).toMatchObject({ que: "Requisito sanitario", paraQue: "Aviso de funcionamiento para la farmacia", responsable: "Persona Uno", proyecto: "regulatorio", diasAtraso: 7 });
    expect(p.noCumplido.lista[1]).toMatchObject({ que: "Tarea confidencial", paraQue: null, responsable: null });
    expect(p.sinPerfilDeEquipo).toEqual(["Persona Caja (Cajero)"]);
  });
});

describe("farmacias de solo proveeduría", () => {
  it("su venta sale como consumo y no entra al total de Lymbika", () => {
    const p = armarPanorama({ ...entrada(), proveeduria: ["Farmacia Uno"] });
    expect(p.ventas.farmacias[0].soloProveeduria).toBe(true);
    expect(p.ventas.farmacias[1].soloProveeduria).toBe(false);
    expect(p.ventas.total.semana).toEqual({ ventas: 0, monto: 0 });
    expect(p.ventas.consumo?.semana).toEqual({ ventas: 3, monto: 350 });
  });

  it("sin farmacias de proveeduría no hay bloque de consumo", () => {
    expect(armarPanorama(entrada()).ventas.consumo).toBeNull();
  });
});
