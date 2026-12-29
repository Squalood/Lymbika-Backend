/** Alergias contra la receta por sustancia (28-dic-2026, Dr. Parra). Marcas sintéticas con su sal real. */
import { describe, expect, it } from "vitest";
import { leerAlergenos, revisarAlergias, sinConfirmar, sustanciasDeSal } from "../../../../src/api/consulta/utils/alergias-receta.ts";

// Catálogo sintético: lo que importa es la sustancia capturada, no el nombre comercial.
const CATALOGO: Record<string, string[]> = {
  bactrim: sustanciasDeSal("Sulfametoxazol / Trimetoprima"),
  febrax: ["Ketorolaco"],
  voltaren: ["Diclofenaco sódico"],
  ketorolaco: ["Ketorolaco trometamina"],
  pentrexyl: ["Ampicilina"],
  amoxi: ["Amoxicilina", "Ácido clavulánico"],
  paracetamol: ["Paracetamol"],
  sinficha: [],
};
const de = (id: string) => CATALOGO[id] ?? [];
const L = (producto: string | null, nombre = producto ?? "") => ({ producto, nombre });
const estados = (alergias: string, lineas: ReturnType<typeof L>[]) => revisarAlergias(alergias, lineas, de).map((c) => c.estado);

describe("alergias por sustancia", () => {
  it("sulfas → Bactrim; AINEs → Febrax, Voltaren, ketorolaco; penicilina → amoxicilina, Pentrexyl", () => {
    expect(estados("Sulfas", [L("bactrim", "Bactrim F")])).toEqual(["conflicto"]);
    expect(estados("AINEs", [L("febrax", "Febrax"), L("voltaren", "Voltaren"), L("ketorolaco", "Ketorolaco 10 mg"), L("paracetamol")])).toEqual(["conflicto", "conflicto", "conflicto", "ok"]);
    expect(estados("penicilina", [L("amoxi", "Augmentin"), L("pentrexyl", "Pentrexyl")])).toEqual(["conflicto", "conflicto"]);
  });
  it("combinados: revisa todos los componentes y dice cuál", () => {
    const [c] = revisarAlergias("alérgico a sulfas", [L("bactrim", "Bactrim")], de);
    expect(c.motivo).toMatch(/sulfametoxazol/);
  });
  it("sin sustancia capturada o escrito a mano: «No pude comprobarlo»; escrito a mano reconocible sí choca", () => {
    expect(estados("penicilina", [L("sinficha", "Jarabe X"), L(null, "Remedio casero")])).toEqual(["no_pude", "no_pude"]);
    expect(estados("penicilina", [L(null, "Amoxicilina 500 mg")])).toEqual(["conflicto"]);
    expect(estados("", [L("sinficha", "Jarabe X")])).toEqual(["ok"]);
    expect(estados("Niega alergias", [L(null, "Amoxicilina")])).toEqual(["ok"]);
  });
  it("«Sin alergias a X, alérgico a Y» no apaga el aviso", () => {
    expect(leerAlergenos("Sin alergias a penicilina, alérgico a sulfas").familias.map((f) => f.clave)).toEqual(["sulfas"]);
    expect(estados("Sin alergias a penicilina, alérgico a sulfas", [L("bactrim", "Bactrim"), L("amoxi", "Amoxil")])).toEqual(["conflicto", "ok"]);
  });
  it("muestra todos los conflictos; el confirmado con motivo deja de bloquear, y si cambian las alergias vuelve", () => {
    const r = revisarAlergias("AINEs, sulfas", [L("bactrim"), L("voltaren"), L("febrax")], de);
    expect(sinConfirmar(r)).toHaveLength(3);
    const huella = r[1].huella!;
    const con = revisarAlergias("AINEs, sulfas", [L("bactrim"), { ...L("voltaren"), alergia: { motivo: "Ya lo toleró en 2025", huella } }, L("febrax")], de);
    expect(sinConfirmar(con).map((c) => c.nombre)).toEqual(["bactrim", "febrax"]);
    const cambio = revisarAlergias("AINEs, sulfas, látex", [{ ...L("voltaren"), alergia: { motivo: "x", huella } }], de);
    expect(sinConfirmar(cambio)).toHaveLength(1);
  });
  it("alergia a una marca: se traduce con las sustancias del catálogo", () => {
    const r = revisarAlergias("Voltaren", [L("ketorolaco"), L("paracetamol"), { producto: "otro", nombre: "Artrene" }], (id) => (id === "otro" ? ["Diclofenaco"] : de(id)), { voltaren: ["Diclofenaco sódico"] });
    expect(r.map((c) => c.estado)).toEqual(["ok", "ok", "conflicto"]);
  });
});
