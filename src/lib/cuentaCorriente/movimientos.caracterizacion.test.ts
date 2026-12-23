/**
 * Caracterización (SPEC-CTA-001, R1 y T03): con los mismos datos, el saldo del cálculo único
 * (`leerMovimientosCtaCte` + `estadoCuentaCorriente`) es el que calcula hoy la pantalla de
 * cuentas corrientes (`GET /api/CtaCteCliente`).
 *
 * Dos referencias: (1) el handler real del GET sobre el mismo Prisma simulado y (2) una copia
 * congelada de su regla de 1.1.0, que sigue valiendo cuando la ruta pase a usar el cálculo único.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { GET } from "@/app/api/CtaCteCliente/route";
import { estadoCuentaCorriente } from "./estado";
import { leerMovimientosCtaCte, type DbCtaCte } from "./movimientos";
import { crearComprobanteSimulado, type ComprobanteSim } from "./dbSimulada.testutil";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { comprobante: { findMany: vi.fn() } } }));
vi.mock("@/lib/services/comprobantes", () => ({
  registrarPagoCuentaCorriente: vi.fn(),
  formaPagoSchema: {},
}));
vi.mock("@/lib/supabase/serverClient", () => ({ getSupabaseServerClient: vi.fn() }));

const T = TIPO_COMPROBANTE_VENTA;
const TENANT = 1n;
const CLIENTE = 10n;
const f = (dia: string) => new Date(`${dia}T15:00:00Z`);
const dia = (d: string) => new Date(`${d}T00:00:00.000Z`);
const cc = (monto: number, clienteId = CLIENTE) => ({
  TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
  Monto: monto,
  ClienteId: clienteId,
});

/** Datos del cliente 10 con todos los tipos, más ruido de otro cliente, otro comercio y eliminados. */
const DATOS: ComprobanteSim[] = [
  { Id: 1n, TenantId: TENANT, TipoComprobante: T.FACTURA_A, Fecha: f("2026-10-01"), FormaPago: [cc(50000)], FechaVencimientoPago: dia("2026-10-16") },
  { Id: 2n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-11-01"), FormaPago: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 20000 }, cc(30000)] },
  { Id: 3n, TenantId: TENANT, TipoComprobante: T.FACTURA_C, Fecha: f("2026-11-05"), FormaPago: [cc(1000.5), cc(2000.25)] },
  { Id: 4n, TenantId: TENANT, TipoComprobante: T.PRESUPUESTO, Fecha: f("2026-11-10"), FormaPago: [cc(7000)] },
  { Id: 5n, TenantId: TENANT, TipoComprobante: T.REMITO, Fecha: f("2026-11-12"), FormaPago: [cc(3000)] },
  { Id: 6n, TenantId: TENANT, TipoComprobante: T.NOTA_DEBITO, Fecha: f("2026-11-15"), FormaPago: [cc(500)] },
  { Id: 7n, TenantId: TENANT, TipoComprobante: T.NOTA_CREDITO, Fecha: f("2026-11-20"), FormaPago: [cc(15000)], origenId: 2n },
  { Id: 8n, TenantId: TENANT, TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, Fecha: f("2026-11-25"), Total: 40000, cobro: { ClienteId: CLIENTE } },
  { Id: 9n, TenantId: TENANT, TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, Fecha: f("2026-12-02"), Total: 1234.56, cobro: { ClienteId: CLIENTE, FacturaImputadaId: 3n } },
  // Ruido que no debe contar
  { Id: 20n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-11-01"), FormaPago: [cc(99999, 11n)] },
  { Id: 21n, TenantId: 2n, TipoComprobante: T.FACTURA_B, Fecha: f("2026-11-01"), FormaPago: [cc(88888)] },
  { Id: 22n, TenantId: TENANT, EstaEliminado: true, TipoComprobante: T.FACTURA_B, Fecha: f("2026-11-01"), FormaPago: [cc(77777)] },
  { Id: 23n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-11-01"), FormaPago: [{ TipoPago: TIPO_PAGO.TARJETA, Monto: 66666 }] },
  { Id: 24n, TenantId: 2n, TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, Fecha: f("2026-11-25"), Total: 55555, cobro: { ClienteId: CLIENTE } },
];

/** Copia congelada de la regla de `GET /api/CtaCteCliente` en 1.1.0 (debe, haber y saldo acumulado). */
async function saldoLegacy(db: DbCtaCte, tenantId: bigint, clienteId: bigint): Promise<number> {
  const facturas: any[] = await (db.comprobante.findMany as any)({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      FormaPago: {
        some: { TipoPago: TIPO_PAGO.CUENTA_CORRIENTE, FormaPago_CtaCte: { ClienteId: clienteId } },
      },
    },
    include: { FormaPago: { where: { TipoPago: TIPO_PAGO.CUENTA_CORRIENTE } }, Movimiento: true },
  });
  const pagos: any[] = await (db.comprobante.findMany as any)({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE,
      Comprobante_CuentaCorriente: { ClienteId: clienteId },
    },
    include: { Movimiento: true },
  });
  let saldo = 0;
  for (const fa of facturas) {
    const monto = fa.FormaPago.reduce((s: number, fp: any) => s + Number(fp.Monto), 0);
    saldo += fa.TipoComprobante === T.NOTA_CREDITO ? -monto : monto;
  }
  for (const p of pagos) saldo -= Number(p.Total);
  return Math.round(saldo * 100) / 100;
}

describe("caracterización: el saldo único coincide con el de la pantalla de cuentas corrientes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const sim = crearComprobanteSimulado(DATOS);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    } as any);
  });

  it("el saldo de estadoCuentaCorriente es el del GET de CtaCteCliente", async () => {
    const db = prisma as unknown as DbCtaCte;
    const movimientos = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    const { saldo } = estadoCuentaCorriente(movimientos, "2026-12-14");

    const res = await GET(new NextRequest("http://localhost:3000/api/CtaCteCliente?clienteId=10"));
    const cuerpo = await res.json();
    expect(res.status).toBe(200);

    // 50000 + 30000 + 3000.75 + 7000 + 3000 + 500 - 15000 - 40000 - 1234.56
    expect(saldo).toBe(37266.19);
    expect(Number(cuerpo.saldoTotal)).toBeCloseTo(saldo, 2);
  });

  it("coincide con la copia congelada de la regla de 1.1.0", async () => {
    const db = prisma as unknown as DbCtaCte;
    const movimientos = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(estadoCuentaCorriente(movimientos, "2026-12-14").saldo).toBe(await saldoLegacy(db, TENANT, CLIENTE));
  });

  it("el cobro aplicado a una factura no cambia el saldo (R10)", async () => {
    const db = prisma as unknown as DbCtaCte;
    const movimientos = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    const sinFactura = movimientos.map((m) => ({ ...m, facturaImputadaId: null }));
    expect(estadoCuentaCorriente(movimientos, "2026-12-14").saldo).toBe(
      estadoCuentaCorriente(sinFactura, "2026-12-14").saldo,
    );
  });
});
