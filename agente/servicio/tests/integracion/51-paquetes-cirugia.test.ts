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

  it("equipo: costos por hospital; sin porcentajes de dirección dice «Faltan costos» y no se aprueba", async () => {
    const r = await api(dir, "PUT", `/paquetes-cirugia/${ficha}`, {
      data: {
        honorarios: 1, // Lymbika no toca honorarios
        costos: { "Star Médica": { hospital: 30000, insumos: 15000 }, "Hospital EMA": { hospital: 35000, insumos: 15000, precioPropuesto: 169999 } },
      },
    });
    expect(r.json.data.honorarios).toBe(80000);
    expect(r.json.data.faltanCostos).toEqual(
      expect.arrayContaining(["Star Médica: Porcentaje de primer ayudante (lo define dirección)", "UME: Hospital", "UME: Precio de Lymbika"]),
    );
    const no = await api(dir, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: { hospitales: ["Hospital EMA"] } });
    expect(no.status).toBe(400);
    expect(no.json.error.message).toMatch(/^Faltan costos: Hospital EMA/);
    expect((await api(cirujano, "PUT", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares/porcentajes", { data: { primerAyudante: 20 } })).status).toBe(403);
    expect((await api(dir, "PUT", "/paquetes-cirugia/plantillas/cirugia-de-hernias-lumbares/porcentajes", { data: { primerAyudante: 20, anestesiologo: 25 } })).json.data).toEqual({ primerAyudante: 20, segundoAyudante: null, anestesiologo: 25 });
    const v = (await api(dir, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    const star = v.renglones.find((x: any) => x.nombre === "Star Médica");
    expect(star).toMatchObject({ costo: 161000, total: 149999, margen: -11001, faltan: [] });
    expect(star.aviso).toBe("Precio actual $149,999 / precio propuesto $161,000. Costo interno $161,000.");
    const tareas = (await api(dir, "GET", "/tareas?tipo=decision_direccion&estado=abiertas&pageSize=200")).json.data;
    expect(tareas.some((t: any) => /^Decisión de precio: 1 Nivel · Sin instrumentación en Star Médica/.test(t.titulo))).toBe(true);
  });

  it("dirección: aprueba por hospital, publica uno por hospital, pide cambios y cambia el precio aparte con confirmación", async () => {
    expect((await api(cirujano, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: {} })).status).toBe(403);
    // Star pierde $11,001 a su precio publicado: sin segunda confirmación y motivo no se aprueba.
    const sinMotivo = await api(dir, "POST", `/paquetes-cirugia/${ficha}/aprobar`, { data: { hospitales: ["Star Médica", "Hospital EMA"], confirmarPerdida: true } });
    expect(sinMotivo.status).toBe(400);
    expect(sinMotivo.json.error.message).toBe("Pierdes $11,001 en Star Médica. Confirma la pérdida y escribe el motivo.");
    const ap = await api(dir, "POST", `/paquetes-cirugia/${ficha}/aprobar`, {
      data: { hospitales: ["Star Médica", "Hospital EMA"], confirmarPerdida: true, motivoPerdida: "Precio de lanzamiento por tres meses" },
    });
    expect(ap.status).toBe(200);
    const bit = (await api(dir, "GET", "/actividades?pageSize=50")).json.data ?? [];
    expect(bit.some((x: any) => /Con pérdida \(Star Médica \$11,001\); motivo: Precio de lanzamiento por tres meses/.test(x.texto))).toBe(true);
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
    // Cambiar el precio publicado: aparte y solo con confirmación.
    expect((await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 161000 } })).status).toBe(400);
    const cp = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 161000, confirmar: true } });
    expect(cp.json.data).toEqual({ hospital: "Star Médica", de: 149999, a: 161000, perdida: null, costosCompletos: true });
    // Pedir cambios regresa el paquete al cirujano con el motivo.
    expect((await api(dir, "POST", `/paquetes-cirugia/${ficha}/cambios`, { data: {} })).status).toBe(400);
    expect((await api(dir, "POST", `/paquetes-cirugia/${ficha}/cambios`, { data: { motivo: "UME: confirma si operas ahí" } })).json.data).toMatchObject({ estado: "rechazado" });
    const vm = (await api(cirujano, "GET", `/paquetes-cirugia/${ficha}`)).json.data;
    expect(vm).toMatchObject({ estado: "rechazado", motivoRechazo: "UME: confirma si operas ahí" });
    expect(vm.renglones.find((r: any) => r.nombre === "Hospital EMA").aprobado).toBe(true);
    // Regresarlo a Star a su precio para los casos de abajo.
    // Bajar el precio a pérdida también pide segunda confirmación y motivo.
    const baja = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 149999, confirmar: true } });
    expect(baja.json.error.message).toBe("Pierdes $11,001 en Star Médica. Confirma la pérdida y escribe el motivo.");
    const ok = await api(dir, "POST", `/paquetes-cirugia/${ficha}/precio`, { data: { hospital: "Star Médica", precio: 149999, confirmar: true, confirmarPerdida: true, motivoPerdida: "Regresa al precio de la campaña" } });
    expect(ok.json.data).toMatchObject({ a: 149999, perdida: 11001 });
  });

  it("paquete nuevo: no se aprueba incompleto; completo crea su service-rate", async () => {
    const n = await api(cirujano, "POST", "/paquetes-cirugia", { data: { cirugia: "cirugia-de-hernias-lumbares", nombre: "2 Niveles · Prueba" } });
    const id = n.json.data.documentId;
    expect(n.json.data.publicado).toBeNull();
    await api(cirujano, "PUT", `/paquetes-cirugia/${id}`, { data: { hospitales: [{ nombre: "UME" }], honorarios: 90000, equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo", participa: false }], nuevo: { nombre: "2 Niveles · Prueba", incluye: ["Honorarios del cirujano"], noIncluye: ["Estudios"] } } });
    await api(cirujano, "POST", `/paquetes-cirugia/${id}/enviar`);
    expect((await api(dir, "POST", `/paquetes-cirugia/${id}/aprobar`, { data: {} })).json.error.message).toMatch(/^Faltan costos: UME \(Hospital, Insumos, Precio de Lymbika\)/);
    // Paquete nuevo con pérdida: avisa y pide segunda confirmación (90,000 + 70,000 + 30,000 + 18,000 = 208,000).
    const conPerdida = (await api(dir, "PUT", `/paquetes-cirugia/${id}`, { data: { costos: { UME: { hospital: 70000, insumos: 30000, precioPropuesto: 199999 } } } })).json.data;
    expect(conPerdida.renglones[0]).toMatchObject({ perdida: 8001, aviso: "Pierdes $8,001 en UME. Precio de Lymbika $199,999 / costo interno $208,000." });
    expect((await api(dir, "POST", `/paquetes-cirugia/${id}/aprobar`, { data: {} })).json.error.message).toBe("Pierdes $8,001 en UME. Confirma la pérdida y escribe el motivo.");
    await api(dir, "PUT", `/paquetes-cirugia/${id}`, { data: { costos: { UME: { hospital: 70000, insumos: 30000, precioPropuesto: 219999 } } } });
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
