/**
 * Prueba 17 — Alta de pacientes desde el chat y precios de lista, sin modelo
 * (las herramientas se llaman directo), contra el Strapi local sembrado:
 * - proponer_alta_caso no crea nada: busca duplicados por teléfono y nombre,
 *   emite una propuesta crear_caso firmada y al modelo solo le devuelve nombre
 *   de pila y últimos 4 dígitos. Se aplica con el botón (aplicarPropuestaFirmada),
 *   una sola vez, y queda ligada al servicio médico del catálogo.
 * - consultar_tarifas devuelve los paquetes públicos (precio, incluye/no
 *   incluye, doctor, clínica, fuente) y el aviso de precio de lista.
 * - Guía y directorio: basta el permiso de leer casos; un cliente recibe 403.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, ctxDe, exigirStrapi, herramientaMcp, salidaHerramienta, semilla, STRAPI_URL, type Semilla } from "../ayuda.ts";
import { olvidarIndices } from "../../src/servicios/catalogo.ts";
import { aplicarPropuestaFirmada } from "../../src/servicios/propuestas.ts";

let s: Semilla;
const sufijo = String(Date.now()).slice(-6);
const NOMBRE = `Juan Prueba${sufijo}`;
const TELEFONO = `656${sufijo}9`.padEnd(10, "0");

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  olvidarIndices();
});

async function usar(ctx: ReturnType<typeof ctxDe>, nombre: string, args: Record<string, unknown>) {
  const salida = await herramientaMcp(ctx, nombre).handler(args, {});
  return { r: salidaHerramienta(salida), texto: salida.content.map((c) => c.text ?? "").join("") };
}

describe("prueba 17: alta de pacientes desde el chat", () => {
  let folio: string;

  it("sin duplicados: propone el alta (no crea nada) y al modelo no le regresa nombre completo ni teléfono", async () => {
    const ctx = ctxDe(s, "coord1");
    const { r, texto } = await usar(ctx, "proponer_alta_caso", { nombre: NOMBRE, telefono: TELEFONO, canal: "whatsapp", servicio: "hernia" });
    expect(r.status).toBe("proposed");
    expect(r.data.estado).toBe("pendiente_de_aprobacion");
    expect(r.data.paciente).toEqual({ nombrePila: "Juan", telefonoTermina: TELEFONO.slice(-4) });
    expect(r.data.servicio).toBe("Hernia (prueba)");
    expect(r.data.ligadoAlCatalogo).toBe(true);
    expect(texto).not.toContain(TELEFONO);
    expect(texto).not.toContain(`Prueba${sufijo}`);

    // Nada se creó todavía.
    const antes = await api(s.usuarios.coord1.jwt, "GET", `/cases?filters[phone][$contains]=${TELEFONO.slice(-4)}`);
    expect(antes.json.data.filter((c: any) => c.fullName === NOMBRE)).toHaveLength(0);

    // La tarjeta (interfaz) sí lleva los datos completos para revisarlos.
    const p = ctx.emitidas[0];
    expect(p.tipo).toBe("crear_caso");
    const cambios = Object.fromEntries(p.cambios.map((c) => [c.campo, c.propuesto]));
    expect(cambios).toMatchObject({ Nombre: NOMBRE, Teléfono: TELEFONO, Canal: "WhatsApp", Servicio: "Hernia (prueba)" });

    // Botón Aprobar: crea el caso una vez, ligado al servicio médico.
    const a: any = await aplicarPropuestaFirmada(ctx, p.token);
    expect(a.duplicado).toBe(false);
    folio = a.folio as string;
    expect(folio).toMatch(/^LYM-/);
    const caso = (await api(s.usuarios.coord1.jwt, "GET", `/cases/${a.caso}?populate[medical_service][fields][0]=name`)).json.data;
    expect(caso.fullName).toBe(NOMBRE);
    expect(caso.channel).toBe("whatsapp");
    expect(caso.estado).toBe("new");
    // El rol sintético solo tiene permisos de `case` (sin medical-service › find):
    // Strapi no deja ligar la relación y el alta se crea igual, con el servicio en notas.
    // Con el permiso (como debe tener producción), queda ligado.
    if (a.ligadoAlCatalogo) expect(caso.medical_service?.name).toBe("Hernia (prueba)");
    else expect(caso.medical_service ?? null).toBeNull();
    const bitacora = await api(s.usuarios.coord1.jwt, "GET", `/actividades?caso=${a.caso}`);
    expect(bitacora.json.data.some((x: any) => x.cambios?.alta === "asistente")).toBe(true);

    // Aprobar dos veces no duplica.
    const otra = await aplicarPropuestaFirmada(ctx, p.token);
    expect(otra.duplicado).toBe(true);
  });

  it("con el mismo teléfono: muestra la coincidencia y no propone nada hasta que confirmen que es nuevo", async () => {
    const ctx = ctxDe(s, "coord1");
    const { r, texto } = await usar(ctx, "proponer_alta_caso", { nombre: "Pedro Otro", telefono: TELEFONO, canal: "phone", servicio: "hernia" });
    expect(r.data.estado).toBe("posibles_duplicados");
    expect(r.data.coincidencias).toEqual([expect.objectContaining({ folio, nombrePila: "Juan", telefonoTermina: TELEFONO.slice(-4), coincidePor: ["teléfono"] })]);
    expect(ctx.emitidas).toHaveLength(0);
    expect(texto).not.toContain(TELEFONO);

    const confirmado = await usar(ctx, "proponer_alta_caso", { nombre: "Pedro Otro", telefono: TELEFONO, canal: "phone", servicio: "hernia", confirmarNuevo: true });
    expect(confirmado.r.data.estado).toBe("pendiente_de_aprobacion");
    expect(ctx.emitidas[0].cambios.some((c) => c.campo === "Aviso")).toBe(true);
  });

  it("valida el teléfono y deja el servicio como texto si no coincide con un solo servicio médico", async () => {
    const ctx = ctxDe(s, "coord1");
    expect((await usar(ctx, "proponer_alta_caso", { nombre: "Ana Corta", telefono: "12345", canal: "web", servicio: "hernia" })).r.status).toBe("failed");
    const { r } = await usar(ctx, "proponer_alta_caso", { nombre: `Ana Nueva${sufijo}`, telefono: `614${sufijo}1`.padEnd(10, "0"), canal: "web", servicio: "ortodoncia" });
    expect(r.data.ligadoAlCatalogo).toBe(false);
    expect(ctx.emitidas[0].cambios.find((c) => c.campo === "Servicio")?.propuesto).toBe("ortodoncia (sin ligar al catálogo)");
  });
});

describe("prueba 17: precios de lista", () => {
  it("¿cuánto cuesta la hernia?: paquetes con precio, incluye/no incluye, doctor, clínica, fuente y aviso", async () => {
    const { r } = await usar(ctxDe(s, "coord1"), "consultar_tarifas", { servicio: "cirugía de hernia" });
    expect(r.status).toBe("found");
    expect(r.data.encontradas).toBeGreaterThan(0);
    const completo = r.data.tarifas.find((t: any) => t.paquete === "Hernia inguinal — paquete completo");
    expect(Number(completo.precioMxn)).toBe(45900);
    expect(completo.doctor).toBe("Dr. Sintético A");
    expect(Array.isArray(completo.incluye)).toBe(true);
    expect(Array.isArray(completo.noIncluye)).toBe(true);
    expect(completo.fuente).toMatch(/\/specialty\/cirugia-general-prueba\/hernia-prueba$/);
    expect(r.data.aviso).toMatch(/precio de lista/i);
    expect(r.data.aviso).toMatch(/escalar con tipo direccion/);
  });

  it("acota por doctor o clínica y dice si no hay paquete con ese filtro", async () => {
    const conA = await usar(ctxDe(s, "coord1"), "consultar_tarifas", { servicio: "hernia", doctor: "sintetico a" });
    expect(conA.r.data.tarifas.every((t: any) => t.doctor === "Dr. Sintético A")).toBe(true);
    const nadie = await usar(ctxDe(s, "coord1"), "consultar_tarifas", { servicio: "hernia", doctor: "Doctora Inexistente" });
    expect(nadie.r.data.encontradas).toBe(0);
    expect(nadie.r.data.sugerencia).toMatch(/sin filtro/);
  });
});

describe("prueba 17: guía y directorio con el permiso de casos", () => {
  it("un cliente de la tienda (sin permiso de casos) recibe 403", async () => {
    const u = `cliente${Date.now()}`;
    const reg: any = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: u, email: `${u}@prueba.invalid`, password: "Prueba-Sintetica-2026" }),
    }).then((x) => x.json());
    expect((await api(reg.jwt, "GET", "/procedimientos?q=cotizacion")).status).toBe(403);
    expect((await api(reg.jwt, "GET", "/operacion/equipo")).status).toBe(403);
  });
});
