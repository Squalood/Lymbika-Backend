/**
 * Gráficas del chat, armadas por el servidor con lo que devolvió cada
 * herramienta (Strapi, sin IA). El modelo nunca escribe los números: solo
 * elige dónde va cada gráfica con un marcador [[grafica:G1]]. Si inventa un
 * id, el marcador se quita; así no hay forma de que una gráfica traiga datos
 * que no salieron de una herramienta.
 *
 * Solo conteos (etapas, canales, hospitales, días, avance): ningún nombre de
 * paciente, teléfono ni texto libre del caso.
 */

export type FilaGrafica = { etiqueta: string; valor: number };

export type Grafica = {
  id: string;
  /** barras: comparar conteos · avance: completadas contra meta. */
  tipo: "barras" | "avance";
  titulo: string;
  filas: FilaGrafica[];
  total: number;
  /** Solo en avance. */
  meta?: number;
  fuente: string;
};

type Borrador = Omit<Grafica, "id">;

export const MAX_GRAFICAS = 6;
const MAX_FILAS = 8;

export const ETAPAS: Record<string, string> = {
  new: "Nuevo",
  in_coordination: "En coordinación",
  in_assessment: "Valoración / estudios",
  in_decision: "Paciente decidiendo",
  scheduled: "Programado",
  in_surgery: "En cirugía",
  in_follow_up: "Seguimiento",
  closed_won: "Cerrado con cirugía",
  closed_lost: "Cerrado sin cirugía",
  sin_etapa: "Sin etapa",
};

const CANALES: Record<string, string> = {
  whatsapp: "WhatsApp",
  web: "Web",
  phone: "Teléfono",
  in_person: "En persona",
  sin_canal: "Sin canal",
};

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

const esNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * { clave: número } → filas ordenadas de mayor a menor. Más de MAX_FILAS se
 * juntan en "Otros" para que la gráfica se lea de un vistazo.
 */
export function filasDeConteo(conteo: unknown, etiquetas: Record<string, string> = {}, ordenFijo?: string[]): FilaGrafica[] {
  if (!conteo || typeof conteo !== "object") return [];
  let filas = Object.entries(conteo as Record<string, unknown>)
    .filter(([, v]) => esNumero(v) && v > 0)
    .map(([k, v]) => ({ etiqueta: etiquetas[k] ?? (k.trim().slice(0, 40) || "Sin dato"), valor: v as number, clave: k }));
  if (ordenFijo) filas.sort((a, b) => ordenIdx(ordenFijo, a.clave) - ordenIdx(ordenFijo, b.clave));
  else filas.sort((a, b) => b.valor - a.valor || a.etiqueta.localeCompare(b.etiqueta));
  if (filas.length > MAX_FILAS) {
    const resto = filas.slice(MAX_FILAS - 1).reduce((s, f) => s + f.valor, 0);
    filas = [...filas.slice(0, MAX_FILAS - 1), { etiqueta: "Otros", valor: resto, clave: "otros" }];
  }
  return filas.map(({ etiqueta, valor }) => ({ etiqueta, valor }));
}

function ordenIdx(orden: string[], clave: string) {
  const i = orden.indexOf(clave);
  return i < 0 ? orden.length : i;
}

function barras(titulo: string, filas: FilaGrafica[], fuente: string): Borrador | null {
  if (!filas.length) return null;
  return { tipo: "barras", titulo, filas, total: filas.reduce((s, f) => s + f.valor, 0), fuente };
}

/** Día de la semana de una fecha YYYY-MM-DD (o ISO), sin depender de la zona del servidor. */
function diaSemana(fecha: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
}

/** Las gráficas que salen del resultado de una herramienta. Desconocida o sin números: ninguna. */
export function graficasDe(herramienta: string, datos: any): Borrador[] {
  if (!datos || typeof datos !== "object") return [];
  const out: Array<Borrador | null> = [];
  switch (herramienta) {
    case "resumen_operacion": {
      const r = datos.resumen;
      const fuente = typeof datos.fuente === "string" ? datos.fuente : "Resumen del dashboard (Strapi)";
      if (!r) break;
      if (r.porEtapa) {
        out.push(barras("Casos abiertos por etapa", filasDeConteo(r.porEtapa, ETAPAS, Object.keys(ETAPAS)), fuente));
      }
      if (r.nuevos?.porCanal) out.push(barras("Casos nuevos por canal", filasDeConteo(r.nuevos.porCanal, CANALES), fuente));
      if (Array.isArray(r.cirugiasSemana?.lista) && r.cirugiasSemana.lista.length) {
        const porDia: Record<string, number> = {};
        for (const c of r.cirugiasSemana.lista) {
          const d = typeof c?.surgeryDate === "string" ? diaSemana(c.surgeryDate) : null;
          if (d !== null) porDia[DIAS[d]] = (porDia[DIAS[d]] ?? 0) + 1;
        }
        const orden = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
        out.push(barras("Cirugías de la semana", filasDeConteo(porDia, {}, orden), fuente));
      }
      break;
    }
    case "contar_cirugias": {
      const fuente = typeof datos.fuente === "string" ? datos.fuente : "Casos con fecha de cirugía (Strapi)";
      const periodo = datos.desde && datos.hasta ? ` (${datos.desde} a ${datos.hasta})` : "";
      out.push(barras(`Cirugías por hospital${periodo}`, filasDeConteo(datos.porHospital), fuente));
      break;
    }
    case "reporte_origen": {
      const periodo = datos.rango?.desde && datos.rango?.hasta ? ` (${datos.rango.desde} a ${datos.rango.hasta})` : "";
      out.push(barras(`Contactos por canal${periodo}`, filasDeConteo(datos.porCanal, CANALES), "Reporte de origen (Strapi)"));
      break;
    }
    case "mis_pendientes": {
      const a = datos.avance;
      if (a && esNumero(a.completadas) && esNumero(a.meta) && a.meta > 0) {
        out.push({
          tipo: "avance",
          titulo: "Avance del día",
          filas: [{ etiqueta: "Completadas", valor: a.completadas }],
          total: a.completadas,
          meta: a.meta,
          fuente: typeof datos.fuente === "string" ? datos.fuente : "Tareas de Operación (Strapi)",
        });
      }
      break;
    }
  }
  return out.filter((g): g is Borrador => g !== null);
}

/**
 * Registra las gráficas de un resultado en la lista de la petición y devuelve
 * lo que el modelo necesita saber de ellas (id y título, sin los números: los
 * números ya los tiene en el resultado de la herramienta).
 */
export function registrarGraficas(lista: Grafica[], herramienta: string, datos: unknown): Array<{ id: string; titulo: string }> {
  const nuevas: Array<{ id: string; titulo: string }> = [];
  for (const g of graficasDe(herramienta, datos)) {
    if (lista.length >= MAX_GRAFICAS) break;
    const id = `G${lista.length + 1}`;
    lista.push({ id, ...g });
    nuevas.push({ id, titulo: g.titulo });
  }
  return nuevas;
}

const MARCADOR = /\[\[\s*grafica\s*:\s*(G\d{1,2})\s*\]\]/gi;

/**
 * Deja en el texto solo los marcadores de gráficas que existen en esta
 * petición (uno por gráfica) y devuelve esas gráficas, en orden de aparición.
 */
export function aplicarGraficas(texto: string, disponibles: Grafica[]): { texto: string; graficas: Grafica[] } {
  const porId = new Map(disponibles.map((g) => [g.id.toUpperCase(), g]));
  const usadas: Grafica[] = [];
  const limpio = texto
    .replace(MARCADOR, (_m, id: string) => {
      const g = porId.get(id.toUpperCase());
      if (!g || usadas.includes(g)) return "";
      usadas.push(g);
      return `[[grafica:${g.id}]]`;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { texto: limpio, graficas: usadas };
}
