/**
 * Prueba 7 — Los resúmenes y el reporte de origen dan conteos exactos sobre el
 * conjunto sintético conocido, con el servicio del agente apagado: se llama
 * directo a Strapi. Los números esperados están escritos a mano a partir de
 * tests/fixtures/casos-sinteticos.mjs (R = miércoles de la semana pasada).
 *
 * Debe correr sobre la BD recién sembrada, antes de las pruebas que escriben
 * (scripts/probar.sh la corre en una primera pasada).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, type Semilla } from "../ayuda.ts";
import { sumarDias } from "../fixtures/casos-sinteticos.mjs";

let s: Semilla;
const folios = (lista: Array<{ caseNumber: string }>) => lista.map((c: any) => c.caseNumber.replace("LYM-TEST-", "")).sort();

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 7: resumen diario (fecha = R)", () => {
  it("coordinación: conteos y casos exactos por lista", async () => {
    const r = await api(s.usuarios.coord1.jwt, "GET", `/resumenes/diario?fecha=${s.referencia}`);
    expect(r.status).toBe(200);
    const t = r.json.data.total;
    expect(t.conteos).toEqual({
      vencidos: 1,
      paraHoy: 2,
      incompletos: 1,
      detenidos: 1,
      bloqueados: 1,
      cirugias7d: 2,
      cotizacionesPorVencer: 1,
      urgentes: 2,
      prospectosQuirurgicos: 2,
      esperandoRespuesta: 1,
      contactosEscalados: 1,
    });
    expect(folios(t.listas.esperandoRespuesta)).toEqual(["F01"]);
    expect(folios(t.listas.contactosEscalados)).toEqual(["F05"]); // F11 declinó y está cerrado: no cuenta
    expect(folios(t.listas.vencidos)).toEqual(["F01"]);
    expect(folios(t.listas.paraHoy)).toEqual(["F02", "F13"]);
    expect(folios(t.listas.incompletos)).toEqual(["F03"]);
    expect(folios(t.listas.detenidos)).toEqual(["F04"]);
    expect(folios(t.listas.bloqueados)).toEqual(["F05"]);
    expect(folios(t.listas.cirugias7d)).toEqual(["F06", "F12"]);
    expect(folios(t.listas.cotizacionesPorVencer)).toEqual(["F07"]);
    expect(folios(t.listas.urgentes)).toEqual(["F08", "F09"]);
    expect(folios(t.listas.prospectosQuirurgicos)).toEqual(["F09", "F10"]);
    // 15 del conjunto F menos 3 cerrados (F11, F12, F15) + 4 mutables abiertos.
    expect(t.casosAbiertos).toBe(16);
    // Casos por etapa (gráfica del asistente): solo conteos y suman los abiertos.
    expect(Object.values(t.porEtapa as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(16);
    expect(t.porEtapa.closed_won ?? 0).toBe(0);
    // La cirugía sin confirmar se marca.
    const f06 = t.listas.cirugias7d.find((c: any) => c.caseNumber === "LYM-TEST-F06");
    expect(f06.surgeryDateConfirmed).toBe(false);
  });

  it("coordinación: diario por responsable (nextActionOwner)", async () => {
    const r = await api(s.usuarios.coord1.jwt, "GET", `/resumenes/diario?fecha=${s.referencia}`);
    const porNombre = Object.fromEntries(r.json.data.porResponsable.map((g: any) => [g.responsable.nombre, g.resumen]));
    expect(Object.keys(porNombre).sort()).toEqual(["Carla Sintético", "Ciro Sintético", "Elena Sintético"]);
    expect(folios(porNombre["Carla Sintético"].listas.vencidos)).toEqual(["F01"]);
    expect(folios(porNombre["Carla Sintético"].listas.cotizacionesPorVencer)).toEqual(["F07"]);
    expect(folios(porNombre["Ciro Sintético"].listas.detenidos)).toEqual(["F04"]);
    expect(folios(porNombre["Ciro Sintético"].listas.bloqueados)).toEqual(["F05"]);
    expect(folios(porNombre["Elena Sintético"].listas.cirugias7d)).toEqual(["F06"]);
    expect(folios(porNombre["Elena Sintético"].listas.paraHoy)).toEqual(["F13"]);
  });

  it("especialista A: solo sus casos y sin cotizaciones", async () => {
    const r = await api(s.usuarios.esp1.jwt, "GET", `/resumenes/diario?fecha=${s.referencia}`);
    const t = r.json.data.total;
    expect(t.conteos).toEqual({
      vencidos: 1,
      paraHoy: 2,
      incompletos: 1,
      detenidos: 0,
      bloqueados: 0,
      cirugias7d: 1,
      urgentes: 1,
      prospectosQuirurgicos: 1,
      esperandoRespuesta: 1,
      contactosEscalados: 0,
    });
    expect(t.listas.cotizacionesPorVencer).toBeUndefined();
    expect(t.casosAbiertos).toBe(9); // F01 F02 F03 F06 F09 F13 + M01 M02 M03
  });

  it("los resúmenes nunca llevan teléfono, relato ni montos", async () => {
    const r = await api(s.usuarios.coord1.jwt, "GET", `/resumenes/diario?fecha=${s.referencia}`);
    const texto = JSON.stringify(r.json);
    expect(texto).not.toMatch(/656 000/);
    expect(texto).not.toMatch(/Prueba Sintética/); // apellido: solo nombre de pila
    expect(texto).not.toMatch(/85000|120000|quoteAmount|narrative|phone/);
  });
});

describe("prueba 7: resumen semanal (fecha = R)", () => {
  it("coordinación", async () => {
    const r = await api(s.usuarios.coord1.jwt, "GET", `/resumenes/semanal?fecha=${s.referencia}`);
    expect(r.status).toBe(200);
    const w = r.json.data;
    expect(w.periodo).toEqual({ desde: sumarDias(s.referencia, -9), hasta: sumarDias(s.referencia, -3) });
    expect(w.nuevos).toEqual({
      total: 4,
      porCanal: { whatsapp: 1, phone: 1, sin_canal: 1, web: 1 },
      porOrigen: { campaign: 1, doctor: 1, pending: 1, company: 1 },
    });
    expect(w.cerrados.ganados).toBe(1);
    expect(w.cerrados.perdidos).toBe(1);
    expect(w.cerrados.perdidosPorMotivo).toEqual({ price: 1 });
    expect(folios(w.cerrados.listaGanados)).toEqual(["F12"]);
    expect(folios(w.cerrados.listaPerdidos)).toEqual(["F11"]);
    expect(w.cotizacionesSinDecision.total).toBe(2);
    expect(folios(w.cotizacionesSinDecision.lista)).toEqual(["F07", "F14"]);
    expect(folios(w.cirugiasSemana.lista)).toEqual(["F06"]);
    expect(folios(w.sinResponsable.lista)).toEqual(["F03"]);
    expect(w.avancesEtapa).toEqual({
      total: 3,
      casos: 3,
      transiciones: { "in_decision→closed_lost": 1, "in_surgery→closed_won": 1, "new→in_assessment": 1 },
    });
  });

  it("especialista A", async () => {
    const r = await api(s.usuarios.esp1.jwt, "GET", `/resumenes/semanal?fecha=${s.referencia}`);
    const w = r.json.data;
    expect(w.nuevos.total).toBe(3);
    expect(w.nuevos.porCanal).toEqual({ whatsapp: 1, phone: 1, sin_canal: 1 });
    expect(w.cerrados.ganados).toBe(0);
    expect(w.cerrados.perdidos).toBe(1);
    expect(w.cotizacionesSinDecision).toBeUndefined();
    expect(w.avancesEtapa.total).toBe(2);
  });
});

describe("prueba 7: reporte de origen (R-14 a R)", () => {
  it("coordinación: conteos por canal, origen, source, landing y utm", async () => {
    const desde = sumarDias(s.referencia, -14);
    const r = await api(s.usuarios.coord1.jwt, "GET", `/reportes/origen?desde=${desde}&hasta=${s.referencia}`);
    expect(r.status).toBe(200);
    const o = r.json.data;
    expect(o.total).toBe(14); // F15 (R-30) y M01–M04 (R-60) quedan fuera del rango
    expect(o.sinCanal).toBe(2);
    expect(o.porCanal).toEqual({ whatsapp: 5, phone: 3, web: 3, in_person: 1, sin_canal: 2 });
    expect(o.porOriginType).toEqual({
      campaign: 5,
      doctor: 2,
      pending: 1,
      company: 1,
      referral: 1,
      node: 1,
      community: 1,
      other: 1,
      sin_origen: 1,
    });
    expect(o.porSource).toEqual({ coordinacion: 11, procedure_page: 3 });
    expect(o.porLandingPath).toEqual({ "/servicios/rodilla": 2, "/servicios/cadera": 1, sin_landing: 11 });
    expect(o.porUtmSource).toEqual({ facebook: 3, google: 2, sin_utm_source: 9 });
    expect(o.porUtmCampaign).toEqual({ rodilla: 3, cadera: 1, columna: 1, sin_utm_campaign: 9 });

    // Por semana ISO: F01–F04 el miércoles anterior (R-7); el resto el martes R-1.
    const semanas = Object.values(o.porSemana).map((g: any) => g.total);
    expect(semanas).toEqual([4, 10]);
    // Por mes: suma 14 en total, sea cual sea el corte de mes.
    expect(Object.values(o.porMes).reduce((a: number, g: any) => a + g.total, 0)).toBe(14);
    const mesDe = (dia: string) => dia.slice(0, 7);
    const esperadoPorMes: Record<string, number> = {};
    esperadoPorMes[mesDe(sumarDias(s.referencia, -7))] = (esperadoPorMes[mesDe(sumarDias(s.referencia, -7))] ?? 0) + 4;
    esperadoPorMes[mesDe(sumarDias(s.referencia, -1))] = (esperadoPorMes[mesDe(sumarDias(s.referencia, -1))] ?? 0) + 10;
    expect(Object.fromEntries(Object.entries(o.porMes).map(([k, g]: any) => [k, g.total]))).toEqual(esperadoPorMes);
  });

  it("especialista A: solo sus casos", async () => {
    const desde = sumarDias(s.referencia, -14);
    const r = await api(s.usuarios.esp1.jwt, "GET", `/reportes/origen?desde=${desde}&hasta=${s.referencia}`);
    expect(r.json.data.total).toBe(7);
    expect(r.json.data.sinCanal).toBe(1);
  });
});
