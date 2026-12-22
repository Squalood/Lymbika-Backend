/**
 * «Tu clínica virtual» (Dr. Parra, 21-dic-2026, entrando como doctor: «me gustaría ver ahí
 * todo tipo dashboard de mi resumen, qué hago, cómo crezco mi práctica, cómo voy»). Cifras
 * del doctor calculadas sin IA a partir de lo que ya está guardado: sus consultas, las citas
 * que le llegaron por la página y sus horas de práctica. Mes y semana en hora de Juárez.
 */

import { diaLocal, lunesDe, sumarDias } from "../../case/utils/fechas";

export type ConsultaLeida = { fecha?: string | null; createdAt?: string | null; pacienteNombre?: string | null; pacienteTelefono?: string | null; pedidoEstado?: string | null; receta?: unknown };
export type CifrasMes = { consultas: number; pacientes: number; nuevos: number; recetas: number; aFarmacia: number; citasPagina: number; horas: number };
export type ResumenPractica = { mes: string; actual: CifrasMes; anterior: CifrasMes; semanas: Array<{ inicio: string; consultas: number }>; total: number };

const clavePaciente = (c: ConsultaLeida) => {
  const tel = String(c.pacienteTelefono ?? "").replace(/\D/g, "").slice(-10);
  if (tel.length === 10) return `t${tel}`;
  const n = String(c.pacienteNombre ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return n ? `n${n}` : null;
};

const mesAnterior = (mes: string) => {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
};

export function resumenPractica(
  consultas: ConsultaLeida[],
  citasPagina: Array<{ createdAt?: string | null }>,
  practicas: Array<{ abiertaEn?: string | null; minutos?: number | null }>,
  ahora: Date,
  semanas = 8,
): ResumenPractica {
  const hoy = diaLocal(ahora);
  const mes = hoy.slice(0, 7);
  const antes = mesAnterior(mes);
  const vacio = (): CifrasMes => ({ consultas: 0, pacientes: 0, nuevos: 0, recetas: 0, aFarmacia: 0, citasPagina: 0, horas: 0 });
  const cifras: Record<string, CifrasMes> = { [mes]: vacio(), [antes]: vacio() };
  const pacientes: Record<string, Set<string>> = { [mes]: new Set(), [antes]: new Set() };
  const primeraVez = new Map<string, string>();

  const conDia = consultas
    .map((c) => ({ c, dia: diaLocal(c.fecha ?? c.createdAt ?? ahora) }))
    .sort((a, b) => a.dia.localeCompare(b.dia));
  for (const { c, dia } of conDia) {
    const k = clavePaciente(c);
    if (k && !primeraVez.has(k)) primeraVez.set(k, dia);
    const m = cifras[dia.slice(0, 7)];
    if (!m) continue;
    m.consultas++;
    if (Array.isArray(c.receta) && c.receta.length) m.recetas++;
    if (c.pedidoEstado && c.pedidoEstado !== "sin_pedido" && c.pedidoEstado !== "cancelado") m.aFarmacia++;
    if (k) pacientes[dia.slice(0, 7)].add(k);
  }
  for (const mm of [mes, antes]) {
    cifras[mm].pacientes = pacientes[mm].size;
    cifras[mm].nuevos = [...pacientes[mm]].filter((k) => primeraVez.get(k)?.slice(0, 7) === mm).length;
  }
  for (const c of citasPagina) {
    const m = c.createdAt ? cifras[diaLocal(c.createdAt).slice(0, 7)] : null;
    if (m) m.citasPagina++;
  }
  const minutos: Record<string, number> = { [mes]: 0, [antes]: 0 };
  for (const p of practicas) {
    const mm = p.abiertaEn ? diaLocal(p.abiertaEn).slice(0, 7) : "";
    if (mm in minutos) minutos[mm] += Math.max(0, p.minutos ?? 0);
  }
  cifras[mes].horas = Math.round((minutos[mes] / 60) * 10) / 10;
  cifras[antes].horas = Math.round((minutos[antes] / 60) * 10) / 10;

  const esta = lunesDe(hoy);
  const lista = Array.from({ length: semanas }, (_, i) => ({ inicio: sumarDias(esta, -7 * (semanas - 1 - i)), consultas: 0 }));
  for (const { dia } of conDia) {
    const s = lista.find((x) => x.inicio === lunesDe(dia));
    if (s) s.consultas++;
  }
  return { mes, actual: cifras[mes], anterior: cifras[antes], semanas: lista, total: consultas.length };
}
