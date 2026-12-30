/**
 * Tests para la API de CtaCteCliente (GET, POST).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { crearComprobanteSimulado, type ComprobanteSim } from "@/lib/cuentaCorriente/dbSimulada.testutil";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: {
      findMany: vi.fn(),
    },
  },
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((err: unknown) =>
    new Response(JSON.stringify({ error: err instanceof PermisoError ? err.message : "Error interno" }), {
      status: err instanceof PermisoError ? 403 : 500,
    })
  ),
}));
vi.mock("@/lib/services/comprobantes", () => ({
  registrarPagoCuentaCorriente: vi.fn(),
  formaPagoSchema: {},
}));
vi.mock("@/lib/supabase/serverClient", () => ({
  getSupabaseServerClient: vi.fn(),
}));

describe("GET /api/CtaCteCliente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna 403 si no tiene permiso CLIENTES", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/CtaCteCliente?clienteId=1");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 cuando falta clienteId", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    const req = new NextRequest("http://localhost:3000/api/CtaCteCliente");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toContain("Cliente");
  });

  it("retorna 200 con movimientos cuando tiene permiso y clienteId válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    vi.mocked(prisma.comprobante.findMany)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any);
    const req = new NextRequest("http://localhost:3000/api/CtaCteCliente?clienteId=1");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data).toHaveProperty("items");
    expect(data).toHaveProperty("saldoTotal");
    expect(Array.isArray(data.items)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// SPEC-CTA-001 T06: resumen, estados de pago, vencimientos y facturas pendientes.
// Con el cálculo único (src/lib/cuentaCorriente) sobre un Prisma simulado.
// ---------------------------------------------------------------------------
describe("GET /api/CtaCteCliente — resumen y estados (SPEC-CTA-001)", () => {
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

  const octubre: ComprobanteSim = {
    Id: 1n, TenantId: TENANT, TipoComprobante: T.FACTURA_A, Numero: 101, Fecha: f("2026-11-01"),
    FormaPago: [cc(50000)], FechaVencimientoPago: dia("2026-11-16"),
  };
  const noviembre: ComprobanteSim = {
    Id: 2n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Numero: 102, Fecha: f("2026-12-01"),
    FormaPago: [cc(85000)], FechaVencimientoPago: dia("2026-12-16"),
  };
  const cobro = (
    id: bigint,
    fecha: string,
    total: number,
    extra: { FacturaImputadaId?: bigint | null; EsperaFactura?: boolean } = {},
  ): ComprobanteSim => ({
    Id: id, TenantId: TENANT, TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, Numero: Number(id), Fecha: f(fecha),
    Total: total, cobro: { ClienteId: CLIENTE, ...extra },
  });

  async function consultar(datos: ComprobanteSim[]) {
    const sim = crearComprobanteSimulado(datos);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/CtaCteCliente?clienteId=10"));
    expect(res.status).toBe(200);
    return { data: await res.json(), llamadas: sim.llamadas };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    // "Hoy" es el 28/12/2026 en Argentina
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T15:00:00Z"));
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1, usuarioId: 1, user: {} as any, sucursalId: 0, isSuperAdmin: false, permissions: ["clientes"],
    } as any);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("R9: sin factura elegida el cobro va a lo más viejo; saldo, vencido y días de atraso como en 1.1.0", async () => {
    const { data } = await consultar([octubre, noviembre, cobro(3n, "2026-11-20", 50000)]);

    expect(data.resumen).toEqual({ saldo: 85000, vencido: 85000, diasAtraso: 12, enEspera: 0 });
    expect(data.saldoTotal).toBe(85000);
    const porId = Object.fromEntries(data.items.map((i: any) => [i.id, i]));
    expect(porId[1]).toMatchObject({ estadoPago: "PAGADA", pendiente: 0, vencida: false, vencimiento: "2026-11-16" });
    expect(porId[2]).toMatchObject({ estadoPago: "PENDIENTE", pendiente: 85000, vencida: true, vencimiento: "2026-12-16" });
    expect(data.facturasPendientes.map((p: any) => p.id)).toEqual([2]);
  });

  it("cobro aplicado a la factura de noviembre: queda Pagada, octubre Pendiente y vencida (D8)", async () => {
    const { data } = await consultar([octubre, noviembre, cobro(3n, "2026-12-02", 85000, { FacturaImputadaId: 2n })]);

    expect(data.resumen).toEqual({ saldo: 50000, vencido: 50000, diasAtraso: 42, enEspera: 0 });
    const porId = Object.fromEntries(data.items.map((i: any) => [i.id, i]));
    expect(porId[2]).toMatchObject({ estadoPago: "PAGADA", pendiente: 0, vencida: false });
    expect(porId[1]).toMatchObject({ estadoPago: "PENDIENTE", pendiente: 50000, vencida: true });
    expect(porId[3]).toMatchObject({ facturaImputadaId: 2, esperaFactura: false, estadoPago: null, pendiente: null });
    expect(data.facturasPendientes).toEqual([
      expect.objectContaining({ id: 1, tipo: "Factura A", numero: 101, pendiente: 50000, vencimiento: "2026-11-16", vencida: true }),
    ]);
  });

  it("R10: elegir o no la factura no cambia el saldo ni el saldo acumulado de cada movimiento", async () => {
    const sin = (await consultar([octubre, noviembre, cobro(3n, "2026-12-02", 85000)])).data;
    const con = (await consultar([octubre, noviembre, cobro(3n, "2026-12-02", 85000, { FacturaImputadaId: 2n })])).data;

    expect(con.resumen.saldo).toBe(sin.resumen.saldo);
    expect(con.items.map((i: any) => i.saldo)).toEqual(sin.items.map((i: any) => i.saldo));
    // Lo que cambia es qué queda pendiente
    expect(sin.items.find((i: any) => i.id === 1).estadoPago).toBe("PAGADA");
    expect(con.items.find((i: any) => i.id === 1).estadoPago).toBe("PENDIENTE");
  });

  it("pago parcial: el cobro mayor que la factura elegida deja el resto a lo más viejo (D8)", async () => {
    const { data } = await consultar([octubre, noviembre, cobro(3n, "2026-12-02", 100000, { FacturaImputadaId: 2n })]);

    const porId = Object.fromEntries(data.items.map((i: any) => [i.id, i]));
    expect(porId[2]).toMatchObject({ estadoPago: "PAGADA", pendiente: 0 });
    expect(porId[1]).toMatchObject({ estadoPago: "PARCIAL", pendiente: 35000 });
    expect(data.resumen.saldo).toBe(35000);
  });

  it("R12: el cobro que espera la factura baja el saldo pero no lo vencido, y figura como 'en espera'", async () => {
    const { data } = await consultar([octubre, cobro(3n, "2026-12-10", 24000, { EsperaFactura: true })]);

    expect(data.resumen).toEqual({ saldo: 26000, vencido: 50000, diasAtraso: 42, enEspera: 24000 });
    const cobroItem = data.items.find((i: any) => i.id === 3);
    expect(cobroItem).toMatchObject({ esperaFactura: true, haber: 24000, tipo: "Pago" });
    expect(data.items.find((i: any) => i.id === 1)).toMatchObject({ estadoPago: "PENDIENTE", pendiente: 50000 });
  });

  it("la Nota de Crédito baja primero la factura que acredita", async () => {
    const nc: ComprobanteSim = {
      Id: 4n, TenantId: TENANT, TipoComprobante: T.NOTA_CREDITO, Fecha: f("2026-12-05"),
      FormaPago: [cc(15000)], origenId: 2n,
    };
    const { data } = await consultar([octubre, noviembre, nc]);

    const porId = Object.fromEntries(data.items.map((i: any) => [i.id, i]));
    expect(porId[2]).toMatchObject({ estadoPago: "PARCIAL", pendiente: 70000 });
    expect(porId[1]).toMatchObject({ estadoPago: "PENDIENTE", pendiente: 50000 });
    expect(porId[4]).toMatchObject({ tipo: "Nota de Crédito", haber: 15000, vencimiento: null, estadoPago: null });
    expect(data.resumen.saldo).toBe(120000);
  });

  it("la Devolución figura como 'Devolución' (haber) y baja primero el comprobante que acredita", async () => {
    const devolucion: ComprobanteSim = {
      Id: 5n, TenantId: TENANT, TipoComprobante: T.DEVOLUCION, Fecha: f("2026-12-05"),
      FormaPago: [cc(10000)], origenId: 2n,
    };
    const { data } = await consultar([octubre, noviembre, devolucion]);

    const porId = Object.fromEntries(data.items.map((i: any) => [i.id, i]));
    expect(porId[5]).toMatchObject({ tipo: "Devolución", haber: 10000, debe: 0, vencimiento: null, estadoPago: null });
    expect(porId[2]).toMatchObject({ estadoPago: "PARCIAL", pendiente: 75000 });
    expect(porId[1]).toMatchObject({ estadoPago: "PENDIENTE", pendiente: 50000 });
    expect(data.resumen.saldo).toBe(125000);
  });

  it("sin vencimiento no hay vencido, pero sí saldo y pendiente (R2)", async () => {
    const { data } = await consultar([{ ...octubre, FechaVencimientoPago: null }]);

    expect(data.resumen).toEqual({ saldo: 50000, vencido: 0, diasAtraso: 0, enEspera: 0 });
    expect(data.items[0]).toMatchObject({ vencimiento: null, vencida: false, estadoPago: "PENDIENTE", pendiente: 50000 });
    expect(data.facturasPendientes[0]).toMatchObject({ vencimiento: null, vencida: false });
  });

  it("lo que vence hoy todavía no está vencido (R3, hora Argentina)", async () => {
    const { data } = await consultar([{ ...noviembre, FechaVencimientoPago: dia("2026-12-28") }]);

    expect(data.resumen.vencido).toBe(0);
    expect(data.items[0].vencida).toBe(false);
  });

  it("cada movimiento trae los campos de siempre más los de SPEC-CTA-001 y el saldo acumulado por fecha", async () => {
    const { data } = await consultar([noviembre, octubre, cobro(3n, "2026-11-20", 20000)]);

    expect(data.items.map((i: any) => [i.id, i.tipo, i.debe, i.haber, i.saldo])).toEqual([
      [1, "Factura A", 50000, 0, 50000],
      [3, "Pago", 0, 20000, 30000],
      [2, "Factura B", 85000, 0, 115000],
    ]);
    expect(data.items[0]).toEqual(
      expect.objectContaining({
        detalles: "Comp. #101",
        vencimiento: "2026-11-16",
        pendiente: 30000,
        estadoPago: "PARCIAL",
        vencida: true,
        esperaFactura: false,
        facturaImputadaId: null,
      }),
    );
  });

  it("el cobro de la calle dice quién lo cobró, si está a rendir y qué pedido espera (SPEC-CALLE-003 D3)", async () => {
    const sim = crearComprobanteSimulado([octubre, cobro(3n, "2026-11-20", 100), cobro(4n, "2026-11-21", 100)]);
    const deLaCalle = (Estado: string, pedido: number | null) => ({
      RendicionCalle: { Estado, Usuario: { Id: 40n, Nombre: "pedro", Persona_Empleado: { Persona: { Nombre: "Pedro", Apellido: "" } } } },
      PedidoB2B: pedido ? { NumeroPedido: pedido } : null,
    });
    vi.mocked(prisma.comprobante.findMany).mockImplementation((async (args: any) => {
      const filas: any[] = await sim.findMany(args);
      if (!args.select?.Comprobante_CuentaCorriente?.select?.RendicionCalle) return filas;
      return filas.map((x) => ({
        ...x,
        Comprobante_CuentaCorriente: x.Id === 3n ? deLaCalle("ENTREGADA", 123) : x.Id === 4n ? deLaCalle("RECIBIDA", null) : null,
      }));
    }) as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/CtaCteCliente?clienteId=10"));
    const { items } = await res.json();
    const de = (id: number) => items.find((i: any) => i.id === id).cobradoEnLaCalle;
    expect(de(3)).toEqual({ por: "Pedro", aRendir: true, pedido: "PED-000123" });
    expect(de(4)).toEqual({ por: "Pedro", aRendir: false, pedido: null });
    expect(de(1)).toBeUndefined();
  });

  it("R1/R7: lee con el comercio de la sesión, no suma FormaPago por su cuenta y no mira a otros clientes ni comercios", async () => {
    const { data, llamadas } = await consultar([
      octubre,
      { ...noviembre, Id: 20n, FormaPago: [cc(99999, 11n)] },
      { ...noviembre, Id: 21n, TenantId: 2n },
      { ...noviembre, Id: 22n, EstaEliminado: true },
    ]);

    expect(data.resumen.saldo).toBe(50000);
    expect(data.items.map((i: any) => i.id)).toEqual([1]);
    for (const l of llamadas) expect(l.where.TenantId).toBe(TENANT);
  });

  it("cliente sin movimientos: todo en cero y sin consulta de datos de pantalla", async () => {
    const { data, llamadas } = await consultar([]);

    expect(data.items).toEqual([]);
    expect(data.resumen).toEqual({ saldo: 0, vencido: 0, diasAtraso: 0, enEspera: 0 });
    expect(data.facturasPendientes).toEqual([]);
    expect(llamadas).toHaveLength(2);
  });
});
