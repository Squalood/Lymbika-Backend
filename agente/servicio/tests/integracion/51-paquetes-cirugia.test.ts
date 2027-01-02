/**
 * Prueba 51 — Paquetes de cirugía (26-dic-2026, Dr. Parra): hernia de disco lumbar de punta a
 * punta con datos sintéticos. Ficha interna de un service-rate existente (sin copiar sus datos),
 * honorarios que nunca salen a la página, precio publicado que no cambia sin dirección, caso de
 * 45 años con requisitos por edad, «Que Lymbika lo consiga», «Listo para operar» que solo marca
 * el cirujano y se quita si algo cambia, documentos con «Falta formato» e indicaciones con avisos.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let dir: string; // dirección
let dm: string; // dirección médica
let cirujano: string; // esp1 = doctor A (Cirugía general → cirujano)
let otroMedico: string; // esp2 = doctor B
let coord: string; // equipo de cotizaciones, sin permisos financieros hasta que dirección se los dé
let correoCoord: string;
let caso: string;
let ficha: string;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  dm = s.fase2.equipo.direccionmedica.jwt;
  cirujano = s.usuarios.esp1.jwt;
  otroMedico = s.usuarios.esp2.jwt;
  caso = s.fase2.paquete.caso;
  coord = s.fase2.equipo.cotizaciones.jwt;
  correoCoord = `${s.fase2.equipo.cotizaciones.username}@prueba.invalid`;
});

const vistaCaso = async (jwt = cirujano) => (await api(jwt, "GET", `/paquetes-cirugia/caso/${caso}`)).json?.data;

describe("prueba 51: paquetes de cirugía", () => {
  it("sin sesión no entra; nadie lee fichas por la API genérica ni por service-rates", async () => {
    expect([401, 403]).toContain((await fetch(`${STRAPI_URL}/api/paquetes-cirugia/mi-perfil`)).status);
    expect((await fetch(`${STRAPI_URL}/api/paquete-cirugias`)).status).toBe(404);
    const pub = await fetch(`${STRAPI_URL}/api/service-rates?filters[documentId][$eq]=${s.fase2.paquete.rateA}&populate=*`);
    const texto = await pub.text();
    expect(texto).not.toMatch(/honorarios|costosLymbika|precioPropuesto/);
  });

  it("perfil por especialidad; dirección lo corrige y queda en bitácora", async () => {
    expect((await api(cirujano, "GET", "/paquetes-cirugia/mi-perfil")).json.data).toMatchObject({ perfil: "cirujano", corregido: false });
    const b = s.doctores.B.documentId;
    expect((await api(cirujano, "PUT", `/paquetes-cirugia/perfiles/${b}`, { data: { perfil: "general" } })).status).toBe(403);
    expect((await api(dir, "PUT", `/paquetes-cirugia/perfiles/${b}`, { data: { perfil: "general" } })).json.data).toMatchObject({ perfil: "general", corregido: true });
    // Un médico general no ve paquetes completos.
    expect((await api(otroMedico, "GET", "/paquetes-cirugia")).status).toBe(403);
    expect((await api(dir, "PUT", `/paquetes-cirugia/perfiles/${b}`, { data: { perfil: null } })).json.data).toMatchObject({ corregido: false });
  });

  it("plantilla de Lymbika: 4 requisitos, protocolo pendiente de dirección médica; solo ella lo aprueba", async () => {
    const p = (await api(cirujano, "GET", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares")).json.data;
    expect(p.requisitos.map((r: any) => r.clave)).toEqual(["resonancia_lumbar", "rx_dinamicas_lumbar", "protocolo_preoperatorio", "vpo"]);
    expect(p.requisitos[2].contenido ?? null).toBeNull();
    expect(p.hospitales.map((h: any) => h.nombre)).toEqual(["Star Médica", "Hospital EMA", "UME"]);
    const r = await api(dir, "PUT", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares/protocolo", { data: { clave: "protocolo_preoperatorio", contenido: ["Estudio sintético A"] } });
    expect(r.status).toBe(403);
  });

  it("paso 1: con su precio publicado, la ficha es de ese service-rate (una sola) y no copia sus datos", async () => {
    const op = (await api(cirujano, "GET", "/paquetes-cirugia/opciones")).json.data;
    const lumbar = op.find((x: any) => x.cirugia.slug === "cirugia-de-hernias-lumbares");
    expect(lumbar.precios.find((p: any) => p.documentId === s.fase2.paquete.rateA)).toMatchObject({ suyo: true, precio: 149999 });
    const r = await api(cirujano, "POST", "/paquetes-cirugia", { data: { cirugia: "cirugia-de-hernias-lumbares", precio: s.fase2.paquete.rateA } });
    expect(r.status).toBe(200);
    ficha = r.json.data.documentId;
    expect(r.json.data.publicado).toMatchObject({ precio: 149999, paquete: "1 Nivel · Sin instrumentación" });
    expect(r.json.data.nuevo).toBeNull();
    // El hospital sale del concepto «Paciente Star Médica», por confirmar.
    expect(r.json.data.hospitales).toEqual([expect.objectContaining({ nombre: "Star Médica", estado: "por_confirmar", fuente: "concepto" })]);
    const otra = await api(cirujano, "POST", "/paquetes-cirugia", { data: { cirugia: "cirugia-de-hernias-lumbares", precio: s.fase2.paquete.rateA } });
    expect(otra.json.data.documentId).toBe(ficha);
    // Otro médico no la ve.
    expect((await api(otroMedico, "GET", `/paquetes-cirugia/${ficha}`)).status).toBe(404);
  });

  it("un precio por hospital: el publicado queda en Star; EMA y UME necesitan todos sus costos", async () => {
    const g = await api(cirujano, "PUT", `/paquetes-cirugia/${ficha}`, {
      data: {
        hospitales: [{ nombre: "Star Médica" }, { nombre: "Hospital EMA" }, { nombre: "UME" }],
        requisitos: { quitar: [], agregar: [{ nombre: "Electromiografía", tipo: "estudio" }] },
        honorarios: 80000,
        equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Anestesiólogo" }],
        costos: { "Star Médica": { hospital: 1 } }, // el médico no pone costos de Lymbika
      },
    });
    // Sin Sí ni No del segundo ayudante no se envía (nunca cuenta como $0 en silencio).
    const sin = await api(cirujano, "POST", `/paquetes-cirugia/${ficha}/enviar`);
    expect(sin.status).toBe(400);
    expect(sin.json.error.message).toBe("Di si participa (Sí o No): segundo ayudante.");
    expect(g.json.data.renglones).toHaveLength(3);
    await api(cirujano, "PUT", `/paquetes-cirugia/${ficha}`, { data: { equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo" }] } });
    expect(g.status).toBe(200);
    expect(g.json.data.requisitos.map((r: any) => r.clave)).toContain("extra_electromiografia");
    // Al cirujano: hospital y total, sin costos ni margen.
    expect(g.json.data.renglones.map((r: any) => [r.nombre, r.total])).toEqual([["Star Médica", 149999], ["Hospital EMA", null], ["UME", null]]);
    expect(g.json.data.renglones[0].costo).toBeUndefined();
    expect(JSON.stringify(g.json.data)).not.toMatch(/margen|porcentajes/);
    expect((await api(cirujano, "POST", `/paquetes-cirugia/${ficha}/enviar`)).json.data).toMatchObject({ estado: "en_revision" });
    // La tarea del equipo trae la ruta a la pantalla de revisión.
    const t = (await api(dir, "GET", "/tareas?tipo=cotizacion&estado=abiertas&pageSize=200")).json.data.find((x: any) => /^Paquete de /.test(x.titulo));
    expect(t.motivo).toContain(`/dashboard/asistente/paquetes/revisar/${ficha}`);
  });

  it("permisos: capturar y consultar costos solo con permiso de dirección; nadie se lo da desde su perfil", async () => {
    // Sin permiso, el equipo ve hospitales y totales, no honorarios, costos ni margen, y no captura.
    const sinVer = (await api(coord, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    expect(sinVer.permisos).toEqual({ capturarCostos: false, verCostos: false, verMargen: false, autorizarPrecios: false, publicar: false });
    expect(sinVer.honorarios).toBeUndefined();
    expect(JSON.stringify(sinVer.renglones)).not.toMatch(/"(costo|costos|margen|margenPct|perdida|honorarios|equipo|aviso|rentabilidad)":/);
    expect((await api(coord, "PUT", `/paquetes-cirugia/${ficha}`, { data: { costos: { "Star Médica": { hospital: 1 } } } })).status).toBe(403);
    // Ni dándoselo desde su cuenta (PUT /users/:id descarta el campo) ni pidiéndolo a la ruta de dirección.
    await api(coord, "PUT", `/users/${s.fase2.equipo.cotizaciones.id}`, { verCostosPaquetes: true });
    expect((await api(coord, "PUT", "/paquetes-cirugia/permisos", { data: { email: correoCoord, permitir: true } })).status).toBe(403);
    expect((await api(dir, "GET", "/paquetes-cirugia/permisos")).json.data).toEqual([]);
    // Un médico de la red nunca recibe el permiso.
    expect((await api(dir, "PUT", "/paquetes-cirugia/permisos", { data: { email: "esp1@prueba.invalid", permitir: true } })).status).toBe(400);
    const da = await api(dir, "PUT", "/paquetes-cirugia/permisos", { data: { email: correoCoord, permitir: true } });
    expect(da.json.data).toMatchObject({ verCostosPaquetes: true });
    expect((await api(dir, "GET", "/paquetes-cirugia/permisos")).json.data.map((u: any) => u.email)).toEqual([correoCoord]);
  });

  it("costos por hospital, por separado y con vigencia y responsable; referencias 30/20/10", async () => {
    const r = await api(coord, "PUT", `/paquetes-cirugia/${ficha}`, {
      data: {
        honorarios: 1, // Lymbika no toca honorarios
        costos: {
          "Star Médica": { hospital: 30000, implantes: 0, insumos: 15000, vigenteHasta: "2027-06-30" },
          "Hospital EMA": { hospital: 35000, implantes: 0, insumos: 12000, proveedores: [{ nombre: "Proveedor Sintético", concepto: "Renta de microscopio", monto: 3000 }], precioPropuesto: 169999, vigenteHasta: "2027-06-30" },
        },
      },
    });
    expect(r.status).toBe(200);
    expect(r.json.data.honorarios).toBe(80000);
    expect(r.json.data.permisos).toMatchObject({ capturarCostos: true, verCostos: true, verMargen: false, autorizarPrecios: false, publicar: false });
    const star = r.json.data.renglones.find((x: any) => x.nombre === "Star Médica");
    // Con permiso de costos, sin márgenes: ni margen, ni pérdida, ni aviso de precio.
    expect(star).toMatchObject({ costo: 165000, rentabilidad: null });
    expect(star.margen).toBeUndefined();
    expect(star.costos).toMatchObject({ implantes: 0, vigenteHasta: "2027-06-30", actualizadoPor: expect.any(String) });
    expect(r.json.data.margenMinimo).toBeUndefined();
    // Referencias: anestesiólogo 30 %, primer ayudante 20 %; el segundo no participa ($0).
    expect(star.equipo.map((e: any) => [e.clave, e.porcentaje, e.fuente, e.monto])).toEqual([
      ["primerAyudante", 20, "referencia", 16000],
      ["segundoAyudante", 10, "referencia", 0],
      ["anestesiologo", 30, "referencia", 24000],
    ]);
    expect(r.json.data.faltanCostos).toEqual(expect.arrayContaining(["UME: Hospital", "UME: Implantes (0 si no lleva)", "UME: Vigencia de los costos", "UME: Precio de Lymbika"]));
    const no = await api(dir, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: { hospitales: ["UME"] } });
    expect(no.json.error.message).toMatch(/^Faltan costos: UME/);
    // Dirección ajusta el % de anestesiología de la cirugía y pone un margen mínimo (no hay uno supuesto).
    expect((await api(cirujano, "PUT", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares/porcentajes", { data: { anestesiologo: 25 } })).status).toBe(403);
    expect((await api(dm, "PUT", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares/porcentajes", { data: { anestesiologo: 25 } })).status).toBe(403);
    const c = (await api(dir, "PUT", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares/porcentajes", { data: { anestesiologo: 25, margenMinimoPesos: 5000 } })).json.data;
    expect(c).toMatchObject({ anestesiologo: 25, primerAyudante: 20, segundoAyudante: 10, fuente: { anestesiologo: "plantilla", primerAyudante: "referencia" }, margenMinimo: { pesos: 5000, porcentaje: null } });
    const v = (await api(dir, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    const s2 = v.renglones.find((x: any) => x.nombre === "Star Médica");
    expect(s2).toMatchObject({ costo: 161000, total: 149999, margen: -11001, rentabilidad: "perdida", faltan: [] });
    expect(s2.aviso).toBe("Precio actual $149,999 / precio propuesto $161,000. Costo interno $161,000.");
    // EMA: 80,000 + 35,000 + 12,000 + 3,000 + 16,000 + 20,000 = 166,000; margen 3,999 < 5,000.
    expect(v.renglones.find((x: any) => x.nombre === "Hospital EMA")).toMatchObject({ costo: 166000, margen: 3999, rentabilidad: "margen_insuficiente", minimoExigido: 5000 });
    const tareas = (await api(dir, "GET", "/tareas?tipo=decision_direccion&estado=abiertas&pageSize=200")).json.data;
    expect(tareas.some((t: any) => /^Decisión de precio: 1 Nivel · Sin instrumentación en Star Médica/.test(t.titulo))).toBe(true);
  });

  it("dirección: aprueba por hospital, publica uno por hospital, pide cambios y cambia el precio aparte con confirmación", async () => {
    expect((await api(cirujano, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: {} })).status).toBe(403);
    expect((await api(coord, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: {} })).status).toBe(403);
    // Star pierde y EMA no alcanza el mínimo: sin segunda confirmación y motivo no se aprueba.
    const sinMotivo = await api(dir, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: { hospitales: ["Star Médica", "Hospital EMA"], confirmarPerdida: true } });
    expect(sinMotivo.status).toBe(400);
    expect(sinMotivo.json.error.message).toBe("Pierdes $11,001 en Star Médica; Margen insuficiente en Hospital EMA: $3,999 (mínimo $5,000). Confirma la pérdida y escribe el motivo.");
    const ap = await api(dir, "POST", `/paquetes-cirugia/${ficha}/aprobar`, {
      data: { hospitales: ["Star Médica", "Hospital EMA"], confirmarPerdida: true, motivoPerdida: "Precio de lanzamiento por tres meses" },
    });
    expect(ap.status).toBe(200);
    const bit = (await api(dir, "GET", "/actividades?pageSize=50")).json.data ?? [];
    expect(bit.some((x: any) => /Riesgo aceptado: Pierdes \$11,001 en Star Médica; Margen insuficiente en Hospital EMA: \$3,999 \(mínimo \$5,000\); motivo: Precio de lanzamiento por tres meses/.test(x.texto))).toBe(true);
    expect(ap.json.data.estado).toBe("en_revision"); // UME sigue pendiente
    expect(ap.json.data.publicados).toEqual([expect.objectContaining({ hospital: "Hospital EMA", precio: 169999 })]);
    // Star conserva su precio; EMA nace con «Paciente Hospital EMA» y sin honorarios a la vista.
    const star = await fetch(`${STRAPI_URL}/api/service-rates?filters[documentId][$eq]=${s.fase2.paquete.rateA}`).then((r) => r.json() as any);
    expect(Number(star.data[0].price)).toBe(149999);
    const ema = await fetch(`${STRAPI_URL}/api/service-rates?filters[documentId][$eq]=${ap.json.data.publicados[0].serviceRate}&populate=items`).then((r) => r.json() as any);
    expect(Number(ema.data[0].price)).toBe(169999);
    expect(ema.data[0].items.map((i: any) => i.text)).toContain("Paciente Hospital EMA");
    // «Honorarios del cirujano» es un concepto público del paquete; el monto y el margen no salen.
    expect(JSON.stringify(ema.data[0])).not.toMatch(/"honorarios"|80000|margen|costo/i);
    // Cambiar el precio publicado: aparte, solo dirección y con confirmación; cada cambio es una versión.
    expect((await api(coord, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 171000, confirmar: true } })).status).toBe(403);
    expect((await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 171000 } })).status).toBe(400);
    const cp = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 171000, confirmar: true } });
    expect(cp.json.data).toEqual({ hospital: "Star Médica", de: 149999, a: 171000, version: 2, perdida: null, rentabilidad: "rentable", costosCompletos: true });
    // Margen insuficiente también pide motivo al cambiar el precio (171,000 → 164,000: margen 3,000).
    const poco = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 164000, confirmar: true } });
    expect(poco.json.error.message).toBe("Margen insuficiente en Star Médica: $3,000 (mínimo $5,000). Confirma el margen y escribe el motivo.");
    // Pedir cambios regresa el paquete al cirujano con el motivo.
    expect((await api(dir, "POST", `/paquetes-cirugia/${ficha}/cambios`, { data: {} })).status).toBe(400);
    expect((await api(dir, "POST", `/paquetes-cirugia/${ficha}/cambios`, { data: { motivo: "UME: confirma si operas ahí" } })).json.data).toMatchObject({ estado: "rechazado" });
    const vm = (await api(cirujano, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    expect(vm).toMatchObject({ estado: "rechazado", motivoRechazo: "UME: confirma si operas ahí" });
    expect(vm.renglones.find((r: any) => r.nombre === "Hospital EMA").aprobado).toBe(true);
    // Regresarlo a Star a su precio para los casos de abajo: bajar a pérdida pide segunda confirmación y motivo.
    const baja = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 149999, confirmar: true } });
    expect(baja.json.error.message).toBe("Pierdes $11,001 en Star Médica. Confirma la pérdida y escribe el motivo.");
    const ok = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 149999, confirmar: true, confirmarPerdida: true, motivoPerdida: "Regresa al precio de la campaña" } });
    expect(ok.json.data).toMatchObject({ a: 149999, perdida: 11001, version: 3, rentabilidad: "perdida" });
  });

  it("paquete nuevo: no se aprueba incompleto ni con costos vencidos; completo crea su service-rate", async () => {
    const n = await api(cirujano, "POST", "/paquetes-cirugia", { data: { cirugia: "cirugia-de-hernias-lumbares", nombre: "2 Niveles · Prueba" } });
    const id = n.json.data.documentId;
    expect(n.json.data.publicado).toBeNull();
    await api(cirujano, "PUT", `/paquetes-cirugia/${id}`, { data: { hospitales: [{ nombre: "UME" }], honorarios: 90000, equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo", participa: false }], nuevo: { nombre: "2 Niveles · Prueba", incluye: ["Honorarios del cirujano"], noIncluye: ["Estudios"] } } });
    await api(cirujano, "POST", `/paquetes-cirugia/${id}/enviar`);
    expect((await api(dir, "POST", `/paquetes-cirugia/${id}/aprobar`, { data: {} })).json.error.message).toMatch(/^Faltan costos: UME \(Hospital, Implantes \(0 si no lleva\), Insumos, Vigencia de los costos, Precio de Lymbika\)/);
    // Vencidos: no se aprueba.
    await api(dir, "PUT", `/paquetes-cirugia/${id}`, { data: { costos: { UME: { hospital: 70000, implantes: 0, insumos: 30000, precioPropuesto: 219999, vigenteHasta: "2020-01-31" } } } });
    const venc = (await api(dir, "GET", `/paquetes-cirugia/${id}`)).json.data.renglones[0];
    expect(venc).toMatchObject({ rentabilidad: "costos_vencidos", vencidos: true });
    expect((await api(dir, "POST", `/paquetes-cirugia/${id}/aprobar`, { data: {} })).json.error.message).toBe("Costos vencidos: UME (vigentes hasta 2020-01-31). Actualízalos antes de aprobar.");
    // Paquete nuevo con pérdida: avisa y pide segunda confirmación (90,000 + 70,000 + 30,000 + 18,000 = 208,000).
    const conPerdida = (await api(dir, "PUT", `/paquetes-cirugia/${id}`, { data: { costos: { UME: { precioPropuesto: 199999, vigenteHasta: "2027-06-30" } } } })).json.data;
    expect(conPerdida.renglones[0]).toMatchObject({ perdida: 8001, rentabilidad: "perdida", aviso: "Pierdes $8,001 en UME. Precio de Lymbika $199,999 / costo interno $208,000." });
    expect((await api(dir, "POST", `/paquetes-cirugia/${id}/aprobar`, { data: {} })).json.error.message).toBe("Pierdes $8,001 en UME. Confirma la pérdida y escribe el motivo.");
    await api(dir, "PUT", `/paquetes-cirugia/${id}`, { data: { costos: { UME: { precioPropuesto: 219999 } } } });
    const ap = (await api(dir, "POST", `/paquetes-cirugia/${id}/aprobar`, { data: {} })).json.data;
    expect(ap.estado).toBe("aprobado");
    const rate = await fetch(`${STRAPI_URL}/api/service-rates?filters[documentId][$eq]=${ap.publicados[0].serviceRate}&populate=items`).then((r) => r.json() as any);
    expect(rate.data[0]).toMatchObject({ package_label: "2 Niveles · Prueba" });
    expect(Number(rate.data[0].price)).toBe(219999);
    expect(JSON.stringify(rate.data[0])).not.toMatch(/90000|honorarios":/);
  });

  it("caso de 45 años: cuatro requisitos, documentos de EMA con «Falta formato»", async () => {
    const v = await vistaCaso();
    expect(v.edad).toBe(45);
    // El caso guarda el precio de Star pero es en EMA: se muestra el precio aprobado de EMA, sin cambiar el caso.
    expect(v.paquete).toMatchObject({ total: 169999, precioDe: "Hospital EMA", avisoPrecio: null, fichaInterna: true });
    expect(v.paquete.honorarios).toBeUndefined();
    expect(v.requisitos.map((r: any) => [r.clave, r.aplica, r.estado])).toEqual([
      ["resonancia_lumbar", "siempre", "falta"],
      ["rx_dinamicas_lumbar", "siempre", "falta"],
      ["protocolo_preoperatorio", "por_edad", "falta"],
      ["vpo", "por_edad", "falta"],
      ["extra_electromiografia", "siempre", "falta"],
    ]);
    expect(v.requisitos[2].pendienteDireccionMedica).toBe(true);
    expect(v.documentos.map((d: any) => [d.clave, d.formato])).toEqual([
      ["nota_posquirurgica", "falta_formato"],
      ["indicaciones_medicas", "falta_formato"],
      ["consentimiento_informado", "plantilla_pendiente"],
      ["resumen_clinico", "plantilla_pendiente"],
    ]);
    expect(v.listaMedicamentosRevisada).toBe(false);
    expect(v.puedeConfirmar).toBe(true);
    expect((await api(otroMedico, "GET", `/paquetes-cirugia/caso/${caso}`)).status).toBe(404);
  });

  it("sin fecha de nacimiento: «Falta fecha de nacimiento», no supone menos de 40", async () => {
    const v = (await api(dir, "PUT", `/paquetes-cirugia/caso/${caso}`, { data: { fechaNacimiento: null } })).json.data;
    expect(v.requisitos.find((r: any) => r.clave === "vpo").aplica).toBe("falta_fecha");
    expect(v.faltanParaListo).toContain("Falta fecha de nacimiento");
    await api(dir, "PUT", `/paquetes-cirugia/caso/${caso}`, { data: { fechaNacimiento: "1981-06-10" } });
  });

  it("«Que Lymbika lo consiga»: tarea con responsable y fecha; el requisito pasa a Pedido y no sale como atrasado", async () => {
    const r = await api(cirujano, "POST", `/paquetes-cirugia/caso/${caso}/requisito/resonancia_lumbar/conseguir`);
    expect(r.status).toBe(200);
    expect(r.json.tarea).toBeTruthy();
    const req = r.json.data.requisitos.find((x: any) => x.clave === "resonancia_lumbar");
    expect(req.estado).toBe("pedido");
    expect(req.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Repetir no crea otra tarea.
    expect((await api(cirujano, "POST", `/paquetes-cirugia/caso/${caso}/requisito/resonancia_lumbar/conseguir`)).json.tarea).toBe(r.json.tarea);
    // «Falta» y «No aplica» no aparecen como estudios pendientes.
    await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}/requisito/extra_electromiografia`, { data: { estado: "falta" } });
    const pend = (await api(dir, "GET", `/estudios?caso=${caso}&pendientes=true`)).json.data;
    expect(pend.map((e: any) => e.tipo)).toEqual(["Resonancia magnética de columna lumbar"]);
  });

  it("No aplica pide motivo y guarda autor; Revisado solo el cirujano; «Listo» solo con todo cerrado", async () => {
    const base = `/paquetes-cirugia/caso/${caso}/requisito`;
    expect((await api(cirujano, "PUT", `${base}/vpo`, { data: { estado: "no_aplica" } })).status).toBe(400);
    const na = (await api(cirujano, "PUT", `${base}/vpo`, { data: { estado: "no_aplica", motivo: "Motivo sintético" } })).json.data.requisitos.find((r: any) => r.clave === "vpo");
    expect(na).toMatchObject({ estado: "no_aplica", motivo: "Motivo sintético" });
    expect(na.noAplicaPor).toBeTruthy();
    expect((await api(dir, "PUT", `${base}/resonancia_lumbar`, { data: { estado: "revisado" } })).status).toBe(403);
    expect((await api(cirujano, "POST", `/paquetes-cirugia/caso/${caso}/listo`, { data: {} })).status).toBe(400);
    for (const c of ["resonancia_lumbar", "rx_dinamicas_lumbar", "extra_electromiografia"]) await api(cirujano, "PUT", `${base}/${c}`, { data: { estado: "revisado" } });
    await api(cirujano, "PUT", `${base}/protocolo_preoperatorio`, { data: { estado: "no_aplica", motivo: "Protocolo sintético ya hecho" } });
    expect((await api(dir, "POST", `/paquetes-cirugia/caso/${caso}/listo`, { data: {} })).status).toBe(403);
    const ok = await api(cirujano, "POST", `/paquetes-cirugia/caso/${caso}/listo`, { data: {} });
    expect(ok.status).toBe(200);
    expect(ok.json.data.listo).toBeTruthy();
  });

  it("si cambia un requisito después de «Listo», se quita la marca y el médico ve el aviso", async () => {
    const v = (await api(dir, "PUT", `/paquetes-cirugia/caso/${caso}/requisito/extra_electromiografia`, { data: { estado: "recibido" } })).json.data;
    expect(v.listo).toBeNull();
    expect(v.avisoListo.texto).toMatch(/^Ya no está «Listo para operar»: Electromiografía pasó de Revisado a Recibido/);
  });

  it("indicaciones médicas: avisan sin cambiar nada; firma solo el cirujano y cambiar después quita la firma", async () => {
    const datos = {
      dieta: "Ayuno 6 horas y luego dieta blanda",
      soluciones: ["Solución Hartmann 1000 ml para 8 horas"],
      cuidados: ["Deambulación asistida"],
      medicamentos: [
        { nombre: "Ketorolaco", dosis: "30 mg", via: "IV", frecuencia: "cada 8 horas", duracion: "48 horas" },
        { nombre: "Diclofenaco", dosis: "75 mg", via: "IM", frecuencia: "cada 12 horas", duracion: "2 días" },
        { nombre: "Cefalotina", dosis: "1 g", via: "IV", frecuencia: "cada 8 horas", duracion: "" },
      ],
    };
    const ruta = `/paquetes-cirugia/caso/${caso}/documento/indicaciones_medicas`;
    expect((await api(otroMedico, "PUT", ruta, { data: { datos } })).status).toBe(404);
    const d = (await api(cirujano, "PUT", ruta, { data: { datos } })).json.data;
    expect(d.estado).toBe("borrador");
    expect(d.datos.medicamentos[2].duracion).toBe("");
    expect(d.avisos.map((a: any) => a.tipo)).toEqual(expect.arrayContaining(["alergias", "aine_doble", "antibiotico_sin_duracion"]));
    expect((await api(dir, "PUT", ruta, { data: { firmar: true } })).status).toBe(403);
    expect((await api(cirujano, "PUT", ruta, { data: { firmar: true } })).json.data).toMatchObject({ estado: "listo" });
    const cambio = (await api(cirujano, "PUT", ruta, { data: { datos: { ...datos, dieta: "Dieta normal" } } })).json.data;
    expect(cambio).toMatchObject({ estado: "borrador", firmadoEn: null });
    // Marca + genérico también avisa.
    const marcas = (await api(cirujano, "PUT", ruta, { data: { datos: { ...datos, medicamentos: [{ nombre: "Dynastat", dosis: "40 mg", via: "IV", frecuencia: "cada 12 horas", duracion: "48 horas" }, datos.medicamentos[0]] } } })).json.data;
    expect(marcas.avisos.map((a: any) => a.texto)).toContain("Dos antiinflamatorios juntos: Dynastat (parecoxib) y Ketorolaco.");
    expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}/documento/consentimiento_informado`, { data: {} })).json.error.message).toBe("Plantilla pendiente de aprobar por dirección médica.");
    // La nota posquirúrgica espera el formato del hospital.
    expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}/documento/nota_posquirurgica`, { data: {} })).status).toBe(400);
  });

  it("cotización: versión congelada; cambiar el precio publicado no la toca; emitir otra pide motivo", async () => {
    const ruta = `/paquetes-cirugia/caso/${caso}/cotizacion`;
    expect((await api(cirujano, "POST", ruta, { data: { vigenteHasta: "2027-01-31" } })).status).toBe(403);
    expect((await api(coord, "POST", ruta, { data: {} })).json.error.message).toBe("Escribe hasta cuándo vale la cotización (hoy o después).");
    const v1 = (await api(coord, "POST", ruta, { data: { vigenteHasta: "2027-01-31" } })).json.data;
    expect(v1.cotizacion).toMatchObject({ version: 1, estado: "vigente", importe: 169999, hospital: "Hospital EMA", vigenteHasta: "2027-01-31", precioVersion: 1, vencida: false });
    expect(v1.cotizacion.conceptos).toContain("Paciente Hospital EMA");
    // El médico ve la cotización vigente, no las versiones.
    const vm = await vistaCaso();
    expect(vm.cotizacion).toMatchObject({ version: 1, importe: 169999 });
    expect(vm.cotizaciones).toBeNull();
    // Dirección sube el precio de EMA: la cotización v1 se respeta y el caso lo dice.
    const f = (await api(dir, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    expect(f.renglones.find((r: any) => r.nombre === "Hospital EMA")).toMatchObject({ versionPrecio: 1 });
    await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Hospital EMA", precio: 179999, confirmar: true, motivo: "Ajuste del hospital" } });
    const tras = (await api(coord, "GET", `/paquetes-cirugia/caso/${caso}`)).json.data;
    expect(tras.paquete).toMatchObject({ total: 179999, precioVersion: 2 });
    expect(tras.cotizacion).toMatchObject({ version: 1, importe: 169999 });
    expect(tras.avisoCotizacion).toBe("La cotización v1 se respeta: $169,999 en Hospital EMA hasta 2027-01-31. Hoy el precio en Hospital EMA es $179,999.");
    expect((await api(coord, "POST", ruta, { data: { vigenteHasta: "2027-02-15" } })).json.error.message).toBe("Ya hay una cotización emitida: escribe el motivo de la nueva versión.");
    const v2 = (await api(coord, "POST", ruta, { data: { vigenteHasta: "2027-02-15", motivo: "Nuevo precio del hospital" } })).json.data;
    expect(v2.cotizaciones.map((c: any) => [c.version, c.estado, c.importe, c.precioVersion])).toEqual([
      [2, "vigente", 179999, 2],
      [1, "reemplazada", 169999, 1],
    ]);
    expect(v2.avisoCotizacion).toBeNull();
  });

  it("comparativo: varios hospitales en una cotización; al elegir, el caso queda con ese hospital y precio", async () => {
    const alta = await api(cirujano, "POST", "/consultas/doctor/coordinar", { data: { opKey: "prueba51:compara", necesidades: [{ tipo: "cotizacion" }], pacienteNombre: "Paciente Sintético Opciones", pacienteTelefono: "6560005199", consentimiento: true } });
    const c2 = alta.json.data.caso;
    await api(cirujano, "PUT", `/paquetes-cirugia/caso/${c2}`, { data: { paquete: s.fase2.paquete.rateA } });
    const ruta = `/paquetes-cirugia/caso/${c2}/cotizacion`;
    const antes = (await api(coord, "GET", `/paquetes-cirugia/caso/${c2}`)).json.data;
    const nombres = antes.hospitalesConPrecio.map((h: any) => h.nombre);
    expect(nombres).toEqual(expect.arrayContaining(["Star Médica", "Hospital EMA"]));
    expect((await api(cirujano, "POST", ruta, { data: { hospitales: nombres, vigenteHasta: "2099-01-31" } })).status).toBe(403);
    expect((await api(coord, "POST", ruta, { data: { hospitales: ["Star Médica", "Hospital Inventado"], vigenteHasta: "2099-01-31" } })).json.error.message).toMatch(/Inventado no tiene precio autorizado/);
    const v = (await api(coord, "POST", ruta, { data: { hospitales: ["Star Médica", "Hospital EMA"], vigenteHasta: "2099-01-31" } })).json.data;
    expect(v.cotizacion).toMatchObject({ version: 1, hospital: "Star Médica y Hospital EMA", importe: 149999 });
    expect(v.cotizacion.opciones.map((o: any) => [o.hospital, o.importe])).toEqual([["Star Médica", 149999], ["Hospital EMA", 179999]]);
    expect(v.hospital).toBeNull();
    expect(v.avisoCotizacion).toBeNull();
    // Nunca salen honorarios ni costos.
    expect(JSON.stringify(v.cotizacion)).not.toMatch(/honorario":|costos|margen/i);
    const elegir = (jwt: string, hospital: string) => api(jwt, "POST", `${ruta}/elegir`, { data: { hospital } });
    expect((await elegir(otroMedico, "Hospital EMA")).status).toBe(404);
    expect((await elegir(cirujano, "UME")).status).toBe(400);
    const e = (await elegir(cirujano, "Hospital EMA")).json.data;
    expect(e.hospital.nombre).toBe("Hospital EMA");
    expect(e.cotizacion).toMatchObject({ version: 1, elegida: "Hospital EMA", importe: 179999, hospital: "Hospital EMA" });
    expect(e.cotizacion.opciones).toHaveLength(2);
    expect(e.paquete).toMatchObject({ total: 179999, precioDe: "Hospital EMA" });
    expect(e.autorizacionClinica).toBeNull();
  });

  it("lo propio del paciente: estudios, material y equipo sin tocar la plantilla ni el paquete", async () => {
    const ruta = `/paquetes-cirugia/caso/${caso}/ajuste`;
    expect((await api(otroMedico, "POST", ruta, { data: { tipo: "estudio", nombre: "Densitometría ósea" } })).status).toBe(404);
    expect((await api(cirujano, "POST", ruta, { data: { tipo: "estudio", nombre: "Resonancia magnética de columna lumbar" } })).json.error.message).toBe("Eso ya está en este caso.");
    await api(cirujano, "POST", ruta, { data: { tipo: "estudio", nombre: "Densitometría ósea" } });
    await api(cirujano, "POST", ruta, { data: { tipo: "material", nombre: "Malla sintética de prueba" } });
    const v = (await api(cirujano, "POST", ruta, { data: { tipo: "equipo", nombre: "Neurofisiólogo" } })).json.data;
    expect(v.requisitos.map((r: any) => r.clave)).toContain("extra_estudio_densitometria_osea");
    expect(v.material).toEqual(expect.arrayContaining([{ nombre: "Malla sintética de prueba", delPaciente: true, clave: "extra_material_malla_sintetica_de_prueba" }]));
    expect(v.equipoQuirurgico.map((e: any) => e.nombre)).toEqual(expect.arrayContaining(["Primer ayudante", "Anestesiólogo", "Neurofisiólogo"]));
    expect(v.preparacion.completa).toBe(false);
    expect(v.preparacion.pendientes).toContain("Densitometría ósea: Falta");
    // La plantilla y el paquete no cambiaron.
    const f = (await api(cirujano, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    expect(f.requisitos.map((r: any) => r.clave)).not.toContain("extra_estudio_densitometria_osea");
    expect(f.equipoInsumos ?? []).not.toContain("Malla sintética de prueba");
    // Quitar lo agregado (aún no pedido).
    const q = (await api(cirujano, "POST", ruta, { data: { tipo: "estudio", quitar: "extra_estudio_densitometria_osea" } })).json.data;
    expect(q.requisitos.map((r: any) => r.clave)).not.toContain("extra_estudio_densitometria_osea");
  });

  it("integridad: el paquete corresponde al procedimiento, al cirujano y al hospital; las rutas genéricas no lo cambian", async () => {
    const ruta = `/paquetes-cirugia/caso/${caso}`;
    expect((await api(dir, "PUT", ruta, { data: { paquete: s.fase2.catalogo.paquetes.rodilla } })).status).toBe(400);
    const otro = await api(dir, "PUT", ruta, { data: { paquete: s.fase2.paquete.rateB } });
    expect(otro.json.error.message).toMatch(/^Ese paquete es de .+, no del cirujano del caso\.$/);
    expect((await api(dir, "PUT", ruta, { data: { hospital: s.fase2.hospitales.norte } })).json.error.message).toMatch(/no está en el paquete\.$/);
    const ema = (await api(dir, "GET", `/paquetes-cirugia/${ficha}`)).json.data.hospitales.find((h: any) => h.nombre === "Hospital EMA").serviceRate;
    expect((await api(dir, "PUT", ruta, { data: { paquete: ema, hospital: s.fase2.paquete.hospitales.star } })).json.error.message).toBe("Ese precio es de Hospital EMA.");
    // PUT /cases/:id y POST /cases ignoran paquete, cotizaciones, ajustes y autorización clínica.
    await api(dir, "PUT", `/cases/${caso}`, { data: { paqueteCirugia: s.fase2.paquete.rateLymbika, listoParaOperarEn: new Date().toISOString(), cotizaciones: [] } });
    const v = await vistaCaso();
    expect(v.paquete.documentId).toBe(s.fase2.paquete.rateA);
    expect(v.autorizacionClinica).toBeNull();
    expect(v.cotizacion).toMatchObject({ version: 2 });
  });

  it("preparación administrativa ≠ autorización clínica: el sistema nunca autoriza la cirugía", async () => {
    // Un estudio propio del paciente deja la preparación incompleta.
    const r = await api(cirujano, "POST", `/paquetes-cirugia/caso/${caso}/ajuste`, { data: { tipo: "estudio", nombre: "Densitometría ósea" } });
    expect(r.json.error?.message ?? null).toBeNull();
    const v = r.json.data;
    expect(v.preparacion).toMatchObject({ completa: false });
    expect(v.preparacion.pendientes).toContain("Densitometría ósea: Falta");
    expect(v.autorizacionClinica).toBeNull();
    // Ni el equipo ni dirección la dan; solo el cirujano y con la preparación completa.
    expect((await api(dir, "POST", `/paquetes-cirugia/caso/${caso}/listo`, { data: {} })).status).toBe(403);
    expect((await api(cirujano, "POST", `/paquetes-cirugia/caso/${caso}/listo`, { data: {} })).status).toBe(400);
  });

  it("si el paciente entra por un precio, su caso nace con ese paquete", async () => {
    const folio = `Paciente Sintético 51 ${Date.now()}`;
    const r = await fetch(`${STRAPI_URL}/api/cases/intake`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ narrative: "Dolor lumbar sintético", fullName: folio, phone: "6560000051", consent: true, medicalServiceSlug: "cirugia-de-hernias-lumbares", paquete: s.fase2.paquete.rateLymbika }),
    });
    expect(r.status).toBe(200);
    const { caseNumber } = (await r.json()) as any;
    const lista = (await api(dir, "GET", `/cases?filters[caseNumber][$eq]=${caseNumber}`)).json.data;
    const v = (await api(dir, "GET", `/paquetes-cirugia/caso/${lista[0].documentId}`)).json.data;
    expect(v.paquete).toMatchObject({ documentId: s.fase2.paquete.rateLymbika, total: 149999 });
    expect(v.faltanParaListo).toContain("Falta fecha de nacimiento");
  });
});
