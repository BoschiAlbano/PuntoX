/**
 * R1 de SPEC-CTA-001: una misma base simulada da el mismo saldo en cada pantalla.
 * Cubre las cuatro pantallas de E3: cuentas corrientes (`/api/CtaCteCliente`), el
 * listado de clientes (`/api/clientes`), el POS (`/api/ventas/clientes`) y el resumen diario.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { resumenVentas } from "@/lib/analiticas/ventas";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { estadoCuentaCorriente, type MovimientoCtaCte } from "@/lib/cuentaCorriente";
import {
  crearComprobanteSimulado,
  type ComprobanteSim,
} from "@/lib/cuentaCorriente/dbSimulada.testutil";
import { GET as getClientesPos } from "@/app/api/ventas/clientes/route";
import { GET as getListadoClientes } from "@/app/api/clientes/route";
import { GET as getCtaCte } from "@/app/api/CtaCteCliente/route";
import { calcularDatos } from "./diario";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    persona: { findMany: vi.fn(), count: vi.fn() },
    comprobante: { findMany: vi.fn() },
    formaPago: { findMany: vi.fn() },
    caja: { count: vi.fn(), findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));
vi.mock("@/lib/analiticas/ventas", () => ({ resumenVentas: vi.fn() }));

const TENANT = 1n;
const CLIENTE = 7n;
const HOY = "2026-12-14";

const cc = (monto: number) => ({
  TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
  Monto: monto,
  ClienteId: CLIENTE,
});

// Venta CC de 100.000 (vence el 01/12), NC CC de 10.000 sobre esa venta y un presupuesto CC de 20.000
const COMPROBANTES: ComprobanteSim[] = [
  {
    Id: 100n,
    TenantId: TENANT,
    TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    Fecha: new Date("2026-11-20T15:00:00Z"),
    FechaVencimientoPago: new Date("2026-12-01T00:00:00Z"),
    FormaPago: [cc(100000)],
  },
  {
    Id: 101n,
    TenantId: TENANT,
    TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
    Fecha: new Date("2026-11-25T15:00:00Z"),
    FormaPago: [cc(10000)],
    origenId: 100n,
  },
  {
    Id: 102n,
    TenantId: TENANT,
    TipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
    Fecha: new Date("2026-12-10T15:00:00Z"),
    FormaPago: [cc(20000)],
  },
];

// El mismo cálculo, armado a mano con los movimientos que debería leer la base
const MOVIMIENTOS: MovimientoCtaCte[] = [
  { comprobanteId: 100, fecha: new Date("2026-11-20T15:00:00Z"), tipo: "DEBE", monto: 100000, vencimiento: "2026-12-01" },
  { comprobanteId: 101, fecha: new Date("2026-11-25T15:00:00Z"), tipo: "HABER", monto: 10000, vencimiento: null, origenId: 100 },
  { comprobanteId: 102, fecha: new Date("2026-12-10T15:00:00Z"), tipo: "DEBE", monto: 20000, vencimiento: null },
];

/** Cada lectura devuelve el estado del cliente tal como lo ve esa pantalla. */
const LECTURAS: Record<string, () => Promise<{ saldo: number; vencido: number; diasAtraso: number }>> = {
  "cuentas corrientes (/api/CtaCteCliente)": async () => {
    const res = await getCtaCte(
      new NextRequest(`http://localhost:3000/api/CtaCteCliente?clienteId=${CLIENTE}`),
    );
    const { resumen } = await res.json();
    return { saldo: resumen.saldo, vencido: resumen.vencido, diasAtraso: resumen.diasAtraso };
  },
  "listado de clientes (/api/clientes)": async () => {
    const res = await getListadoClientes(new NextRequest("http://localhost:3000/api/clientes"));
    const { data } = await res.json();
    const [c] = data;
    return { saldo: c.SaldoCtaCte, vencido: c.VencidoCtaCte, diasAtraso: c.DiasAtrasoCtaCte };
  },
  "POS (/api/ventas/clientes)": async () => {
    const res = await getClientesPos(new NextRequest("http://localhost:3000/api/ventas/clientes"));
    const [c] = await res.json();
    return { saldo: c.saldoActual, vencido: c.vencido, diasAtraso: c.diasAtraso };
  },
  "resumen diario": async () => {
    const datos = await calcularDatos(
      TENANT,
      new Date("2026-12-13T03:00:00Z"),
      new Date("2026-12-14T03:00:00Z"),
      HOY,
    );
    const sobreLimite = datos.clientesSobreLimite?.[0];
    const vencido = datos.clientesVencidos?.[0];
    return { saldo: sobreLimite?.saldo ?? NaN, vencido: vencido?.vencido ?? 0, diasAtraso: vencido?.diasAtraso ?? 0 };
  },
};

describe("R1: el mismo saldo en cada pantalla", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T15:00:00Z"));

    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    // Sin la marca de cuenta corriente (R14) y con límite por debajo del saldo, para que el resumen lo liste
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      {
        Id: CLIENTE,
        Nombre: "Juan",
        Apellido: "Pérez",
        Dni: null,
        Mail: null,
        Telefono: null,
        Direccion: null,
        Persona_Cliente: {
          Id: 7,
          ActivarCtaCte: false,
          TieneLimiteCompra: true,
          MontoMaximoCtaCte: 50000,
          ListaPrecioId: null,
          CondicionIvaId: null,
        },
      },
    ] as any);
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(
      crearComprobanteSimulado(COMPROBANTES).findMany as any,
    );
    vi.mocked(resumenVentas).mockResolvedValue({ ingresos: 0, tickets: 0 } as any);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as any);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([] as any);
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("el cálculo de referencia da 90.000 de la venta con la NC más 20.000 del presupuesto", () => {
    const esperado = estadoCuentaCorriente(MOVIMIENTOS, HOY);
    expect(esperado.saldo).toBe(110000);
    expect(esperado.vencido).toBe(90000);
    expect(esperado.diasAtraso).toBe(13);
  });

  for (const [pantalla, leer] of Object.entries(LECTURAS)) {
    it(`${pantalla} coincide con estadoCuentaCorriente`, async () => {
      const esperado = estadoCuentaCorriente(MOVIMIENTOS, HOY);
      const visto = await leer();
      expect(visto).toEqual({
        saldo: esperado.saldo,
        vencido: esperado.vencido,
        diasAtraso: esperado.diasAtraso,
      });
    });
  }

  it("ninguna pantalla suma FormaPago de cuenta corriente por su cuenta", async () => {
    for (const leer of Object.values(LECTURAS)) await leer();
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
  });
});
