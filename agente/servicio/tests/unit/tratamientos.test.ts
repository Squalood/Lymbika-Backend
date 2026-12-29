/** «Mis tratamientos» (28-dic-2026): guardar, reemplazar por nombre, límites y «sin revisar». */
import { describe, expect, it } from "vitest";
import { MAX_TRATAMIENTOS, guardarTratamiento, leerTratamientos, recetaSinRevisar } from "../../../../src/api/consulta/utils/tratamientos.ts";
import { limpiarReceta } from "../../../../src/api/consulta/utils/consulta.ts";

let n = 0;
const id = () => `tprueba${String(++n).padStart(4, "0")}`;
const ahora = new Date("2026-12-28T18:00:00Z");
const linea = { nombre: "Amoxicilina", presentacion: "500 mg", frecuencia: "cada 8 horas", duracion: "7 días", cantidad: 2 };

describe("Mis tratamientos", () => {
  it("guarda una receta completa y la reemplaza con el mismo nombre (sin acentos ni mayúsculas)", () => {
    const a = guardarTratamiento([], { nombre: "Faringitis adulto", diagnostico: "Faringitis", lineas: [linea, { nombre: "Paracetamol", cantidad: 1 }] }, ahora, id);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.tratamiento).toMatchObject({ nombre: "Faringitis adulto", diagnostico: "Faringitis" });
    expect(a.tratamiento.lineas.map((l) => l.nombre)).toEqual(["Amoxicilina", "Paracetamol"]);
    const b = guardarTratamiento(a.lista, { nombre: "faringitis ADULTO", lineas: [linea] }, ahora, id);
    expect(b.ok && b.lista.length).toBe(1);
    expect(b.ok && b.tratamiento.id).toBe(a.tratamiento.id);
  });
  it("sin nombre o sin líneas no guarda; respeta el máximo", () => {
    expect(guardarTratamiento([], { nombre: "", lineas: [linea] }, ahora, id)).toMatchObject({ ok: false });
    expect(guardarTratamiento([], { nombre: "X", lineas: [] }, ahora, id)).toMatchObject({ ok: false });
    let lista: any[] = [];
    for (let i = 0; i < MAX_TRATAMIENTOS; i++) {
      const r = guardarTratamiento(lista, { nombre: `T${i}`, lineas: [linea] }, ahora, id);
      if (r.ok) lista = r.lista;
    }
    expect(guardarTratamiento(lista, { nombre: "Uno más", lineas: [linea] }, ahora, id)).toMatchObject({ ok: false });
  });
  it("la marca «de un tratamiento» no se guarda dentro del tratamiento", () => {
    const r = guardarTratamiento([], { nombre: "Otra", lineas: [{ ...linea, tratamiento: "tabcdef123" }] }, ahora, id);
    expect(r.ok && "tratamiento" in r.tratamiento.lineas[0]).toBe(false);
    expect(leerTratamientos([{ id: "malo", nombre: "x", lineas: [linea] }, null, { id: "tbuenoo1", nombre: "Bueno", lineas: [linea] }]).map((t) => t.nombre)).toEqual(["Bueno"]);
  });
  it("una receta con líneas cargadas está «sin revisar» hasta que se confirma", () => {
    const cargada = limpiarReceta([{ ...linea, tratamiento: "tabcdef123" }, { nombre: "Escrito a mano" }]);
    expect(cargada[0].tratamiento).toBe("tabcdef123");
    expect(recetaSinRevisar(cargada)).toBe(true);
    expect(recetaSinRevisar(limpiarReceta([linea]))).toBe(false);
    expect(limpiarReceta([{ ...linea, tratamiento: "<script>" }])[0].tratamiento).toBeUndefined();
  });
});
