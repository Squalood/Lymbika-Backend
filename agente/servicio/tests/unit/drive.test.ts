/**
 * Drive de solo lectura contra un SIMULADOR local de Google (no es Google).
 * Comprueba: firma RS256 de la cuenta de servicio (el simulador la verifica con
 * la llave pública), alcance drive.readonly, búsqueda por palabras, lectura de
 * .xlsx y de hojas de Google (exportadas), filtro de filas y errores claros.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buscarEnDrive, leerHoja } from "../../src/servicios/drive.ts";

const XLSX = fs.readFileSync(path.join(import.meta.dirname, "../fixtures/precios-ficticios.xlsx"));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const ctx = { usuario: { id: 7, documentId: "x", nombre: "prueba" }, ahora: () => new Date() } as any;
const vistos: string[] = [];
let servidor: http.Server;
let base = "";

const ARCHIVOS: Record<string, { name: string; mimeType: string }> = {
  "precios_xlsx_0001": { name: "Lista de precios 2026.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  "precios_hoja_0002": { name: "Precios hospitales", mimeType: "application/vnd.google-apps.spreadsheet" },
  "contrato_pdf_0003": { name: "Contrato.pdf", mimeType: "application/pdf" },
};

beforeAll(async () => {
  servidor = http.createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    let cuerpo = "";
    req.on("data", (c) => (cuerpo += c));
    req.on("end", () => {
      vistos.push(`${req.method} ${url.pathname}`);
      if (url.pathname === "/token") {
        const jwt = new URLSearchParams(cuerpo).get("assertion")!;
        const [h, c, firma] = jwt.split(".");
        const ok = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${c}`), publicKey, Buffer.from(firma, "base64url"));
        const claims = JSON.parse(Buffer.from(c, "base64url").toString());
        if (!ok || claims.scope !== "https://www.googleapis.com/auth/drive.readonly") return res.writeHead(401).end("{}");
        return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ access_token: "tok-simulado", expires_in: 3600 }));
      }
      if (req.headers.authorization !== "Bearer tok-simulado") return res.writeHead(401).end("{}");
      if (url.pathname === "/drive/v3/files") {
        const q = url.searchParams.get("q") ?? "";
        const files = q.includes("'precios'")
          ? Object.entries(ARCHIVOS).filter(([, f]) => f.name.toLowerCase().includes("precios")).map(([id, f]) => ({ id, ...f, modifiedTime: "2026-11-20T10:00:00Z", webViewLink: `https://drive.google.com/file/d/${id}` }))
          : [];
        return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ files }));
      }
      const m = /^\/drive\/v3\/files\/([^/]+)(\/export)?$/.exec(url.pathname);
      const f = m && ARCHIVOS[m[1]];
      if (!f) return res.writeHead(404).end("{}");
      if (m![2] || url.searchParams.get("alt") === "media") return res.writeHead(200).end(XLSX);
      return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ id: m![1], ...f, modifiedTime: "2026-11-20T10:00:00Z", webViewLink: `https://drive.google.com/file/d/${m![1]}` }));
    });
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.GOOGLE_TOKEN_URL = `${base}/token`;
  process.env.GOOGLE_API_URL = base;
  process.env.GOOGLE_CUENTA_SERVICIO_JSON = JSON.stringify({ client_email: "asistente@proyecto.iam.gserviceaccount.com", private_key: pem });
});

afterAll(() => {
  servidor.close();
  delete process.env.GOOGLE_TOKEN_URL;
  delete process.env.GOOGLE_API_URL;
  delete process.env.GOOGLE_CUENTA_SERVICIO_JSON;
});

describe("Drive de solo lectura (simulador)", () => {
  it("busca archivos por palabra y devuelve id, nombre, fecha y enlace", async () => {
    const r = await buscarEnDrive(ctx, { consulta: "precios" });
    expect(r.archivos.map((a: { nombre: string }) => a.nombre)).toEqual(["Lista de precios 2026.xlsx", "Precios hospitales"]);
    expect(r.archivos[0]).toMatchObject({ archivo: "precios_xlsx_0001", esHojaDeCalculo: true, actualizado: "2026-11-20T10:00:00Z" });
    expect(r.archivos[0].enlace).toMatch(/^https:\/\/drive\.google\.com\//);
  });

  it("lee un .xlsx y filtra filas sin acentos: hernia completo → una fila con su precio", async () => {
    const r = await leerHoja(ctx, { archivo: "precios_xlsx_0001", buscar: "HERNIA completo" });
    expect(r.archivo.nombre).toBe("Lista de precios 2026.xlsx");
    const h = r.hojas.find((x) => x.nombre === "Precios 2026")!;
    expect(h.encabezados).toEqual(["Servicio", "Hospital", "Paquete", "Precio MXN", "Vigencia"]);
    expect(h.filas).toEqual([["Hernia inguinal", "Hospital Norte (ficticio)", "Completo", "58900", "2026-12-31"]]);
    expect(h.coincidencias).toBe(1);
    expect(h.totalFilas).toBe(4);
  });

  it("lee una hoja de Google exportándola, y acota por nombre de hoja", async () => {
    const r = await leerHoja(ctx, { archivo: "precios_hoja_0002", hoja: "notas" });
    expect(r.hojas.map((h) => h.nombre)).toEqual(["Notas"]);
    expect(vistos).toContain("GET /drive/v3/files/precios_hoja_0002/export");
  });

  it("errores claros: archivo que no es hoja, archivo no compartido, sin configurar", async () => {
    await expect(leerHoja(ctx, { archivo: "contrato_pdf_0003" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(leerHoja(ctx, { archivo: "no_compartido_99" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const llave = process.env.GOOGLE_CUENTA_SERVICIO_JSON;
    delete process.env.GOOGLE_CUENTA_SERVICIO_JSON;
    await expect(buscarEnDrive(ctx, { consulta: "precios" })).rejects.toMatchObject({ code: "UNAVAILABLE" });
    process.env.GOOGLE_CUENTA_SERVICIO_JSON = llave;
  });
});
