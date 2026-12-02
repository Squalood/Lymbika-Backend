/**
 * "Óxido de zinc" → "oxido-de-zinc". El admin llena los campos `uid` al escribir el nombre,
 * pero lo que se crea por API (import del POS, scripts de pre-llenado) llega sin slug.
 */
export const slugDe = (nombre: string) =>
  nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Slug libre en la colección: si "acido-folico" ya existe en otro registro, prueba
 * "acido-folico-2", "-3"… Strapi solo valida que un `uid` sea único desde el admin.
 */
export async function slugLibre(strapi: any, uid: string, nombre: string, idPropio?: number) {
  const base = slugDe(nombre) || 'sin-nombre';
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const otro = await strapi.db.query(uid).findOne({ where: { slug }, select: ['id'] });
    if (!otro || otro.id === idPropio) return slug;
  }
}

/**
 * Lifecycles que completan el slug al crear o actualizar sin él (catálogos de la ficha
 * clínica). No pisa un slug que ya exista ni uno que venga en los datos.
 */
export function lifecyclesDeSlug(uid: string) {
  return {
    async beforeCreate(event: any) {
      const data = event.params.data;
      if (!data.slug && data.nombre) data.slug = await slugLibre(strapi, uid, data.nombre);
    },
    async beforeUpdate(event: any) {
      const data = event.params.data;
      if (data.slug) return;
      const actual = await strapi.db.query(uid).findOne({ where: event.params.where, select: ['id', 'slug', 'nombre'] });
      if (!actual || actual.slug) return;
      const nombre = data.nombre ?? actual.nombre;
      if (nombre) data.slug = await slugLibre(strapi, uid, nombre, actual.id);
    },
  };
}
