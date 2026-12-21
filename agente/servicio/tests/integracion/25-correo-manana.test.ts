/**
 * Prueba 25 (Parte B): correo de las 7:30. Strapi local, datos sintéticos.
 * Se dispara a mano (como el reloj, con opKey por persona y día) y se revisa
 * la entrega: tareas con folio, ayer con el registro de ayer y metas.
 * El brief de quien recibe este correo ya no sale por correo (solo_panel).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";
import { diaHabilAnterior } from "../../../../src/api/operacion/utils/reloj.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;
const doc = (u: string) => f.equipo[u].documentId as string;
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez" }).format(new Date());

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 25: correo de las 7:30", () => {
  it("tareas con folio, cómo le fue ayer y metas; solo de la persona; el brief queda en el panel", async () => {
    const ayer = diaHabilAnterior(hoy());
    const r = await api(jwt("seguimiento"), "POST", "/registros", {
      data: { tipo: "prospecto", fecha: ayer, cantidad: 2, campos: { medico: "Médico sintético", especialidad: "Cirugía general", brochure: "si", siguienteAccion: "Llamar el lunes" } },
    });
    expect(r.status).toBe(200);

    const m = await api(jwt("control"), "POST", "/operacion/rutinas/manana", { destinatario: doc("seguimiento"), repetir: true });
    expect(m.status).toBe(200);
    expect(m.json.data.resultados[0]).toMatchObject({ entregada: true });

    const e = await api(jwt("seguimiento"), "GET", "/entregas?tipo=manana");
    expect(e.status).toBe(200);
    const ultima = e.json.data[0];
    expect(ultima.tipo).toBe("manana");
    const contenido = ultima.contenido;
    expect(contenido.titulo).toMatch(/^Tu día · \d{4}-\d{2}-\d{2}$/);
    expect(contenido.items.length).toBeLessThanOrEqual(5);
    // Cada tarea de un caso va con folio y tipo, no con su título libre.
    for (const i of contenido.items) if (i.folio) expect(i.texto.startsWith(i.folio)).toBe(true);
    expect(contenido.notas.join("\n")).toMatch(/Ayer .*2 prospectos/);
    const metas = contenido.datos.metas as Array<{ metrica: string }>;
    expect(metas.every((x) => ["registros", "seguimientos", "prospectos", "brochures"].includes(x.metrica))).toBe(true);
    expect(JSON.stringify(contenido)).not.toMatch(/cirug[ií]a indicada|indicaci[oó]n quir/i);

    // Otra persona no ve esa entrega.
    const otra = await api(jwt("cotizaciones"), "GET", "/entregas?tipo=manana");
    expect((otra.json.data ?? []).some((x: any) => x.documentId === ultima.documentId)).toBe(false);

    // Su brief ya no sale por correo: un correo en la mañana, no dos.
    const b = await api(jwt("control"), "POST", "/operacion/rutinas/brief", { destinatario: doc("seguimiento"), repetir: true });
    const rb = b.json.data.resultados[0];
    if (rb?.entregada) expect(rb.correo).toBe("solo_panel");
  });

  it("dirección también recibe el correo de las 8:00 (21-dic-2026)", async () => {
    const d = await api(jwt("control"), "POST", "/operacion/rutinas/manana", { destinatario: doc("direccion"), repetir: true });
    expect(d.status).toBe(200);
    expect(d.json.data.resultados).toHaveLength(1);
    expect(d.json.data.resultados[0]).toMatchObject({ rutina: "manana", entregada: true });
  });
});
