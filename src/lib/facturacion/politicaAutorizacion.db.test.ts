/** Política de autorización contra la base (SPEC-FISC-005 PD4 a PD7). Prisma simulado. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import {
  exigirOportunidad,
  rechazarPostergacion,
  registrarDecision,
  resolverOportunidad,
} from "./politicaAutorizacion.db";

vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    sucursal: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/services/facturacion.service", () => ({ isFacturacionElectronicaHabilitada: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", () => ({ resolverAutorizacionFiscal: vi.fn() }));

const db = prisma as any;
const ctx = { tenantId: 1n, usuarioId: 7n, sucursalId: 5n, operacion: "nota-credito" as const, facturaId: 3n };
const conPermiso = (elegirOportunidad: boolean) =>
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ elegirOportunidad } as never);

beforeEach(() => {
  vi.resetAllMocks();
  db.configuracion.findFirst.mockResolvedValue({ PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: false });
  db.sucursal.findFirst.mockResolvedValue({ PoliticaAutorizacion: null, SolicitarArcaAlConfirmar: null });
  db.comprobante.findFirst.mockResolvedValue({ FacturaElectronica: { Estado: "AUTORIZADO", CAE: "74" } });
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  conPermiso(true);
});

describe("resolverOportunidad", () => {
  it("se ofrece con el valor de la política, y todo se lee del propio comercio", async () => {
    expect(await resolverOportunidad(ctx)).toMatchObject({ ofrecer: true, valorInicial: false });
    for (const m of [db.configuracion, db.sucursal, db.comprobante]) {
      expect(m.findFirst.mock.calls[0][0].where.TenantId).toBe(1n);
    }
    expect(db.sucursal.findFirst.mock.calls[0][0].where.Id).toBe(5n);
    expect(vi.mocked(resolverAutorizacionFiscal).mock.calls[0][1]).toEqual({ tenantId: 1n, usuarioId: 7n, sucursalId: 5n });
  });

  it.each([
    ["factura de otro comercio o inexistente", null],
    ["factura sin registro", { FacturaElectronica: null }],
    ["factura rechazada", { FacturaElectronica: { Estado: "RECHAZADO", CAE: null } }],
  ])("%s: no se ofrece", async (_n, factura) => {
    db.comprobante.findFirst.mockResolvedValue(factura);
    expect(await resolverOportunidad(ctx)).toMatchObject({ ofrecer: false, valorInicial: true });
  });
});

describe("exigirOportunidad", () => {
  it("sin el campo no lee nada: todo sigue como siempre", async () => {
    expect(await exigirOportunidad(ctx, undefined)).toBeNull();
    expect(db.configuracion.findFirst).not.toHaveBeenCalled();
    expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();
  });

  it.each([[true, "SOLICITAR"], [false, "DELEGAR"]])("con permiso, %s es %s", async (valor, decision) => {
    expect(await exigirOportunidad(ctx, valor)).toMatchObject({
      decision, regla: "NOTA_SOBRE_FACTURA_CON_CAE", sucursalId: 5n, politica: { heredada: true },
    });
  });

  it("false sin permiso: 403, aunque además no sea elegible", async () => {
    conPermiso(false);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    await expect(exigirOportunidad(ctx, false)).rejects.toMatchObject({
      statusCode: 403,
      message: "No tenés permiso para elegir la oportunidad de autorización fiscal",
    });
  });

  it("false en una sucursal automática: 400", async () => {
    db.sucursal.findFirst.mockResolvedValue({ PoliticaAutorizacion: "AUTOMATICA", SolicitarArcaAlConfirmar: true });
    await expect(exigirOportunidad(ctx, false)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("true sin haber podido elegir: se autoriza y no queda decisión", async () => {
    conPermiso(false);
    expect(await exigirOportunidad(ctx, true)).toBeNull();
  });
});

it("registrarDecision guarda la fecha en hora Argentina y su plazo", async () => {
  const tx = { decisionAutorizacionFiscal: { create: vi.fn() } };
  const decision = await exigirOportunidad(ctx, false);
  // 01:00 UTC del 25 es el 24 en Argentina
  await registrarDecision(tx as never, decision!, { Id: 9n, Fecha: new Date("2026-12-25T01:00:00Z") });
  expect(tx.decisionAutorizacionFiscal.create.mock.calls[0][0].data).toEqual({
    TenantId: 1n, SucursalId: 5n, ComprobanteId: 9n, UsuarioId: 7n,
    Politica: "DELEGADA_CONTROLADA", PoliticaHeredada: true,
    Regla: "NOTA_SOBRE_FACTURA_CON_CAE", Decision: "DELEGAR",
    FechaComprobante: new Date("2026-12-24T00:00:00Z"),
    PlazoReferencia: new Date("2026-12-29T00:00:00Z"),
  });
});

describe("rechazarPostergacion (venta y cobro)", () => {
  const sesion = { tenantId: 1n, usuarioId: 7n, sucursalId: 5n };
  it.each([[{}], [null], [{ solicitarArca: true }]])("%j pasa sin leer nada", async (body) => {
    await expect(rechazarPostergacion(sesion, body)).resolves.toBeUndefined();
    expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();
  });
  it("false: 403 sin permiso, 400 con permiso", async () => {
    await expect(rechazarPostergacion(sesion, { solicitarArca: false })).rejects.toMatchObject({ statusCode: 400 });
    conPermiso(false);
    await expect(rechazarPostergacion(sesion, { solicitarArca: false })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("un valor que no es booleano: 400", async () => {
    await expect(rechazarPostergacion(sesion, { solicitarArca: "no" })).rejects.toMatchObject({ statusCode: 400 });
  });
});
