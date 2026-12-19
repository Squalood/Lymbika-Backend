/**
 * Conteo de visitas y toques de las páginas de farmacia: validación y resumen, sin Strapi.
 *
 * Se guarda un total por (página, día, evento), nunca una fila por visita: la tabla crece por
 * días, no por visitantes, y no hay nada personal que proteger. Los topes (`MAX_*`) evitan que
 * un script llene la tabla con páginas o eventos inventados.
 */

/**
 * Página o subsitio de una unidad: `rc-farma-delicias` o `rc-farma-delicias/estudios` (hasta tres
 * niveles). Cada unidad tiene su carátula y sus subsitios; el primer segmento es la unidad.
 */
export const PAGINA = /^(?=.{3,80}$)[a-z0-9-]+(\/[a-z0-9-]+){0,3}$/;

/** Unidad de una página: el primer segmento (`rc-farma-delicias/estudios` → `rc-farma-delicias`). */
export const unidadDe = (pagina: string) => pagina.split("/")[0];
export const EVENTO = /^[a-z0-9_-]{2,40}$/;
/** Eventos por llamada (la página junta los toques y los manda en un solo envío). */
export const MAX_POR_ENVIO = 20;
/** Eventos distintos por página y día; pasado el tope, los nuevos no se guardan. */
export const MAX_EVENTOS_DIA = 80;
/** Páginas distintas por día. */
export const MAX_PAGINAS_DIA = 30;
/** Días que abarca un resumen como máximo. */
export const MAX_DIAS_RESUMEN = 120;

export type Envio = { pagina: string; eventos: Map<string, number> };

/** `{ pagina, eventos: ["vista", "agendar", …] }` → totales por evento, o un error. */
export function validarEnvio(cuerpo: unknown): Envio | { error: string } {
  const c = (cuerpo ?? {}) as { pagina?: unknown; eventos?: unknown };
  const pagina = typeof c.pagina === "string" ? c.pagina.trim() : "";
  if (!PAGINA.test(pagina)) return { error: "pagina inválida" };
  if (!Array.isArray(c.eventos) || !c.eventos.length) return { error: "faltan eventos" };
  if (c.eventos.length > MAX_POR_ENVIO) return { error: `máximo ${MAX_POR_ENVIO} eventos por envío` };
  const eventos = new Map<string, number>();
  for (const e of c.eventos) {
    if (typeof e !== "string" || !EVENTO.test(e)) return { error: "evento inválido" };
    eventos.set(e, (eventos.get(e) ?? 0) + 1);
  }
  return { pagina, eventos };
}

export type Fila = { pagina: string; dia: string; evento: string; total: number };

export type ResumenPagina = {
  pagina: string;
  unidad: string;
  vistas: number;
  toques: number;
  /** Toques entre vistas, en %; null sin vistas. */
  tasa: number | null;
  /** Total por evento (sin "vista"), de mayor a menor. */
  eventos: { evento: string; total: number }[];
  /** Un registro por día con datos, del más viejo al más nuevo. */
  porDia: { dia: string; vistas: number; toques: number }[];
};

/** Junta las filas (puede haber duplicadas de un mismo día y evento) por página. */
export function resumir(filas: Fila[]): ResumenPagina[] {
  const porPagina = new Map<string, Fila[]>();
  for (const f of filas) porPagina.set(f.pagina, [...(porPagina.get(f.pagina) ?? []), f]);
  return [...porPagina.entries()]
    .map(([pagina, lista]) => {
      const eventos = new Map<string, number>();
      const dias = new Map<string, { vistas: number; toques: number }>();
      let vistas = 0;
      let toques = 0;
      for (const f of lista) {
        const n = Number(f.total) || 0;
        const d = dias.get(f.dia) ?? { vistas: 0, toques: 0 };
        if (f.evento === "vista") {
          vistas += n;
          d.vistas += n;
        } else {
          toques += n;
          d.toques += n;
          eventos.set(f.evento, (eventos.get(f.evento) ?? 0) + n);
        }
        dias.set(f.dia, d);
      }
      return {
        pagina,
        unidad: unidadDe(pagina),
        vistas,
        toques,
        tasa: vistas ? Math.round((toques / vistas) * 1000) / 10 : null,
        eventos: [...eventos.entries()].map(([evento, total]) => ({ evento, total })).sort((a, b) => b.total - a.total || a.evento.localeCompare(b.evento)),
        porDia: [...dias.entries()].map(([dia, v]) => ({ dia, ...v })).sort((a, b) => a.dia.localeCompare(b.dia)),
      };
    })
    .sort((a, b) => b.vistas - a.vistas || a.pagina.localeCompare(b.pagina));
}
