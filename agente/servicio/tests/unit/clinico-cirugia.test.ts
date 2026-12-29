/** Datos clínicos que confirma el cirujano (28-dic-2026): lectura del texto, preguntas y confirmaciones. */
import { describe, expect, it } from "vitest";
import { campos, confirmar, esColumna, leerAlergias, leerClinico, leerNivel, preguntas, validarNivel, type Valores } from "../../../../src/api/entrega/utils/clinico-cirugia.ts";
import { limpiarConfirmaciones } from "../../../../src/api/entrega/utils/avisos-medico.ts";

const vacio: Valores = { lado: null, nivel: null, alergias: null, medicamentos: [] };
const yo = { id: 7, nombre: "Dr. Sintético A" };

describe("lectura de lo que escribe o dicta el cirujano", () => {
  it("lee lado, nivel, alergias e «igual que la última vez»", () => {
    const l = leerClinico("Laura Méndez, hernia L4-L5 izquierda, alérgica a la penicilina, igual que la última vez");
    expect(l).toMatchObject({ lado: "izquierdo", nivel: "L4-L5", alergias: "penicilina", igual: true, avisos: [] });
  });
  it("niveles en otras formas y varios a la vez; nunca vértebras sueltas", () => {
    expect(leerNivel("l5 s1")).toBe("L5-S1");
    expect(leerNivel("C5/C6 y C6-C7")).toBe("C5-C6 y C6-C7");
    expect(leerNivel("L3 a L4")).toBe("L3-L4");
    expect(leerNivel("L2-L5")).toBeNull();
    expect(leerNivel("hernia lumbar de un nivel")).toBeNull();
    expect(validarNivel("No aplica")).toBe("No aplica");
    expect(validarNivel("cualquier cosa")).toBeUndefined();
  });
  it("«sin alergias» es Ninguna porque lo dijo él; si no dice nada, queda vacío", () => {
    expect(leerClinico("niega alergias").alergias).toBe("Ninguna");
    expect(leerClinico("hernia L4-L5 derecha").alergias).toBeNull();
  });
  it("izquierdo y derecho a la vez: no elige, pregunta", () => {
    const l = leerClinico("dolor izquierdo que irradia a pierna derecha");
    expect(l.lado).toBeNull();
    expect(l.avisos[0]).toMatch(/elige el lado/);
  });
});

describe("alergias: nunca «Ninguna» si el texto menciona una", () => {
  it("los cuatro casos del Dr. Parra", () => {
    expect(leerClinico("No tiene alergia a penicilina, pero es alérgica a sulfas").alergias).toBe("sulfas");
    expect(leerClinico("Niega alergias a medicamentos, alérgico al látex").alergias).toBe("látex");
    expect(leerClinico("Alérgico a penicilina, sulfas y látex").alergias).toBe("penicilina, sulfas, látex");
    expect(leerClinico("niega alergias").alergias).toBe("Ninguna");
  });
  it("otras formas de decirlo", () => {
    expect(leerAlergias("alérgica a la penicilina y al ibuprofeno").valor).toBe("penicilina, ibuprofeno");
    expect(leerAlergias("Alergias: ninguna").valor).toBe("Ninguna");
    expect(leerAlergias("sin alergias conocidas, hernia L4-L5").valor).toBe("Ninguna");
    expect(leerAlergias("no es alérgico").valor).toBe("Ninguna");
    expect(leerAlergias("niega alergias, alérgico al látex").valor).toBe("látex");
    expect(leerAlergias("hernia L4-L5 izquierda, alérgica a sulfas, igual que la última vez").valor).toBe("sulfas");
    expect(leerAlergias("Alergias: penicilina").valor).toBe("penicilina");
  });
  it("con duda no pone valor y pide que lo escriba", () => {
    for (const t of ["es alérgica", "alérgica a penicilina, L4-L5 izquierda y igual", "Niega alergias a medicamentos"]) {
      const r = leerAlergias(t);
      expect(r.valor, t).not.toBe("Ninguna");
      if (t !== "Niega alergias a medicamentos") expect(r).toEqual({ valor: null, duda: true });
    }
    const l = leerClinico("es alérgica");
    expect(l.alergias).toBeNull();
    expect(l.avisos.join(" ")).toMatch(/escríbelas tú/);
  });
  it("negar una alergia concreta no es «Ninguna»", () => {
    expect(leerAlergias("alérgica a penicilina y no a sulfas").valor).toBe("penicilina");
    expect(leerAlergias("no tiene alergia a penicilina").valor).toBeNull();
  });
});

describe("confirmar, no llenar", () => {
  it("vacío es Falta y no se confirma; lo leído queda por confirmar", () => {
    const v: Valores = { ...vacio, lado: "izquierdo", nivel: "L4-L5" };
    const r = confirmar({}, v, ["lado", "alergias"], yo);
    expect(r.hechos).toEqual(["lado"]);
    const cs = campos(v, r.confirmaciones, true);
    expect(cs.find((c) => c.clave === "lado")).toMatchObject({ estado: "confirmado", confirmadoPor: "Dr. Sintético A" });
    expect(cs.find((c) => c.clave === "nivel")?.estado).toBe("por_confirmar");
    expect(cs.find((c) => c.clave === "alergias")?.estado).toBe("falta");
  });
  it("si cambia el valor, se borra su confirmación y se pide otra vez", () => {
    const v: Valores = { ...vacio, alergias: "penicilina" };
    const { confirmaciones } = confirmar({}, v, ["alergias"], yo);
    const limpias = limpiarConfirmaciones(confirmaciones, { alergias: "penicilina y sulfas" });
    expect(limpias.alergias).toBeUndefined();
    expect(campos({ ...v, alergias: "penicilina y sulfas" }, confirmaciones, true).find((c) => c.clave === "alergias")?.estado).toBe("por_confirmar");
  });
  it("dosis: falta si algún medicamento no la tiene; cambiar la dosis quita la confirmación", () => {
    const v: Valores = { ...vacio, medicamentos: [{ nombre: "Ketorolaco", dosis: "30 mg" }, { nombre: "Omeprazol", dosis: "" }] };
    expect(campos(v, {}, true).find((c) => c.clave === "dosis")?.estado).toBe("falta");
    const ok: Valores = { ...vacio, medicamentos: [{ nombre: "Ketorolaco", dosis: "30 mg" }] };
    const { confirmaciones } = confirmar({}, ok, ["medicamentos", "dosis"], yo);
    const otra: Valores = { ...vacio, medicamentos: [{ nombre: "Ketorolaco", dosis: "60 mg" }] };
    const cs = campos(otra, confirmaciones, true);
    expect(cs.find((c) => c.clave === "medicamentos")?.estado).toBe("confirmado");
    expect(cs.find((c) => c.clave === "dosis")?.estado).toBe("por_confirmar");
  });
  it("pregunta solo lo que falta, una a la vez, máximo 3", () => {
    const ps = preguntas(campos(vacio, {}, true));
    expect(ps.map((p) => p.clave)).toEqual(["lado", "nivel", "alergias"]);
    expect(ps[0].opciones.map((o) => o.texto)).toContain("Izquierdo");
    expect(ps[2].opciones.map((o) => o.texto)).toEqual(["Ninguna"]);
    expect(preguntas(campos({ ...vacio, lado: "derecho", nivel: "L5-S1", alergias: "Ninguna" }, {}, true)).map((p) => p.clave)).toEqual(["medicamentos"]);
  });
});

describe("nivel solo en cirugía de columna", () => {
  it("reconoce columna por el paquete o el procedimiento", () => {
    expect(esColumna(["Columna lumbar (prueba)"])).toBe(true);
    expect(esColumna([null, "Microdiscectomía L4-L5"])).toBe(true);
    expect(esColumna(["Hernia de disco cervical"])).toBe(true);
    expect(esColumna(["Hernia inguinal", "Hernia (prueba)"])).toBe(false);
    expect(esColumna(["Artroscopia de rodilla"])).toBe(false);
    expect(esColumna([null, undefined])).toBe(false);
  });
  it("sin columna, el nivel no sale ni se pregunta", () => {
    const cs = campos(vacio, {}, true, false);
    expect(cs.map((c) => c.clave)).not.toContain("nivel");
    expect(preguntas(cs).map((p) => p.clave)).toEqual(["lado", "alergias", "medicamentos"]);
    expect(preguntas(campos(vacio, {}, true, true)).map((p) => p.clave)).toEqual(["lado", "nivel", "alergias"]);
  });
});
