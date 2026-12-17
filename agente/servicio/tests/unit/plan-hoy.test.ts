/** «hoy: …» en el grupo: partir el plan, tipo de trabajo y acuse. */
import { describe, expect, it } from "vitest";
import { partirPlan, textoPlanAnotado, tipoParaPlan } from "../../../../src/api/operacion/utils/pm-grupo.ts";
import { ES_PLAN } from "../../src/grupo/grupo.ts";

describe("plan del día por el grupo", () => {
  it("separa por comas, renglones, punto y coma o números", () => {
    expect(partirPlan("hoy: llamar a Ana LYM-2026-000102, cotización de Luis, visitar al Dr. Ríos")).toEqual([
      "Llamar a Ana LYM-2026-000102", "Cotización de Luis", "Visitar al Dr. Ríos",
    ]);
    expect(partirPlan("Hoy:\n- subir estudios de Pedro\n- confirmar citas de mañana")).toEqual(["Subir estudios de Pedro", "Confirmar citas de mañana"]);
    expect(partirPlan("plan: 1) inventario 2) pedido a proveedor 3) corte de caja")).toEqual(["Inventario", "Pedido a proveedor", "Corte de caja"]);
    expect(partirPlan("hoy - revisar agenda; mandar cotizaciones")).toEqual(["Revisar agenda", "Mandar cotizaciones"]);
  });

  it("máximo 5, sin repetidos; no es plan si no empieza con «hoy:»", () => {
    expect(partirPlan("hoy: uno uno, dos dos, tres tres, cuatro, cinco, seis, uno uno")?.length).toBe(5);
    expect(partirPlan("hoy voy tarde")).toBeNull();
    expect(partirPlan("1 hecho")).toBeNull();
    expect(ES_PLAN.test("hoy: algo")).toBe(true);
    expect(ES_PLAN.test("hoy llego a las 10")).toBe(false);
  });

  it("tipo: con caso seguimiento; sin caso según su área", () => {
    expect(tipoParaPlan({ areas: ["seguimiento"] as any }, true)).toBe("seguimiento");
    expect(tipoParaPlan({ areas: ["seguimiento", "comercial"] as any }, false)).toBe("comercial");
    expect(tipoParaPlan({ areas: [] as any }, false)).toBe("administracion_apoyo");
  });

  it("acuse con números para contestar", () => {
    expect(textoPlanAnotado("Marco", [{ n: 2, titulo: "Cotización de Luis" }], 3)).toBe("Marco, anotado:\n2) Cotización de Luis\n\nLlevas 3 para hoy. Cuando termines una: «2 hecho».");
    expect(textoPlanAnotado("Marco", [], 3)).toMatch(/ya lo tenías/);
  });
});
