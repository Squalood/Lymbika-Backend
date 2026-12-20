/** Foto de receta en las páginas de farmacia: validación de la foto, limpieza de lo leído y límite. */
import { describe, expect, it } from "vitest";
import { cabeFoto, fotoDe, limpiarLectura, MAX_BASE64 } from "../../../../src/api/recomendador/utils/receta-foto.ts";

const b64 = (n: number) => "A".repeat(n);

describe("foto de receta", () => {
  it("acepta solo data URL de imagen con tamaño razonable", () => {
    expect(fotoDe({ imagen: `data:image/jpeg;base64,${b64(4000)}` })).toEqual({ tipo: "image/jpeg", datos: b64(4000) });
    expect(fotoDe({ imagen: `data:image/gif;base64,${b64(4000)}` })).toBeNull();
    expect(fotoDe({ imagen: `data:image/png;base64,${b64(10)}` })).toBeNull();
    expect(fotoDe({ imagen: `data:image/png;base64,${b64(MAX_BASE64 + 4)}` })).toBeNull();
    expect(fotoDe({ imagen: "https://ejemplo.com/foto.jpg" })).toBeNull();
    expect(fotoDe({})).toBeNull();
  });

  it("limpia lo que devuelve el modelo: sin repetidos, sin basura, máximo 10", () => {
    const r = limpiarLectura({
      legible: true,
      medicamentos: [
        { nombre: "Losartán 50 mg", presentacion: "30 tabletas" },
        { nombre: "losartán 50 mg", presentacion: "" },
        { nombre: "12345", presentacion: "" },
        { nombre: "<script>Tempra</script>", presentacion: 7 },
        ...Array.from({ length: 20 }, (_, i) => ({ nombre: `Medicamento ${i}`, presentacion: "" })),
      ],
    });
    expect(r.medicamentos[0]).toEqual({ nombre: "Losartán 50 mg", presentacion: "30 tabletas" });
    expect(r.medicamentos[1]).toEqual({ nombre: "script Tempra /script", presentacion: "" });
    expect(r.medicamentos).toHaveLength(10);
    expect(r.legible).toBe(true);
    expect(limpiarLectura({ legible: true, medicamentos: [] }).legible).toBe(false);
    expect(limpiarLectura(null)).toEqual({ legible: false, medicamentos: [] });
  });

  it("limita a 8 fotos por hora por visitante", () => {
    const t = Date.UTC(2026, 11, 20, 18);
    const ip = "203.0.113.9";
    for (let i = 0; i < 8; i++) expect(cabeFoto(ip, t + i)).toBe(true);
    expect(cabeFoto(ip, t + 10)).toBe(false);
    expect(cabeFoto("203.0.113.10", t + 10)).toBe(true);
    expect(cabeFoto(ip, t + 61 * 60_000)).toBe(true);
  });
});
