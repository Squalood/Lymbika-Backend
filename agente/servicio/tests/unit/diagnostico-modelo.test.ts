/**
 * Diagnóstico de fallos del modelo y configuración: textos reales de la CLI
 * (@anthropic-ai/claude-agent-sdk 0.3.325) medidos contra una API simulada con
 * las respuestas de error de la API de Anthropic.
 */

import { afterEach, describe, expect, it } from "vitest";
import { entornoDelSubproceso, explicarFallo, limpiarClave } from "../../src/agente.ts";
import { leerConfig } from "../../src/config.ts";
import { describirClave } from "../../src/servidor.ts";

describe("explicarFallo: la razón de la CLI → algo que el equipo entienda", () => {
  it.each([
    ["success", "Invalid API key · Fix external API key", "clave_invalida"],
    ["success", "Credit balance is too low", "sin_saldo"],
    ["success", "There's an issue with the selected model (claude-opus-5-5). It may not exist or you may not have access to it.", "modelo_no_disponible"],
    ["success", "API Error: Request rejected (429) · This request would exceed your organization's rate limit.", "limite_de_uso"],
    ["success", "API Error: 529 Overloaded", "saturado"],
    ["success", "API Error: Connection error.", "sin_conexion"],
    ["success", "Prompt is too long", "conversacion_larga"],
    ["error_max_budget_usd", "", "tope_de_gasto"],
    ["error_max_turns", "", "demasiados_pasos"],
    [undefined, "Claude Code returned an error result: Credit balance is too low", "sin_saldo"],
    ["success", "API Error: 400 messages: something invalid", "otro"],
  ])("%s · %s → %s", (subtype, razon, codigo) => {
    const r = explicarFallo(subtype, razon);
    expect(r.codigo).toBe(codigo);
    expect(r.mensaje).not.toMatch(/success|undefined/);
  });
});

describe("clave de Anthropic", () => {
  const original = process.env.ANTHROPIC_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  });

  it("quita comillas y espacios pegados en el panel de variables", () => {
    expect(limpiarClave(' "sk-ant-api03-abc"\n')).toBe("sk-ant-api03-abc");
    expect(limpiarClave("'sk-ant-api03-abc'")).toBe("sk-ant-api03-abc");
    expect(limpiarClave("  ")).toBeNull();
    expect(limpiarClave(undefined)).toBeNull();
  });

  it("el subproceso recibe la clave limpia, pocos reintentos y nada más del entorno del servicio", () => {
    process.env.ANTHROPIC_API_KEY = '"sk-ant-api03-abc"';
    process.env.AGENTE_SECRETO_PROPUESTAS = "no-debe-pasar-al-subproceso-0123456789";
    const env = entornoDelSubproceso({ base: "/tmp/x", claude: "/tmp/x/claude" });
    expect(env.ANTHROPIC_API_KEY).toBe("sk-ant-api03-abc");
    expect(env.CLAUDE_CODE_MAX_RETRIES).toBe("2");
    expect(Object.keys(env).sort()).toEqual(
      ["ANTHROPIC_API_KEY", "CLAUDE_AGENT_SDK_CLIENT_APP", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "CLAUDE_CODE_MAX_RETRIES", "CLAUDE_CONFIG_DIR", "HOME", "PATH"].sort(),
    );
  });

  it("el log describe la clave sin revelarla", () => {
    const t = describirClave('"sk-ant-api03-SECRETOSECRETO"');
    expect(t).toContain("sk-ant-api03-…");
    expect(t).toContain("se quitaron");
    expect(t).not.toContain("SECRETO");
    expect(describirClave("hola")).toMatch(/formato desconocido/);
    expect(describirClave(undefined)).toMatch(/falta/);
  });
});

describe("configuración con variables vacías (panel de Render)", () => {
  const nombres = ["STRAPI_URL", "AGENTE_SECRETO_PROPUESTAS", "AGENTE_MODELO", "AGENTE_MAX_TURNOS", "AGENTE_MAX_COSTO_USD", "AGENTE_ESFUERZO", "AGENTE_CLAVE_SERVIDOR"];
  const antes = Object.fromEntries(nombres.map((n) => [n, process.env[n]]));
  afterEach(() => {
    for (const [n, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[n];
      else process.env[n] = v;
    }
  });

  it("vacías → valores por defecto (antes daban modelo vacío y 0 turnos)", () => {
    Object.assign(process.env, {
      STRAPI_URL: "http://127.0.0.1:1337",
      AGENTE_SECRETO_PROPUESTAS: "s".repeat(40),
      AGENTE_MODELO: " ",
      AGENTE_MAX_TURNOS: "",
      AGENTE_MAX_COSTO_USD: "",
      AGENTE_ESFUERZO: "",
      AGENTE_CLAVE_SERVIDOR: "",
    });
    const c = leerConfig();
    expect(c.modelo).toBe("claude-opus-5-5");
    expect(c.maxTurnos).toBe(20);
    expect(c.maxCostoUsd).toBe(1);
    expect(c.esfuerzo).toBe("medium");
    expect(c.claveServidor).toBeNull(); // sin clave entre servidores el servicio sigue funcionando (local)
  });

  it("esfuerzo inválido → medium; válido se respeta", () => {
    Object.assign(process.env, { STRAPI_URL: "http://x", AGENTE_SECRETO_PROPUESTAS: "s".repeat(40), AGENTE_ESFUERZO: "maximo" });
    expect(leerConfig().esfuerzo).toBe("medium");
    process.env.AGENTE_ESFUERZO = "max";
    expect(leerConfig().esfuerzo).toBe("max");
  });
});
