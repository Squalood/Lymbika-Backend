/**
 * Prueba 16 — El asistente con todas las fuentes: catálogo publicado
 * (procedimientos con paquetes y precios por doctor, doctores, hospitales,
 * clínicas, productos), resumen del dashboard y bitácora del caso con lo
 * capturado de WhatsApp. Todo contra el Strapi local sembrado (sintético).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, ctxDe, exigirStrapi, herramientaMcp, salidaHerramienta, semilla, type Semilla } from "../ayuda.ts";
import { olvidarIndices } from "../../src/servicios/catalogo.ts";

let s: Semilla;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  olvidarIndices();
});

const usar = async (quien: keyof Semilla["usuarios"], nombre: string, args: Record<string, unknown>) =>
  salidaHerramienta(await herramientaMcp(ctxDe(s, quien), nombre).handler(args, {}));

describe("prueba 16: catálogo, resumen y bitácora", () => {
  it("encuentra el procedimiento sin acentos ni mayúsculas, con su paquete, precio en MXN, doctor, clínica y enlace", async () => {
    const r = await usar("coord1", "consultar_catalogo", { buscar: "HÉRNIA", tipo: "procedimiento" });
    expect(r.status).toBe("found");
    const hernia = r.data.procedimientos.find((p: any) => p.procedimiento === "Hernia (prueba)");
    expect(hernia).toBeTruthy();
    expect(hernia.especialidad).toBe("Cirugía general (prueba)");
    expect(hernia.hospitales.sort()).toEqual(["Hospital Sintético Norte", "Hospital Sintético Sur"]);
    expect(hernia.enlace).toMatch(/\/specialty\/cirugia-general-prueba\/hernia-prueba$/);
    const paquete = hernia.paquetes.find((p: any) => p.paquete === "Hernia inguinal — paquete completo");
    expect(Number(paquete.precioMxn)).toBe(45900);
    expect(paquete.doctor).toBe("Dr. Sintético A");
    expect(paquete.clinica).toBe("Clínica Sintética Centro");
    expect(paquete.incluye).toEqual(["Honorarios del cirujano", "Hospital, una noche"]);
    expect(paquete.noIncluye).toEqual(["Estudios preoperatorios"]);
    expect(r.data.fuente).toMatch(/MXN/);
  });

  it("sin tipo busca en procedimientos, doctores, hospitales y clínicas; un doctor trae su consulta y sus procedimientos", async () => {
    const r = await usar("coord1", "consultar_catalogo", { buscar: "sintetico a" });
    const doctor = r.data.doctores?.find((d: any) => d.doctor === "Dr. Sintético A");
    expect(doctor).toBeTruthy();
    expect(Number(doctor.consultaMxn)).toBe(900);
    expect(doctor.especialidades).toContain("Cirugía general (prueba)");
    expect(doctor.procedimientos.some((p: any) => p.procedimiento === "Hernia (prueba)" && Number(p.precioMxn) === 45900)).toBe(true);
    expect(doctor.enlace).toMatch(/\/doctor\/dr-sintetico-a$/);

    const clinica = (await usar("coord1", "consultar_catalogo", { buscar: "clinica centro", tipo: "clinica" })).data.clinicas[0];
    expect(clinica).toMatchObject({ clinica: "Clínica Sintética Centro", horario: "Lunes a viernes 9:00–18:00", hospitales: ["Hospital Sintético Norte"] });
  });

  it("productos de la farmacia: precio y precio de miembro; sin coincidencias lo dice", async () => {
    const r = await usar("coord1", "consultar_catalogo", { buscar: "paracetamol", tipo: "producto" });
    const p = r.data.productos.find((x: any) => x.producto === "Paracetamol Sintético 500 mg");
    expect(Number(p.precioMxn)).toBe(35);
    expect(Number(p.precioMiembroMxn)).toBe(30);
    const nada = await usar("coord1", "consultar_catalogo", { buscar: "zzzz inexistente", tipo: "producto" });
    expect(nada.data.encontrados).toBe(0);
    expect(nada.data.sugerencia).toBeTruthy();
  });

  it("el catálogo se lee como el sitio (sin sesión): no depende de los permisos del rol del equipo", async () => {
    const conJwt = await api(s.usuarios.coord1.jwt, "GET", "/service-rates");
    expect(conJwt.status).toBe(403); // el rol de coordinación no tiene permisos de catálogo
    const r = await usar("coord1", "consultar_catalogo", { buscar: "rodilla", tipo: "procedimiento" });
    expect(Number(r.data.procedimientos[0].paquetes[0].precioMxn)).toBe(120000);
  });

  it("resumen del día y de la semana: los mismos datos que calcula Strapi para el dashboard", async () => {
    const diario = await usar("coord1", "resumen_operacion", { periodo: "diario" });
    const directo = (await api(s.usuarios.coord1.jwt, "GET", "/resumenes/diario")).json.data;
    expect(diario.status).toBe("found");
    expect(diario.data.resumen.conteos).toEqual(directo.conteos);
    expect(diario.data.resumen.casosAbiertos).toBe(directo.casosAbiertos);
    const semanal = await usar("coord1", "resumen_operacion", { periodo: "semanal" });
    expect(semanal.data.resumen).toHaveProperty("avancesEtapa");
    const malo = await usar("coord1", "resumen_operacion", { periodo: "anual" });
    expect(malo.status).toBe("failed");
  });

  it("el expediente trae la bitácora del caso, con lo capturado de WhatsApp, y el especialista no ve la de casos ajenos", async () => {
    const texto = "Captura de WhatsApp (sintética): la paciente confirma estudios para el 2/12.";
    const post = await api(s.usuarios.coord1.jwt, "POST", "/actividades", {
      data: { caso: s.casos.F07, tipo: "captura", texto, opKey: `prueba16:${Date.now()}` },
    });
    expect(post.status).toBeLessThan(300);

    const e = await usar("coord1", "leer_expediente", { caso: "LYM-TEST-F07" });
    const captura = e.data.bitacora.find((a: any) => a.texto === texto);
    expect(captura).toMatchObject({ tipo: "captura", autor: expect.any(String) });
    expect(e.data.bitacora.length).toBeLessThanOrEqual(30);

    const ajeno = await usar("esp1", "leer_expediente", { caso: "LYM-TEST-F04" });
    expect(ajeno.status).toBe("failed");
    expect(ajeno.error.code).toBe("NOT_FOUND");
  });
});
