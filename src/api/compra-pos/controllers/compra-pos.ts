/**
 * compra-pos controller
 *
 * `create` es idempotente si el body trae `opKey` (el POS genera uno por captura): repetir la
 * petición devuelve la compra ya guardada en vez de crear otra. Pasa cuando se corta la conexión
 * después de guardar y el usuario vuelve a confirmar. Sin `opKey` se comporta como siempre.
 */

import { factories } from '@strapi/strapi';

const UID = 'api::compra-pos.compra-pos';

const isUniqueViolation = (e: any) => e?.code === '23505' || /unique constraint/i.test(String(e?.message ?? ''));

/** Lo que define la compra, en texto comparable. No entran `fecha` ni el adjunto: cambian en cada intento. */
function huella(compra: any): string {
  const id = (rel: any) => String((typeof rel === 'object' ? rel?.documentId : rel) ?? '');
  const items = (compra.items ?? []).map((i: any) =>
    [
      id(i.product),
      Number(i.quantity ?? 0),
      Number(i.costoUnitario ?? 0).toFixed(2),
      String(i.numeroLote ?? '').trim(),
      String(i.fechaCaducidad ?? '').slice(0, 10),
      i.iva ?? 'exento',
      String(i.motivoBajoPrecio ?? '').trim(),
    ].join('|')
  );
  return JSON.stringify([
    id(compra.proveedor),
    id(compra.destination_pharmacy),
    String(compra.notas ?? '').trim(),
    items.sort(),
  ]);
}

export default factories.createCoreController(UID, ({ strapi }) => ({
  async create(ctx: any) {
    const data = ctx.request.body?.data;
    const opKey = data?.opKey;
    if (opKey === undefined || opKey === null) return super.create(ctx);
    if (typeof opKey !== 'string' || !opKey.trim() || opKey.length > 100) {
      return ctx.badRequest('opKey debe ser un texto de 1 a 100 caracteres');
    }

    /** La compra que ya usó esta llave, como respuesta; `null` si no hay. */
    const yaGuardada = async () => {
      const previa: any = await strapi.documents(UID).findFirst({
        status: 'published',
        filters: { opKey } as any,
        populate: {
          proveedor: { fields: ['documentId'] },
          destination_pharmacy: { fields: ['documentId'] },
          items: { populate: { product: { fields: ['documentId'] } } },
        } as any,
      });
      if (!previa) return null;
      if (huella(previa) !== huella(data)) {
        // Devolver la anterior como si nada perdería en silencio lo que el usuario cambió.
        const folio = String(previa.id).padStart(5, '0');
        ctx.status = 409;
        return {
          data: null,
          error: {
            status: 409,
            name: 'ConflictError',
            message: `Esta compra ya se guardó con el folio #${folio}, con otros datos. No la confirmes otra vez: cierra la ventana y revísala en el historial`,
            details: { code: 'COMPRA_YA_GUARDADA', documentId: previa.documentId },
          },
        };
      }
      const salida = await this.sanitizeOutput(previa, ctx);
      return this.transformResponse(salida, { duplicada: true });
    };

    const previa = await yaGuardada();
    if (previa) return previa;
    try {
      return await super.create(ctx);
    } catch (e) {
      // Dos peticiones a la vez: el índice único deja pasar una y esta responde con la que ganó.
      if (isUniqueViolation(e)) {
        const ganadora = await yaGuardada();
        if (ganadora) return ganadora;
      }
      throw e;
    }
  },
}));
