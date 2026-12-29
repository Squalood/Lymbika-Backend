/**
 * Semilla SINTÉTICA para probar la venta bajo costo (SQLite bajo .tmp/, nunca Postgres).
 * Crea farmacia, 4 productos con lotes y costos, roles Cajero/Encargado (prueba) y 3 usuarios.
 * Escribe .tmp/bajo-costo-semilla.json con documentIds y JWT.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../..");
const require = createRequire(path.join(RAIZ, "package.json"));
if (process.env.DATABASE_CLIENT !== "sqlite" || !String(process.env.DATABASE_FILENAME).startsWith(".tmp/")) {
  console.error("[bajo-costo] solo con SQLite bajo .tmp/"); process.exit(2);
}
const archivo = path.join(RAIZ, process.env.DATABASE_FILENAME);
for (const s of ["", "-wal", "-shm", "-journal"]) fs.rmSync(archivo + s, { force: true });
process.chdir(RAIZ);
const { createStrapi, compileStrapi } = require("@strapi/strapi");
const strapi = await createStrapi(await compileStrapi()).load();

const CLAVE = "Prueba-Sintetica-2026";
const BASE = [
  ...["sale", "purchase", "revisarCostos", "autorizarBajoCosto"].map((a) => `api::pos-stock.pos-stock.${a}`),
  ...["create", "find", "findOne"].map((a) => `api::venta-pos.venta-pos.${a}`),
  ...["create", "find", "findOne"].map((a) => `api::compra-pos.compra-pos.${a}`),
  "api::pharmacy.pharmacy.find", "api::pharmacy.pharmacy.findOne", "api::product.product.find", "api::product.product.findOne",
];
async function rol(name, extra = []) {
  const r = await strapi.db.query("plugin::users-permissions.role").create({ data: { name, type: name.toLowerCase().replace(/\W+/g, "-"), description: "sintético" } });
  for (const action of [...BASE, ...extra]) await strapi.db.query("plugin::users-permissions.permission").create({ data: { action, role: r.id } });
  return r;
}
async function usuario(username, r) {
  const u = await strapi.plugin("users-permissions").service("user").add({ username, email: `${username}@prueba.invalid`, password: CLAVE, provider: "local", confirmed: true, blocked: false, role: r.id });
  return { id: u.id, username, jwt: strapi.plugin("users-permissions").service("jwt").issue({ id: u.id }) };
}
const cajero = await rol("Cajero (prueba)");
const encargado = await rol("Encargado (prueba)", ["api::pos-admin.pos-admin.autorizarBajoCosto"]);
const usuarios = { cajero1: await usuario("cajero1", cajero), cajero2: await usuario("cajero2", cajero), encargada: await usuario("encargada", encargado) };

const farmacia = await strapi.documents("api::pharmacy.pharmacy").create({ data: { nombre: "Farmacia Sintética", clave: "farmacia-sintetica", estado: "activo" } });
async function producto(nombre, price, priceMember, impuesto, lote, ultimoCosto) {
  const p = await strapi.documents("api::product.product").create({ data: { productName: nombre, slug: nombre.toLowerCase().replace(/\W+/g, "-"), price, priceMember, impuesto, stock_central: 50 }, status: "published" });
  if (ultimoCosto != null) await strapi.db.query("api::product.product").updateMany({ where: { documentId: p.documentId }, data: { ultimoCosto } });
  await strapi.documents("api::pharmacy-stock.pharmacy-stock").create({ data: { product: p.documentId, pharmacy: farmacia.documentId, stock: 20, pairKey: `${p.documentId}__${farmacia.documentId}` } }).catch(() => null);
  if (lote) await strapi.documents("api::inventory-lot.inventory-lot").create({ data: { product: p.documentId, pharmacy: farmacia.documentId, lotNumber: `L-${nombre.slice(0, 4)}`, expirationDate: "2030-01-01", unitCost: lote, initialQuantity: 20, currentAmount: 20, state: "activo" } });
  return p.documentId;
}
const productos = {
  bajo: await producto("Bajo costo sintetico", 80, 70, "iva0", 100, 100),
  sinCosto: await producto("Sin costo sintetico", 50, 45, "iva0", null, null),
  dudoso: await producto("Costo dudoso sintetico", 100, 90, "iva0", 914.19, 914.19),
  normal: await producto("Normal sintetico", 150, 130, "iva16", 100, 100),
};
fs.writeFileSync(path.join(RAIZ, ".tmp/bajo-costo-semilla.json"), JSON.stringify({ usuarios, farmacia: farmacia.documentId, productos, clave: CLAVE }, null, 1));
console.log("[bajo-costo] semilla lista");
await strapi.destroy();
process.exit(0);
