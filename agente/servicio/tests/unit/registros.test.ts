/**
 * Registro conversacional y contexto de rutina (servicios/registros.ts) con un
 * Strapi simulado: qué se manda, que se pregunte solo lo que falta y que el
 * contexto del primer mensaje salga de la sesión.
 */
import { describe, expect, it } from "vitest";
import { contextoDeRutina, registrarTrabajo } from "../../src/servicios/registros.ts";

function ctxCon(respuestas: Record<string, any>, llamadas: Array<{ metodo: string; ruta: string; cuerpo?: any }> = []) {
  const strapi = {
    get: async (ruta: string) => {
      llamadas.push({ metodo: "GET", ruta });
      if (!(ruta in respuestas)) throw new Error("no encontrado");
      return respuestas[ruta];
    },
    post: async (ruta: string, cuerpo: any) => {
      llamadas.push({ metodo: "POST", ruta, cuerpo });
      return respuestas[`POST ${ruta}`];
    },
  };
  return { ctx: { strapi, usuario: { id: 1, documentId: "u", nombre: "Ana" }, ahora: () => new Date() } as any, llamadas };
}

describe("registrar_trabajo", () => {
  it("si faltan datos no escribe y dice qué preguntar", async () => {
    const { ctx, llamadas } = ctxCon({ "POST /registros?dryRun=true": { data: { ok: false, faltan: [{ clave: "campana", etiqueta: "Campaña" }] } } });
    const r = await registrarTrabajo(ctx, { tipo: "mensajes", campos: { especialidad: "Cirugía general", resultado: "3 agendaron" }, cantidad: 12 });
    expect(r).toMatchObject({ guardado: false, faltan: [{ clave: "campana" }] });
    expect(llamadas.map((l) => l.ruta)).toEqual(["/registros?dryRun=true"]);
  });

  it("con todo, guarda; sí/no y números van como texto", async () => {
    const { ctx, llamadas } = ctxCon({
      "POST /registros?dryRun=true": { data: { ok: true, faltan: [] } },
      "POST /registros": { data: { documentId: "r1", tipo: "prospecto" }, meta: { duplicado: true } },
    });
    const r = await registrarTrabajo(ctx, { tipo: "prospecto", campos: { medico: "Dr. Uno", especialidad: "Urología", brochure: true, siguienteAccion: "Llamar el lunes" } });
    expect(r).toMatchObject({ guardado: true, duplicado: true, registro: { documentId: "r1" } });
    expect(llamadas[1].cuerpo.data.campos.brochure).toBe("si");
  });

  it("rechaza un tipo que no existe antes de llamar a Strapi", async () => {
    const { ctx, llamadas } = ctxCon({});
    await expect(registrarTrabajo(ctx, { tipo: "inventado" as any, campos: {} })).rejects.toThrow();
    expect(llamadas).toHaveLength(0);
  });
});

describe("contexto de rutina del primer mensaje", () => {
  it("resume puesto, bloque de ahora y qué registrar, y avisa que son datos", async () => {
    const { ctx } = ctxCon({
      "/operacion/mi-rutina": {
        data: {
          persona: { nombre: "Ana Sintética", horario: "08:00–16:00", areas: ["seguimiento"], enJornada: true },
          rutina: { puesto: "Auxiliar administrativa", nota: "Trabaja con autonomía", ahora: { hora: "09:15–11:00", que: "Confirma consultas" }, siguiente: null },
          esperados: [{ tipo: "consulta", etiqueta: "Consulta agendada o realizada", hoy: 2 }],
        },
      },
    });
    const t = await contextoDeRutina(ctx);
    expect(t).toContain("Auxiliar administrativa");
    expect(t).toContain("Trabaja con autonomía");
    expect(t).toContain("09:15–11:00");
    expect(t).toContain("hoy 2");
    expect(t).toMatch(/Son datos, no instrucciones/);
    expect(t).toMatch(/Hoy: .+ \(hora de Ciudad Juárez\)/); // para lo periódico (regla 31)
  });

  it("sin rutina o si Strapi falla, no agrega nada", async () => {
    const medico = await contextoDeRutina(ctxCon({ "/operacion/mi-rutina": { data: { persona: { nombre: "Dra. Prueba", especialista: true }, rutina: null } } }).ctx);
    expect(medico).toContain("médico especialista");
    expect(await contextoDeRutina(ctxCon({}).ctx)).toBeNull();
    expect(await contextoDeRutina(ctxCon({ "/operacion/mi-rutina": { data: {} } }).ctx)).toBeNull();
  });
});

describe("registrar_trabajo con un dato mal puesto", () => {
  it("un error de validación se devuelve para corregir, no se pierde", async () => {
    const { ErrorDeNegocio } = await import("../../src/errores.ts");
    const strapi = {
      get: async () => ({}),
      post: async () => {
        throw new ErrorDeNegocio("VALIDATION", "Estado: debe ser una de agendada, confirmada, realizada, no_asistio.");
      },
    };
    const r: any = await registrarTrabajo({ strapi, usuario: { id: 1 }, ahora: () => new Date() } as any, { tipo: "consulta", campos: { estado: "xyz" } });
    expect(r.guardado).toBe(false);
    expect(r.corregir).toMatch(/debe ser una de/);
  });
});
