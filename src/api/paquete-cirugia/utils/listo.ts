/**
 * «Listo para operar» se quita solo cuando cambia un requisito, el paquete, el hospital o la
 * fecha de nacimiento después de marcarlo (26-dic-2026, Dr. Parra). Queda en la bitácora del caso
 * y el médico lo ve como aviso en su caso hasta que lo confirme otra vez. Nunca lanza.
 */
import { paquetesActivos } from "./activo";

export const TEXTO_QUITADO = "Ya no está «Listo para operar»";

export async function quitarListo(strapi: any, caso: { id: number; documentId: string; listoParaOperarEn?: string | null }, motivo: string, autorId: number | null): Promise<boolean> {
  if (!caso?.listoParaOperarEn || !paquetesActivos()) return false;
  try {
    await strapi.db.query("api::case.case").update({ where: { id: caso.id }, data: { listoParaOperarEn: null, listoParaOperarPor: null } });
    caso.listoParaOperarEn = null;
    await strapi.service("api::actividad.actividad").registrar({
      casoDocumentId: caso.documentId,
      autorId,
      tipo: "sistema",
      texto: `${TEXTO_QUITADO}: ${motivo}. El médico debe confirmarlo otra vez.`.slice(0, 2000),
      cambios: { listoQuitado: true, motivo },
      opKey: `listo:quitado:${caso.documentId}:${Date.now()}`.slice(0, 200),
    });
    return true;
  } catch (error: any) {
    strapi.log.error(`[paquete-cirugia] no se pudo quitar «Listo para operar» de ${caso.documentId}: ${error.message}`);
    return false;
  }
}
