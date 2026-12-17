/**
 * Prueba 32 — archivar tareas viejas (Configuración, solo dirección) contra
 * Strapi local. Con corte en el pasado para no tocar tareas que usan otras
 * pruebas: vista previa, permiso, validaciones y deshacer.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 32: archivar tareas viejas", () => {
  it("solo dirección", async () => {
    const r = await api(f.equipo.seguimiento.jwt, "POST", "/operacion/configuracion/archivar", { data: { antes: "2020-01-01" } });
    expect(r.status).toBe(403);
  });

  it("valida la fecha: formato y no posterior a hoy", async () => {
    expect((await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar", { data: { antes: "ayer" } })).status).toBe(400);
    expect((await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar", { data: { antes: "2099-01-01" } })).status).toBe(400);
  });

  it("sin confirmar solo cuenta; confirmado devuelve el lote; deshacer lo recupera", async () => {
    const previa = await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar", { data: { antes: "2020-01-01" } });
    expect(previa.status).toBe(200);
    expect(previa.json.data).toMatchObject({ antes: "2020-01-01", total: 0, archivadas: 0 });
    expect(previa.json.data.lote).toBeUndefined();

    const hecho = await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar", { data: { antes: "2020-01-01", confirmar: true } });
    expect(hecho.json.data.lote).toMatch(/^arch-\d{8}-\d{4}$/);
    const atras = await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar/deshacer", { data: { lote: hecho.json.data.lote } });
    expect(atras.json.data).toEqual({ lote: hecho.json.data.lote, recuperadas: 0 });
    expect((await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar/deshacer", { data: { lote: "x" } })).status).toBe(400);
  });

  it("deshacer devuelve una tarea archivada a su estado anterior", async () => {
    const marca = `arch-${Date.now().toString(36)}`;
    const alta = await api(f.equipo.agenda.jwt, "POST", "/tareas", {
      data: { titulo: `Revisar inventario de papelería (${marca})`, tipoTrabajo: "administracion_apoyo", responsable: f.equipo.agenda.documentId, opKey: `prueba32:${marca}` },
    });
    const id = alta.json.data.documentId;
    const lote = "arch-20200101-0900";
    const c = await api(f.equipo.agenda.jwt, "PUT", `/tareas/${id}`, { data: { estado: "cancelada", motivo: `Archivada en limpieza (${lote}): creada antes del 2020-01-01. Estado anterior: pendiente.` } });
    expect(c.status).toBe(200);
    const r = await api(f.equipo.direccion.jwt, "POST", "/operacion/configuracion/archivar/deshacer", { data: { lote } });
    expect(r.json.data.recuperadas).toBe(1);
    const t = await api(f.equipo.agenda.jwt, "GET", `/tareas?responsable=${f.equipo.agenda.documentId}&tipo=administracion_apoyo&estado=abiertas&pageSize=100`);
    const fila = (t.json.data as any[]).find((x) => x.documentId === id);
    expect(fila?.estado).toBe("pendiente");
  });
});
