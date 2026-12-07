/**
 * Prueba 26 — «Mi trabajo»: recorrido especialista → equipo → especialista
 * contra Strapi local (semilla de fase 2). El médico coordina su caso, el
 * equipo recibe dos pendientes en paralelo en cuentas distintas, prepara el
 * mensaje («Borrador listo»), incorpora el estudio, el médico lo revisa y deja
 * su indicación, y el equipo recibe la siguiente acción. Repetir cualquier
 * paso con la misma opKey no duplica nada. Ninguna respuesta lleva folio.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let f: any;
const FOLIO = /LYM-|caseNumber/;
const jwtEq = (u: string) => f.equipo[u].jwt as string;
const esp1 = () => s.usuarios.esp1.jwt as string;
const esp2 = () => s.usuarios.esp2.jwt as string;
const sufijo = Date.now().toString(36);

let caso: string;
let pendientes: string[] = [];
let disponibilidad: any;
let estudio: any;
let revision: string;

const miTrabajo = async (jwt: string) => {
  const r = await api(jwt, "GET", "/operacion/mi-trabajo");
  expect(r.status).toBe(200);
  expect(JSON.stringify(r.json)).not.toMatch(FOLIO);
  return r.json.data;
};

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  f = s.fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 26: «Mi trabajo»", () => {
  it("el especialista ve «Mis casos» sin folios y solo los suyos", async () => {
    const d = await miTrabajo(esp1());
    expect(d.perfil).toBe("medico");
    expect(d.misCasos.length).toBeGreaterThan(0);
    expect(d.nuevosEspecialistas).toBeNull();
    // F06 (doctor A, programado): ninguna otra prueba lo usa, así el recorrido no altera sus conteos.
    caso = s.casos.F06;
    const c = d.misCasos.find((x: any) => x.documentId === caso);
    // Nombre completo, sin abreviar.
    expect(c.paciente).not.toMatch(/\b\S\.$/);
    expect(c.paciente.split(" ").length).toBeGreaterThanOrEqual(2);
    const otro = await miTrabajo(esp2());
    expect(otro.misCasos.some((c: any) => c.documentId === caso)).toBe(false);
  });

  it("«Coordinar este caso»: dos necesidades → dos pendientes en paralelo; repetir no duplica", async () => {
    const cuerpo = {
      caso,
      opKey: `p26:coordinar:${sufijo}`,
      necesidades: [
        { tipo: "disponibilidad", detalle: "fecha de cirugía la próxima semana" },
        { tipo: "estudio", detalle: "Resonancia de rodilla" },
      ],
      nota: "Prioridad normal",
    };
    const a = await api(esp1(), "POST", "/operacion/coordinar", cuerpo);
    expect(a.status).toBe(200);
    pendientes = a.json.data.pendientes;
    expect(pendientes).toHaveLength(2);
    const b = await api(esp1(), "POST", "/operacion/coordinar", cuerpo);
    expect(b.json.data.pendientes).toEqual(pendientes);
    // Otro especialista no puede coordinar un caso ajeno; el equipo no usa esta entrada.
    expect((await api(esp2(), "POST", "/operacion/coordinar", { ...cuerpo, opKey: `p26:ajeno:${sufijo}` })).status).toBe(404);
    expect((await api(jwtEq("agenda"), "POST", "/operacion/coordinar", { ...cuerpo, opKey: `p26:equipo:${sufijo}` })).status).toBe(403);
  });

  it("cada pendiente aparece en la cuenta de su área y en «Nuevos de especialistas»", async () => {
    const vera = await miTrabajo(jwtEq("agenda"));
    const olga = await miTrabajo(jwtEq("cotizaciones"));
    disponibilidad = vera.pendientes.find((p: any) => pendientes.includes(p.id));
    estudio = olga.pendientes.find((p: any) => pendientes.includes(p.id));
    expect(disponibilidad?.accion).toMatch(/Confirmar disponibilidad/);
    expect(estudio?.accion).toMatch(/Recuperar estudio/);
    expect(disponibilidad.titulo).toBe(`${disponibilidad.paciente} · ${disponibilidad.accion}`);
    expect(disponibilidad.motivoHoy).toBeTruthy();
    expect(disponibilidad.estado).toBe("por_tomar");
    expect(vera.nuevosEspecialistas.some((p: any) => p.id === disponibilidad.id)).toBe(true);
    // El médico ve quién lo tiene y que aún no lo toman.
    const med = await miTrabajo(esp1());
    const c = med.misCasos.find((x: any) => x.documentId === caso);
    const suyos = c.pendientes.filter((p: any) => pendientes.includes(p.id));
    expect(suyos).toHaveLength(2);
    expect(suyos.every((p: any) => p.tomado === false)).toBe(true);
  });

  it("tomar es idempotente y el médico ve quién lo tomó", async () => {
    for (let i = 0; i < 2; i++) {
      const r = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/tomar`, {});
      expect(r.status).toBe(200);
      expect(r.json.data.duplicado).toBe(i === 1);
    }
    await api(jwtEq("cotizaciones"), "POST", `/operacion/trabajo/${estudio.id}/tomar`, {});
    const med = await miTrabajo(esp1());
    const p = med.misCasos.find((x: any) => x.documentId === caso).pendientes.find((x: any) => x.id === disponibilidad.id);
    expect(p.tomado).toBe(true);
    expect(p.quien).toMatch(/Vera/);
    expect((await api(esp1(), "POST", `/operacion/trabajo/${disponibilidad.id}/tomar`, {})).status).toBe(403);
  });

  it("borrador: «Borrador listo» persiste; confirmar envío dos veces registra uno solo", async () => {
    const a = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/borrador`, {});
    expect(a.status).toBe(200);
    expect(a.json.data.estado).toBe("listo");
    expect(a.json.data.canalConectado).toBe(false);
    expect(a.json.data.texto).not.toMatch(FOLIO);
    const b = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/borrador`, {});
    expect(b.json.data.texto).toBe(a.json.data.texto);
    // Persiste: al recargar «Mi trabajo» el pendiente trae el borrador listo.
    const vera = await miTrabajo(jwtEq("agenda"));
    expect(vera.pendientes.find((p: any) => p.id === disponibilidad.id).borrador.estado).toBe("listo");
    // Otra persona no puede prepararlo.
    expect((await api(jwtEq("cotizaciones"), "POST", `/operacion/trabajo/${disponibilidad.id}/borrador`, {})).status).toBe(403);
    const enviados = async () =>
      (await api(jwtEq("agenda"), "GET", `/operacion/trabajo/caso/${caso}`)).json.data.actividad.filter((x: any) => /Mensaje al paciente enviado/.test(x.texto)).length;
    const antes = await enviados();
    const e1 = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/enviado`, {});
    const e2 = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/enviado`, {});
    expect([e1.json.data.duplicado, e2.json.data.duplicado]).toEqual([false, true]);
    const det = await api(jwtEq("agenda"), "GET", `/operacion/trabajo/caso/${caso}`);
    expect(JSON.stringify(det.json)).not.toMatch(FOLIO);
    expect(await enviados()).toBe(antes + 1);
    expect(det.json.data.caso.esperandoRespuesta).toBe(true);
    expect(det.json.data.pendientes.find((p: any) => p.id === disponibilidad.id).estado).toBe("en_espera");
  });

  it("incorporar el estudio → al médico le aparece «Estudio disponible para revisión»", async () => {
    const det = await api(jwtEq("cotizaciones"), "GET", `/operacion/trabajo/caso/${caso}`);
    const e = det.json.data.estudios.find((x: any) => x.tipo === "Resonancia de rodilla");
    expect(e.estado).toBe("solicitado");
    const cuerpo = { opKey: `p26:incorporar:${sufijo}`, nota: "Recibido del laboratorio", motivoRevision: "Confirmar si procede la cirugía" };
    const a = await api(jwtEq("cotizaciones"), "POST", `/operacion/estudios/${e.documentId}/incorporar`, cuerpo);
    expect(a.status).toBe(200);
    expect(a.json.data.medicoConCuenta).toBe(true);
    const b = await api(jwtEq("cotizaciones"), "POST", `/operacion/estudios/${e.documentId}/incorporar`, cuerpo);
    expect(b.json.data.revision).toBe(a.json.data.revision);
    expect(b.json.data.duplicado).toBe(true);
    revision = a.json.data.revision;
    // El pendiente de recuperar el estudio quedó hecho.
    const olga = await miTrabajo(jwtEq("cotizaciones"));
    expect(olga.pendientes.some((p: any) => p.id === estudio.id)).toBe(false);
    const med = await miTrabajo(esp1());
    const p = med.pendientes.find((x: any) => x.id === revision);
    expect(p.estado).toBe("estudio_disponible");
    expect(p.estudio.motivoRevision).toBe("Confirmar si procede la cirugía");
    expect(med.misCasos.find((x: any) => x.documentId === caso).estudioDisponible).toBe(true);
  });

  it("indicación del médico → el equipo recibe la siguiente acción, una sola vez", async () => {
    const cuerpo = { opKey: `p26:indicacion:${sufijo}`, indicacion: "Procede. Agendar valoración preoperatoria.", siguiente: "agenda", detalle: "valoración preoperatoria" };
    expect((await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${revision}/indicacion`, cuerpo)).status).toBe(403);
    const a = await api(esp1(), "POST", `/operacion/trabajo/${revision}/indicacion`, cuerpo);
    expect(a.status).toBe(200);
    const b = await api(esp1(), "POST", `/operacion/trabajo/${revision}/indicacion`, cuerpo);
    expect(b.json.data.siguiente).toBe(a.json.data.siguiente);
    const vera = await miTrabajo(jwtEq("agenda"));
    const sig = vera.pendientes.find((p: any) => p.id === a.json.data.siguiente);
    expect(sig.accion).toMatch(/Agendar: valoración preoperatoria/);
    expect(sig.detalle).toMatch(/Indicación/);
    // Nadie se espera a sí mismo.
    expect(sig.esperaA.some((e: any) => /Vera/.test(e.persona))).toBe(false);
    const med = await miTrabajo(esp1());
    expect(med.pendientes.some((p: any) => p.id === revision)).toBe(false);
  });

  it("resolver: idempotente y deja de aparecer al recargar", async () => {
    const cuerpo = { opKey: `p26:resolver:${sufijo}`, evidencia: "Paciente confirmó" };
    const a = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/resolver`, cuerpo);
    const b = await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/resolver`, cuerpo);
    expect([a.status, a.json.data.duplicado, b.json.data.duplicado]).toEqual([200, false, true]);
    const vera = await miTrabajo(jwtEq("agenda"));
    expect(vera.pendientes.some((p: any) => p.id === disponibilidad.id)).toBe(false);
    expect((await api(jwtEq("agenda"), "POST", `/operacion/trabajo/${disponibilidad.id}/resolver`, {})).status).toBe(400);
  });

  it("dirección médica ve los escalados con motivo y responsable", async () => {
    const d = await miTrabajo(jwtEq("direccionmedica"));
    expect(d.perfil).toBe("direccion");
    expect(Array.isArray(d.escalados)).toBe(true);
    for (const p of d.escalados) {
      expect(p.estado).toBe("requiere_decision");
      expect(p.titulo).not.toMatch(FOLIO);
    }
  });
});
