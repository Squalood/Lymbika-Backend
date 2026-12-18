/**
 * Siembra una BD SQLite local NUEVA con datos sintéticos para el asistente.
 * Se corre solo vía `scripts/strapi-local.sh sembrar` (que fuerza SQLite).
 *
 * Crea: roles "Coordinación (prueba)" y "Especialista (prueba)" con los
 * permisos find/findOne/create/update de case; usuarios coord1, coord2, esp1
 * (doctor A) y esp2 (doctor B); doctores A y B; los casos de
 * tests/fixtures/casos-sinteticos.mjs (isTest = true) y sus cambios de etapa.
 * Deja en .tmp/agente-semilla.json los documentId y JWT de prueba.
 *
 * Nunca se conecta a Postgres: aborta si DATABASE_CLIENT no es sqlite.
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { casosMutables, casosSinteticos, cambiosDeEtapa, referencia } from "../tests/fixtures/casos-sinteticos.mjs";

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const require = createRequire(path.join(RAIZ, "package.json"));

if (process.env.DATABASE_CLIENT !== "sqlite" || !String(process.env.DATABASE_FILENAME).startsWith(".tmp/")) {
  console.error("[sembrar] solo corre con DATABASE_CLIENT=sqlite y DATABASE_FILENAME bajo .tmp/. Usa scripts/strapi-local.sh sembrar.");
  process.exit(2);
}

const archivoBd = path.join(RAIZ, process.env.DATABASE_FILENAME);
for (const sufijo of ["", "-wal", "-shm", "-journal"]) fs.rmSync(archivoBd + sufijo, { force: true });

process.chdir(RAIZ);
const { createStrapi, compileStrapi } = require("@strapi/strapi");
const app = await createStrapi(await compileStrapi()).load();
const strapi = app;

const CONTRASENA = "Prueba-Sintetica-2026";
// Permisos de case del equipo + `users/me`, con el que el servicio del agente
// resuelve la identidad del JWT (el rol del equipo en producción debe tenerlo).
const PERMISOS_CASE = [
  ...["find", "findOne", "create", "update"].map((a) => `api::case.case.${a}`),
  "plugin::users-permissions.user.me",
];

async function crearRol(name, type) {
  const rol = await strapi.db.query("plugin::users-permissions.role").create({
    data: { name, type, description: "Rol sintético para pruebas del asistente" },
  });
  for (const action of PERMISOS_CASE) {
    await strapi.db.query("plugin::users-permissions.permission").create({ data: { action, role: rol.id } });
  }
  return rol;
}

async function crearUsuario(username, rol, nombre, doctorId = null) {
  const u = await strapi.plugin("users-permissions").service("user").add({
    username,
    email: `${username}@prueba.invalid`,
    password: CONTRASENA,
    provider: "local",
    confirmed: true,
    blocked: false,
    role: rol.id,
    firstName: nombre,
    lastName: "Sintético",
  });
  if (doctorId) await strapi.db.query("plugin::users-permissions.user").update({ where: { id: u.id }, data: { doctor: doctorId } });
  const jwt = strapi.plugin("users-permissions").service("jwt").issue({ id: u.id });
  return { id: u.id, documentId: u.documentId, username, jwt };
}

// Como en producción, el rol Public lee las fichas de doctor (lymbika.com las muestra sin
// sesión); `/practicas/publico` entra con ese permiso (prueba 40).
const rolPublico = await strapi.db.query("plugin::users-permissions.role").findOne({ where: { type: "public" } });
if (rolPublico) await strapi.db.query("plugin::users-permissions.permission").create({ data: { action: "api::doctor.doctor.find", role: rolPublico.id } });

const coordinacion = await crearRol("Coordinación (prueba)", "coordinacion-prueba");
const especialista = await crearRol("Especialista (prueba)", "especialista-prueba");

const doctores = {};
for (const letra of ["A", "B"]) {
  const doc = await strapi.documents("api::doctor.doctor").create({
    data: { doctorName: `Dr. Sintético ${letra}`, slug: `dr-sintetico-${letra.toLowerCase()}` },
    status: "published",
  });
  const fila = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doc.documentId, publishedAt: { $notNull: true } } });
  doctores[letra] = { documentId: doc.documentId, id: fila.id };
}

const usuarios = {
  coord1: await crearUsuario("coord1", coordinacion, "Carla"),
  coord2: await crearUsuario("coord2", coordinacion, "Ciro"),
  esp1: await crearUsuario("esp1", especialista, "Elena", doctores.A.id),
  esp2: await crearUsuario("esp2", especialista, "Esteban", doctores.B.id),
};
const responsables = { c1: usuarios.coord1, c2: usuarios.coord2, e1: usuarios.esp1 };

const R = referencia();
const meta = strapi.db.metadata.get("api::case.case");
const tablaCasos = meta.tableName;
const colCreado = meta.attributes.createdAt.columnName;
const colActualizado = meta.attributes.updatedAt.columnName;

const casos = {};
for (const c of [...casosSinteticos(R), ...casosMutables(R)]) {
  const { folio, doctor, owner, creado, detenido, ...campos } = c;
  const creadoDoc = await strapi.documents("api::case.case").create({
    data: {
      ...campos,
      caseNumber: `LYM-TEST-${folio}`,
      selected_doctor: doctores[doctor].documentId,
      ...(owner ? { nextActionOwner: responsables[owner].id } : {}),
    },
  });
  const ahora = Date.now();
  await strapi.db.connection(tablaCasos).where("document_id", creadoDoc.documentId).update({
    [colCreado]: new Date(creado).getTime(),
    [colActualizado]: detenido ? ahora - 72 * 3600_000 : ahora,
  });
  casos[folio] = creadoDoc.documentId;
}

for (const cambio of cambiosDeEtapa(R)) {
  await strapi.service("api::actividad.actividad").registrar({
    casoDocumentId: casos[cambio.folio],
    autorId: usuarios.coord1.id,
    tipo: "cambio_etapa",
    texto: `Etapa: ${cambio.de} → ${cambio.a}`,
    cambios: { estado: { de: cambio.de, a: cambio.a } },
    opKey: `semilla:etapa:${cambio.folio}`,
    fecha: new Date(cambio.fecha),
  });
}

const salida = path.join(RAIZ, ".tmp", "agente-semilla.json");
fs.writeFileSync(
  salida,
  JSON.stringify({ referencia: R, contrasena: CONTRASENA, usuarios, doctores, casos }, null, 2),
);
console.log(`[sembrar] listo: ${Object.keys(casos).length} casos sintéticos, referencia ${R}. Datos en ${path.relative(RAIZ, salida)}`);
await strapi.destroy();
process.exit(0);
