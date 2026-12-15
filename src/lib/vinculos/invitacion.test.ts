import { describe, it, expect } from "vitest";
import {
  DIAS_VIGENCIA_INVITACION,
  MENSAJE_INVITACION_INVALIDA,
  cuitValido,
  estadoInvitacion,
  esValida,
  generarTokenInvitacion,
  mismoCuit,
  normalizarCuit,
  venceEn,
} from "./invitacion";

const MS_DIA = 24 * 60 * 60 * 1000;
const AHORA = new Date("2026-12-15T12:00:00.000Z");

describe("generarTokenInvitacion", () => {
  it("devuelve 22 caracteres base64url", () => {
    const token = generarTokenInvitacion();
    expect(token).toHaveLength(22);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("no repite", () => {
    const codigos = new Set(Array.from({ length: 200 }, generarTokenInvitacion));
    expect(codigos.size).toBe(200);
  });
});

describe("venceEn", () => {
  it("suma 30 días", () => {
    expect(DIAS_VIGENCIA_INVITACION).toBe(30);
    expect(venceEn(AHORA).getTime() - AHORA.getTime()).toBe(30 * MS_DIA);
    expect(venceEn(AHORA).toISOString()).toBe("2027-01-14T12:00:00.000Z");
  });

  it("no modifica la fecha recibida", () => {
    const copia = new Date(AHORA);
    venceEn(AHORA);
    expect(AHORA.getTime()).toBe(copia.getTime());
  });
});

describe("estadoInvitacion y esValida", () => {
  const vigente = { UsadaEn: null, Revocada: false, VenceEn: venceEn(AHORA) };

  it("recién creada está vigente", () => {
    expect(estadoInvitacion(vigente, AHORA)).toBe("VIGENTE");
    expect(esValida(vigente, AHORA)).toBe(true);
  });

  it("un milisegundo antes de los 30 días sigue vigente", () => {
    const ahora = new Date(vigente.VenceEn.getTime() - 1);
    expect(estadoInvitacion(vigente, ahora)).toBe("VIGENTE");
    expect(esValida(vigente, ahora)).toBe(true);
  });

  it("justo a los 30 días ya venció", () => {
    expect(estadoInvitacion(vigente, vigente.VenceEn)).toBe("VENCIDA");
    expect(esValida(vigente, vigente.VenceEn)).toBe(false);
  });

  it("pasados los 30 días está vencida", () => {
    const ahora = new Date(AHORA.getTime() + 31 * MS_DIA);
    expect(estadoInvitacion(vigente, ahora)).toBe("VENCIDA");
  });

  it("usada", () => {
    const usada = { ...vigente, UsadaEn: AHORA };
    expect(estadoInvitacion(usada, AHORA)).toBe("USADA");
    expect(esValida(usada, AHORA)).toBe(false);
  });

  it("revocada", () => {
    const revocada = { ...vigente, Revocada: true };
    expect(estadoInvitacion(revocada, AHORA)).toBe("REVOCADA");
    expect(esValida(revocada, AHORA)).toBe(false);
  });

  it("prioridad: usada gana a revocada y a vencida", () => {
    const vencida = new Date(AHORA.getTime() + 60 * MS_DIA);
    expect(
      estadoInvitacion({ UsadaEn: AHORA, Revocada: true, VenceEn: vigente.VenceEn }, vencida),
    ).toBe("USADA");
  });

  it("prioridad: revocada gana a vencida", () => {
    const vencida = new Date(AHORA.getTime() + 60 * MS_DIA);
    expect(
      estadoInvitacion({ UsadaEn: null, Revocada: true, VenceEn: vigente.VenceEn }, vencida),
    ).toBe("REVOCADA");
  });

  it("el mensaje de R5 es el de la spec", () => {
    expect(MENSAJE_INVITACION_INVALIDA).toBe(
      "La invitación venció o ya se usó. Pedile una nueva a tu proveedor",
    );
  });
});

describe("normalizarCuit", () => {
  it("deja solo dígitos", () => {
    expect(normalizarCuit("20-12345678-6")).toBe("20123456786");
    expect(normalizarCuit(" 20 12345678 6 ")).toBe("20123456786");
    expect(normalizarCuit("20.12345678.6")).toBe("20123456786");
  });

  it("tolera null, undefined y vacío", () => {
    expect(normalizarCuit(null)).toBe("");
    expect(normalizarCuit(undefined)).toBe("");
    expect(normalizarCuit("")).toBe("");
  });
});

describe("cuitValido", () => {
  it("acepta CUIT con dígito verificador correcto, con o sin guiones", () => {
    expect(cuitValido("20123456786")).toBe(true);
    expect(cuitValido("20-12345678-6")).toBe(true);
    expect(cuitValido("30-50001091-2")).toBe(true);
  });

  it("rechaza dígito verificador incorrecto", () => {
    expect(cuitValido("20123456787")).toBe(false);
    expect(cuitValido("30-50001091-3")).toBe(false);
  });

  it("rechaza el placeholder de once ceros (D14)", () => {
    expect(cuitValido("00000000000")).toBe(false);
    expect(cuitValido("00-00000000-0")).toBe(false);
  });

  it("rechaza largo distinto de 11 y valores vacíos", () => {
    expect(cuitValido("2012345678")).toBe(false);
    expect(cuitValido("201234567866")).toBe(false);
    expect(cuitValido("12345678")).toBe(false);
    expect(cuitValido("")).toBe(false);
    expect(cuitValido(null)).toBe(false);
    expect(cuitValido(undefined)).toBe(false);
  });
});

describe("mismoCuit", () => {
  it("compara solo los dígitos (R6)", () => {
    expect(mismoCuit("20-12345678-6", "20123456786")).toBe(true);
    expect(mismoCuit("20 12345678 6", "20.12345678.6")).toBe(true);
  });

  it("distintos CUIT válidos no coinciden", () => {
    expect(mismoCuit("20123456786", "30500010912")).toBe(false);
  });

  it("es falso si alguno es inválido, aunque sean iguales", () => {
    expect(mismoCuit("20123456787", "20123456787")).toBe(false);
    expect(mismoCuit("20123456786", "20123456787")).toBe(false);
    expect(mismoCuit("00000000000", "00000000000")).toBe(false);
    expect(mismoCuit("", "")).toBe(false);
    expect(mismoCuit(null, "20123456786")).toBe(false);
    expect(mismoCuit("20123456786", undefined)).toBe(false);
  });
});
