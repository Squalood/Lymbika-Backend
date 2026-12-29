/** Pruebas HTTP de la venta bajo costo contra Strapi local con la semilla sintética. */
import fs from "node:fs";
const S = JSON.parse(fs.readFileSync(".tmp/bajo-costo-semilla.json", "utf8"));
const URL_ = `http://127.0.0.1:${process.env.PORT}/api`;
let fallas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) fallas++; console.log(`${c ? "ok " : "MAL"} ${m}`); };
async function api(metodo, ruta, cuerpo, jwt = S.usuarios.cajero1.jwt) {
  const r = await fetch(URL_ + ruta, { method: metodo, headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}
const P = S.productos, F = S.farmacia;
const lineas = [
  { productDocumentId: P.bajo, quantity: 2, unitPrice: 80, tax: "iva0" },
  { productDocumentId: P.sinCosto, quantity: 1, unitPrice: 50, tax: "iva0" },
  { productDocumentId: P.dudoso, quantity: 1, unitPrice: 100, tax: "iva0" },
  { productDocumentId: P.normal, quantity: 1, unitPrice: 174, tax: "iva16" },
];

// 1. Revisión previa
let r = await api("POST", "/pos-stock/revisar-costos", { pharmacy: F, lines: lineas });
const est = r.j?.lineas?.map((l) => l.estado);
ok(r.status === 200 && JSON.stringify(est) === JSON.stringify(["bajo-costo", "sin-costo", "costo-dudoso", "ok"]), `revisar-costos: ${JSON.stringify(est)}`);
ok(r.j?.requiereAutorizacion === true && r.j.lineas[0].minimoConIva === 100 && r.j.lineas[0].origenCosto === "lote", "pide autorización, mínimo $100 y costo del lote");
r = await api("POST", "/pos-stock/revisar-costos", { pharmacy: F, lines: lineas }, null);
ok(r.status === 401 || r.status === 403, `sin sesión no revisa (${r.status})`);
r = await api("POST", "/pos-stock/revisar-costos", { pharmacy: F, lines: [{ productDocumentId: P.bajo, quantity: 1, unitPrice: 80, tax: "iva0" }].map((l) => ({ ...l, unitPrice: 120 })) });
ok(r.j?.lineas?.[0]?.estado === "ok", "precio manual arriba del costo: ok");

// 2. Autorización
const pedir = (identifier, password, motivo = "Cliente con precio pactado", jwt) => api("POST", "/pos-stock/autorizar-bajo-costo", { identifier, password, motivo, pharmacy: F, lines: lineas }, jwt);
r = await pedir("encargada", "clave-mala");
ok(r.status === 401 && r.j?.error?.code === "AUTORIZACION_INVALIDA", "clave incorrecta: 401");
r = await pedir("nadie", "x");
ok(r.status === 401 && r.j?.error?.message === "Usuario o clave del encargado incorrectos", "usuario inexistente: mismo mensaje");
r = await pedir("cajero1", S.clave);
ok(r.status === 403 && r.j?.error?.code === "MISMO_USUARIO", "el cajero no se autoriza solo");
r = await pedir("cajero2", S.clave);
ok(r.status === 403 && r.j?.error?.code === "SIN_PERMISO", "otro cajero sin la casilla: no autoriza");
r = await pedir("encargada", S.clave, "ok");
ok(r.status === 400 && r.j?.error?.code === "MOTIVO_REQUERIDO", "sin motivo: 400");
r = await pedir("encargada", S.clave);
const token = r.j?.token;
ok(r.status === 200 && typeof token === "string" && !JSON.stringify(r.j).includes(S.clave), "encargada autoriza; la respuesta no trae la clave");

// 3. Venta con autorización
async function vender(extra = {}, precioBajo = 80, jwt) {
  const v = await api("POST", "/ventas-pos", { data: { fecha: new Date().toISOString(), subtotal: 0, iva: 0, total: 0, metodoPago: "efectivo", estado: "completada", operador: "cajero1", pharmacies: F, ...extra,
    venta: [
      { type: "product", product: P.bajo, productName: "Bajo", quantity: 2, unitPrice: precioBajo, totalLine: precioBajo * 2, tax: "iva0", unitCost: 70 },
      { type: "product", product: P.sinCosto, productName: "Sin", quantity: 1, unitPrice: 50, totalLine: 50, tax: "iva0" },
      { type: "product", product: P.dudoso, productName: "Dudoso", quantity: 1, unitPrice: 100, totalLine: 100, tax: "iva0" },
      { type: "product", product: P.normal, productName: "Normal", quantity: 1, unitPrice: 174, totalLine: 174, tax: "iva16" },
    ] } }, jwt);
  const id = v.j?.data?.documentId;
  const s = await api("POST", "/pos-stock/sale", { ventaDocumentId: id }, jwt);
  const det = await api("GET", `/ventas-pos/${id}?populate=venta`, null, jwt);
  return { v, s, det: det.j?.data, id };
}
let x = await vender({ autorizacionBajoCosto: { token } });
if (x.v.status >= 400) console.log("ERROR venta:", JSON.stringify(x.v.j).slice(0, 600));
const codigos = (x.s.j?.warnings ?? []).map((w) => w.code);
ok(x.v.status === 200 || x.v.status === 201, `venta creada (${x.v.status})`);
ok(x.s.status === 200 && codigos.includes("BELOW_COST_AUTHORIZED") && codigos.includes("NO_COST") && codigos.includes("SUSPECT_COST"), `sale con autorización: ${codigos.join(",")}`);
ok(x.det?.autorizacionBajoCosto?.verificada === true && x.det.autorizacionBajoCosto.autorizoNombre === "encargada" && x.det.autorizacionBajoCosto.motivo === "Cliente con precio pactado" && !!x.det.autorizacionBajoCosto.fecha && !x.det.autorizacionBajoCosto.token, "venta guarda quién, cuándo y por qué (sin el token)");
ok(JSON.stringify(x.det?.venta?.map((l) => l.alertaCosto ?? null)) === JSON.stringify(["bajo-costo-autorizado", "sin-costo", "costo-dudoso", null]), `alertas por línea: ${JSON.stringify(x.det?.venta?.map((l) => l.alertaCosto ?? null))}`);
ok(Number(x.det?.venta?.[0]?.unitCost) === 100, "unitCost real del lote (no el priceMember que mandó el POS)");
// Reintento: no descuenta doble
const s2 = await api("POST", "/pos-stock/sale", { ventaDocumentId: x.id });
ok(s2.status === 200 && s2.j?.duplicate === true, "reintento de sale = duplicate (no cobra ni descuenta doble)");

// 4. POS actual (sin el campo): vende igual y marca
x = await vender();
ok(x.s.status === 200 && (x.s.j?.warnings ?? []).some((w) => w.code === "BELOW_COST_UNAUTHORIZED") && x.det?.autorizacionBajoCosto == null, "POS sin autorización: vende, marca bajo-costo-sin-autorizar");
ok(x.det?.venta?.[0]?.alertaCosto === "bajo-costo-sin-autorizar", "línea marcada sin autorizar");
// 5. Registro falsificado a mano
x = await vender({ autorizacionBajoCosto: { verificada: true, autorizoNombre: "encargada" } });
ok(x.det?.autorizacionBajoCosto?.verificada === false && x.det.autorizacionBajoCosto.motivoRechazo === "firma inválida" && x.det.venta[0].alertaCosto === "bajo-costo-sin-autorizar", "registro escrito a mano: verificada=false");
// 6. Cobrar menos de lo autorizado
x = await vender({ autorizacionBajoCosto: { token } }, 60);
ok(x.det?.venta?.[0]?.alertaCosto === "bajo-costo-sin-autorizar", "precio menor al autorizado: sin autorizar");
// 7. Token de otro cajero
x = await vender({ autorizacionBajoCosto: { token } }, 80, S.usuarios.cajero2.jwt);
ok(x.det?.autorizacionBajoCosto?.motivoRechazo === "la pidió otro usuario", "autorización de otro cajero: rechazada");

// 8. Compra que deja el precio abajo
async function comprar(motivo) {
  const c = await api("POST", "/compras-pos", { data: { fecha: new Date().toISOString(), estado: "registrada", total: 200, destination_pharmacy: F, items: [{ product: P.normal, productName: "Normal", quantity: 1, costoUnitario: 200, totalLine: 232, iva: "iva16", ...(motivo ? { motivoPrecioBajoCosto: motivo } : {}) }] } });
  return api("POST", "/pos-stock/purchase", { compraDocumentId: c.j?.data?.documentId });
}
r = await comprar();
ok(r.status === 200 && (r.j?.warnings ?? []).some((w) => w.code === "PRICE_BELOW_COST"), "compra con costo arriba del precio y sin motivo: aviso");
r = await comprar("Sube el proveedor, ajusto el lunes");
ok(r.status === 200 && !(r.j?.warnings ?? []).some((w) => w.code === "PRICE_BELOW_COST"), "con motivo: sin aviso");

// 9. Freno de intentos (al final: deja bloqueado a cajero1)
for (let i = 0; i < 5; i++) await pedir("encargada", "mala");
r = await pedir("encargada", S.clave);
ok(r.status === 429, "5 fallos seguidos: 429 aunque luego la clave sea buena");

console.log(`\n${n - fallas}/${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
