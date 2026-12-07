/**
 * Administración del grupo "Lymbika Equipo" (Groups API de WhatsApp Cloud API).
 * Se corre a mano, una vez, cuando ya hay número del negocio:
 *
 *   npx tsx scripts/grupo-whatsapp.ts crear            → crea el grupo e imprime su id (→ WHATSAPP_GRUPO_ID)
 *   npx tsx scripts/grupo-whatsapp.ts estado           → asunto y participantes del grupo
 *   npx tsx scripts/grupo-whatsapp.ts invitar          → lista a quién invitaría (no envía nada)
 *   npx tsx scripts/grupo-whatsapp.ts invitar --enviar → manda la plantilla de invitación a cada quien
 *
 * Variables: las del grupo (src/grupo/config.ts) y STRAPI_URL.
 *
 * Límite real de la Groups API: 8 participantes por grupo (error 131204).
 * No se puede agregar a nadie directamente: solo por enlace, que se manda con
 * la plantilla de utilidad "group invite link" (aprobación de Meta hasta 24 h).
 * Si el equipo pasa del cupo, el script avisa y no invita de más.
 */

import { leerConfigGrupo } from "../src/grupo/config.ts";
import { ClienteGraph } from "../src/grupo/graph.ts";
import { StrapiGrupo } from "../src/grupo/strapi-grupo.ts";

const MAX_PARTICIPANTES = 8;

async function main() {
  const [orden, bandera] = process.argv.slice(2);
  const c = leerConfigGrupo();
  if (!c) throw new Error("Faltan variables del grupo: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, GRUPO_WHATSAPP_CLAVE.");
  const graph = new ClienteGraph(c);

  if (orden === "crear") {
    if (c.grupoId) throw new Error(`Ya hay WHATSAPP_GRUPO_ID (${c.grupoId}). No se crea otro.`);
    const r = await graph.crearGrupo(c.asunto, "Grupo de trabajo del equipo Lymbika. El asistente publica el resumen de la mañana y propone registros que se guardan solo con «confirmo N».");
    console.log(`Grupo creado. Pon en el servicio: WHATSAPP_GRUPO_ID=${r.id}`);
    console.log("El enlace de invitación llega por el webhook (group_lifecycle_update); después usa `invitar`.");
    return;
  }

  if (!c.grupoId) throw new Error("Falta WHATSAPP_GRUPO_ID (corre primero `crear`).");

  if (orden === "estado") {
    const info = await graph.infoGrupo(c.grupoId);
    console.log(`Asunto: ${info?.subject ?? "?"} · participantes: ${info?.total_participant_count ?? "?"} de ${MAX_PARTICIPANTES}`);
    return;
  }

  if (orden === "invitar") {
    const strapiUrl = process.env.STRAPI_URL?.trim().replace(/\/$/, "");
    if (!strapiUrl) throw new Error("Falta STRAPI_URL.");
    const { miembros, sinWhatsapp } = await new StrapiGrupo(strapiUrl, c.claveStrapi).equipo();
    const info = await graph.infoGrupo(c.grupoId).catch(() => null);
    const dentro = Number(info?.total_participant_count ?? 0);
    // El número del negocio cuenta como participante (es el admin); si Meta no dice cuántos hay, se asume solo él.
    const cupo = Math.max(0, MAX_PARTICIPANTES - Math.max(dentro, 1));
    console.log(`Equipo con WhatsApp: ${miembros.length}. En el grupo: ${dentro || "?"}. Cupo: ${cupo}.`);
    if (sinWhatsapp.length) console.log(`Sin WhatsApp en su perfil (no se pueden invitar): ${sinWhatsapp.join(", ")}`);
    if (miembros.length > cupo) console.log(`AVISO: el equipo no cabe (máximo ${MAX_PARTICIPANTES} participantes por grupo). Se invita solo a los primeros ${cupo}; decide quién queda fuera.`);
    const invitar = miembros.slice(0, cupo);
    for (const m of invitar) console.log(`- ${m.nombre} (…${m.whatsapp.slice(-4)})`);
    if (bandera !== "--enviar") return console.log("Nada enviado. Agrega --enviar para mandar las invitaciones.");
    if (!c.plantilla) throw new Error("Falta WHATSAPP_PLANTILLA_INVITACION (plantilla 'group invite link' aprobada).");
    for (const m of invitar) {
      try {
        await graph.enviarInvitacion(`52${m.whatsapp}`, c.plantilla, c.idiomaPlantilla, c.grupoId);
        console.log(`Invitación enviada a ${m.nombre}.`);
      } catch (e) {
        console.log(`No se pudo invitar a ${m.nombre}: ${e instanceof Error ? e.message : e}`);
      }
    }
    return;
  }

  console.log("Uso: grupo-whatsapp.ts crear | estado | invitar [--enviar]");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
