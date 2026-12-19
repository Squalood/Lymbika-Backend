/** Conteo de las páginas de farmacia: validación del envío y resumen por página. */
import { describe, expect, it } from "vitest";
import { MAX_POR_ENVIO, resumir, validarEnvio } from "../../../../src/api/conteo/utils/conteo.ts";

describe("conteo de páginas", () => {
  it("valida el envío y junta eventos repetidos", () => {
    const ok = validarEnvio({ pagina: "rc-farma-delicias", eventos: ["vista", "agendar", "agendar"] });
    expect("error" in ok).toBe(false);
    if (!("error" in ok)) expect([...ok.eventos]).toEqual([["vista", 1], ["agendar", 2]]);
    expect(validarEnvio(null)).toHaveProperty("error");
    expect(validarEnvio({ pagina: "RC Farma", eventos: ["vista"] })).toHaveProperty("error");
    expect("error" in validarEnvio({ pagina: "rc-farma-delicias/estudios", eventos: ["vista"] })).toBe(false);
    expect(validarEnvio({ pagina: "rc-farma-delicias//x", eventos: ["vista"] })).toHaveProperty("error");
    expect(validarEnvio({ pagina: "../etc", eventos: ["vista"] })).toHaveProperty("error");
    expect(validarEnvio({ pagina: "rc-farma-delicias", eventos: [] })).toHaveProperty("error");
    expect(validarEnvio({ pagina: "rc-farma-delicias", eventos: ["<script>"] })).toHaveProperty("error");
    expect(validarEnvio({ pagina: "rc-farma-delicias", eventos: [42] })).toHaveProperty("error");
    expect(validarEnvio({ pagina: "rc-farma-delicias", eventos: Array(MAX_POR_ENVIO + 1).fill("vista") })).toHaveProperty("error");
  });

  it("resume por página: vistas, toques, tasa, eventos y días", () => {
    const r = resumir([
      { pagina: "rc-farma-delicias", dia: "2026-12-19", evento: "vista", total: 40 },
      { pagina: "rc-farma-delicias", dia: "2026-12-18", evento: "vista", total: 60 },
      { pagina: "rc-farma-delicias", dia: "2026-12-19", evento: "agendar", total: 5 },
      // Fila duplicada (dos altas al mismo tiempo): se suma.
      { pagina: "rc-farma-delicias", dia: "2026-12-19", evento: "agendar", total: 2 },
      { pagina: "rc-farma-delicias", dia: "2026-12-18", evento: "whatsapp", total: 8 },
      { pagina: "farmacia-lymbika-juarez/estudios", dia: "2026-12-19", evento: "llamar", total: 1 },
    ]);
    expect(r.map((p) => p.pagina)).toEqual(["rc-farma-delicias", "farmacia-lymbika-juarez/estudios"]);
    expect(r[1].unidad).toBe("farmacia-lymbika-juarez");
    expect(r[0]).toEqual({
      pagina: "rc-farma-delicias",
      unidad: "rc-farma-delicias",
      vistas: 100,
      toques: 15,
      tasa: 15,
      eventos: [{ evento: "whatsapp", total: 8 }, { evento: "agendar", total: 7 }],
      porDia: [{ dia: "2026-12-18", vistas: 60, toques: 8 }, { dia: "2026-12-19", vistas: 40, toques: 7 }],
    });
    expect(r[1].tasa).toBeNull();
  });
});
