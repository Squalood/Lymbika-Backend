/**
 * Prueba 56 — alergias contra la receta por sustancia (28-dic-2026, Dr. Parra): marcas, combinados,
 * «No pude comprobarlo», todos los conflictos y que nada sale al POS sin confirmar con motivo.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: ReturnType<typeof semilla>;
let p: Record<string, string>;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  p = (s as any).fase2.catalogo.productosAlergia;
});

describe("prueba 56: alergias por sustancia en la receta", () => {
  it("Bactrim choca con sulfas (sal) y Voltaren con AINEs (composición); sin ficha o a mano: no pude", async () => {
    const lineas = [
      { producto: p.bactrim, nombre: "Bactrim Sintético F" },
      { producto: p.voltaren, nombre: "Voltaren Sintético 50 mg" },
      { producto: p.sinFicha, nombre: "Jarabe Sintético Sin Ficha" },
      { producto: null, nombre: "Remedio escrito a mano" },
    ];
    const r = await api(s.usuarios.esp1.jwt, "POST", "/consultas/doctor/alergias", { data: { alergias: "Sin alergias a penicilina, alérgico a sulfas y AINEs", lineas } });
    expect(r.status).toBe(200);
    expect(r.json.data.map((c: any) => c.estado)).toEqual(["conflicto", "conflicto", "no_pude", "no_pude"]);
    expect(r.json.data[0].motivo).toMatch(/sulfametoxazol/);
    expect(r.json.data[1].motivo).toMatch(/diclofenaco/);
    // Alergia a la marca: el catálogo la traduce a su sustancia.
    const marca = await api(s.usuarios.esp1.jwt, "POST", "/consultas/doctor/alergias", { data: { alergias: "Voltaren", lineas: [{ producto: null, nombre: "Diclofenaco 100 mg" }] } });
    expect(marca.json.data[0].estado).toBe("conflicto");
    expect((await api(s.usuarios.coord1.jwt, "POST", "/consultas/doctor/alergias", { data: { alergias: "sulfas", lineas } })).status).toBe(403);
  });

  it("no sale al POS con conflictos; cada uno se deja con motivo y entonces sí", async () => {
    const c = await api(s.usuarios.esp1.jwt, "POST", "/consultas", { data: { pacienteNombre: "Paciente Sintético Alergias", motivo: "Infección" } });
    const id = c.json.data.documentId;
    const receta = [
      { producto: p.bactrim, nombre: "Bactrim Sintético F", cantidad: 1 },
      { producto: p.voltaren, nombre: "Voltaren Sintético 50 mg", cantidad: 1 },
    ];
    await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { alergias: "Sulfas, AINEs", receta } });
    const farmacia = (await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/membrete")).json.data.farmacias?.[0]?.documentId;
    const no = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } });
    expect(no.status).toBe(409);
    expect(no.json.conflictos).toHaveLength(2);
    // Deja solo uno: sigue bloqueado por el otro.
    const [b] = no.json.conflictos;
    await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { receta: [{ ...receta[0], alergia: { motivo: "Lo ha tomado sin reacción", huella: b.huella } }, receta[1]] } });
    const uno = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } });
    expect(uno.status).toBe(409);
    expect(uno.json.conflictos.map((x: any) => x.nombre)).toEqual(["Voltaren Sintético 50 mg"]);
    const v = uno.json.conflictos[0];
    // Motivo vacío no cuenta.
    await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { receta: [{ ...receta[0], alergia: { motivo: "Lo ha tomado sin reacción", huella: b.huella } }, { ...receta[1], alergia: { motivo: "  ", huella: v.huella } }] } });
    expect((await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } })).status).toBe(409);
    await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { receta: [{ ...receta[0], alergia: { motivo: "Lo ha tomado sin reacción", huella: b.huella } }, { ...receta[1], alergia: { motivo: "Indicación del reumatólogo", huella: v.huella } }] } });
    const ok = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } });
    expect(ok.status).toBe(200);
    expect(ok.json.data.pedidoEstado).toBe("pendiente");
    // Con el pedido en la farmacia, cambian las alergias: lo confirmado ya no vale, se retira del POS y se avisa.
    const cambio = await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { alergias: "Sulfas, AINEs, látex" } });
    expect(cambio.status).toBe(200);
    expect(cambio.json.data.pedidoEstado).toBe("cancelado");
    expect(cambio.json.aviso).toMatch(/Retiré la receta de la farmacia/);
    const tareas = await api(s.usuarios.coord1.jwt, "GET", "/tareas?pageSize=100");
    expect(JSON.stringify(tareas.json)).toMatch(/retirada de la farmacia por alergia/);
    expect((await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } })).status).toBe(409);
  });

  it("un cambio sin conflicto no retira el pedido", async () => {
    const c = await api(s.usuarios.esp1.jwt, "POST", "/consultas", { data: { pacienteNombre: "Paciente Sintético Sin Choque", motivo: "Dolor" } });
    const id = c.json.data.documentId;
    await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { alergias: "Penicilina", receta: [{ producto: p.voltaren, nombre: "Voltaren Sintético 50 mg", cantidad: 1 }] } });
    const farmacia = (await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/membrete")).json.data.farmacias?.[0]?.documentId;
    expect((await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } })).status).toBe(200);
    const u = await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { receta: [{ producto: p.voltaren, nombre: "Voltaren Sintético 50 mg", cantidad: 2 }] } });
    expect(u.json.data.pedidoEstado).toBe("pendiente");
    expect(u.json.aviso).toBeUndefined();
    // «No dar sulfas» conserva la alergia: agregar Bactrim lo retira.
    const b = await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { alergias: "Penicilina. No dar sulfas", receta: [{ producto: p.bactrim, nombre: "Bactrim Sintético F", cantidad: 1 }] } });
    expect(b.json.data.pedidoEstado).toBe("cancelado");
  });
});
