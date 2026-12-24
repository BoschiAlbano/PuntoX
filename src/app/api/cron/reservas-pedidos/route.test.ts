/**
 * Tests de GET /api/cron/reservas-pedidos (SPEC-PROV-006 T06, D10 a D12, R5).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import prisma from "@/DB/prisma";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { avisarFactura } from "@/lib/pedidos/facturarPedido";
import {
  liberarReservaVencida,
  seleccionarPorVencerHoy,
  seleccionarVencidas,
} from "@/lib/pedidos/vencimiento";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    $transaction: vi.fn(),
    notificacion: { findFirst: vi.fn() },
    pedidoB2B: { findMany: vi.fn() },
  },
}));

vi.mock("@/DB/prisma", () => ({ default: dbMock }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/pedidos/facturarPedido", () => ({ avisarFactura: vi.fn() }));
vi.mock("@/lib/pedidos/vencimiento", () => ({
  liberarReservaVencida: vi.fn(),
  seleccionarPorVencerHoy: vi.fn(),
  seleccionarVencidas: vi.fn(),
}));

vi.mock("@/lib/services/facturacion.service", () => ({ isFacturacionElectronicaHabilitada: vi.fn() }));

const llamar = (headers: Record<string, string> = {}) =>
  GET(
    new NextRequest("https://www.puntox.com.ar/api/cron/reservas-pedidos", {
      headers: { host: "www.puntox.com.ar", ...headers },
    }),
  );
const conToken = { authorization: "Bearer secreto" };

const pedidoSel = (id: number, proveedor = 10n) => ({
  Id: BigInt(id),
  ProveedorTenantId: proveedor,
  TiendaTenantId: null,
  NumeroPedido: id,
  ReservaVenceEn: new Date("2026-12-15T02:59:59.999Z"),
});

const liberado = (id: number, tienda: bigint | null = 20n) => ({
  liberado: true as const,
  pedidoId: BigInt(id),
  proveedorTenantId: 10n,
  tiendaTenantId: tienda,
  numeroPedido: id,
  numeroTexto: `PED-${String(id).padStart(6, "0")}`,
});

const pedidoFacturado = (id: number, fe: { Estado: string; CAE: string | null } | null, tipo = 2) => ({
  Id: BigInt(id),
  ProveedorTenantId: 10n,
  ComprobanteVenta: { TipoComprobante: tipo, FacturaElectronica: fe },
});

describe("GET /api/cron/reservas-pedidos", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CRON_SECRET", "secreto");
    dbMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({}));
    dbMock.notificacion.findFirst.mockResolvedValue(null);
    dbMock.pedidoB2B.findMany.mockResolvedValue([]);
    vi.mocked(seleccionarVencidas).mockResolvedValue([]);
    vi.mocked(seleccionarPorVencerHoy).mockResolvedValue([]);
    vi.mocked(notificarAdministradores).mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sin token o con uno incorrecto: 401 y no toca nada", async () => {
    expect((await llamar()).status).toBe(401);
    expect((await llamar({ authorization: "Bearer otro" })).status).toBe(401);
    expect(seleccionarVencidas).not.toHaveBeenCalled();
    expect(dbMock.$transaction).not.toHaveBeenCalled();
  });

  it("sin CRON_SECRET solo permite localhost", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await llamar()).status).toBe(401);
  });

  it("libera cada vencida en su transacción y avisa al proveedor y a la tienda", async () => {
    vi.mocked(seleccionarVencidas).mockResolvedValue([pedidoSel(123), pedidoSel(124)]);
    vi.mocked(liberarReservaVencida)
      .mockResolvedValueOnce(liberado(123, 20n))
      .mockResolvedValueOnce(liberado(124, null));

    const res = await llamar(conToken);

    expect(await res.json()).toEqual({ liberadas: 2, avisosVencenHoy: 0, avisosFactura: 0, errores: 0 });
    expect(dbMock.$transaction).toHaveBeenCalledTimes(2);
    expect(liberarReservaVencida).toHaveBeenCalledWith(expect.anything(), 123n, expect.any(Date));
    expect(notificarAdministradores).toHaveBeenCalledWith(
      10n,
      expect.objectContaining({
        mensaje: "La reserva del pedido PED-000123 venció y se liberó el stock",
      }),
    );
    expect(notificarAdministradores).toHaveBeenCalledWith(
      20n,
      expect.objectContaining({ mensaje: "La reserva de tu pedido PED-000123 venció" }),
    );
    // 2 al proveedor + 1 a la tienda (el pedido 124 no tiene tienda)
    expect(notificarAdministradores).toHaveBeenCalledTimes(3);
  });

  it("un pedido que falla no corta a los demás", async () => {
    vi.mocked(seleccionarVencidas).mockResolvedValue([pedidoSel(1), pedidoSel(2)]);
    vi.mocked(liberarReservaVencida)
      .mockRejectedValueOnce(new Error("deadlock"))
      .mockResolvedValueOnce(liberado(2, null));

    const data = await (await llamar(conToken)).json();

    expect(data).toMatchObject({ liberadas: 1, errores: 1 });
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
  });

  it("segunda corrida (liberado: false): no libera ni avisa", async () => {
    vi.mocked(seleccionarVencidas).mockResolvedValue([pedidoSel(5)]);
    vi.mocked(liberarReservaVencida).mockResolvedValue({ liberado: false });

    const data = await (await llamar(conToken)).json();

    expect(data).toEqual({ liberadas: 0, avisosVencenHoy: 0, avisosFactura: 0, errores: 0 });
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("avisa una vez por proveedor cuántas reservas vencen hoy", async () => {
    vi.mocked(seleccionarPorVencerHoy).mockResolvedValue([
      pedidoSel(1, 10n),
      pedidoSel(2, 10n),
      pedidoSel(3, 11n),
    ]);

    const data = await (await llamar(conToken)).json();

    expect(data.avisosVencenHoy).toBe(2);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      10n,
      expect.objectContaining({ mensaje: "Hoy vencen 2 reservas de pedidos", entidadTipo: "RESERVAS_VENCEN_HOY" }),
    );
    expect(notificarAdministradores).toHaveBeenCalledWith(
      11n,
      expect.objectContaining({ mensaje: "Hoy vence 1 reserva de pedidos" }),
    );
  });

  it("si ya avisó hoy a ese proveedor, no repite el aviso", async () => {
    vi.mocked(seleccionarPorVencerHoy).mockResolvedValue([pedidoSel(1, 10n)]);
    dbMock.notificacion.findFirst.mockResolvedValue({ Id: 1n });

    const data = await (await llamar(conToken)).json();

    expect(data.avisosVencenHoy).toBe(0);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("avisa la factura solo si ya tiene CAE (o no pasa por ARCA)", async () => {
    dbMock.pedidoB2B.findMany.mockResolvedValue([
      pedidoFacturado(1, { Estado: "AUTORIZADO", CAE: "123" }),
      pedidoFacturado(2, { Estado: "PENDIENTE", CAE: null }),
      pedidoFacturado(3, { Estado: "RECHAZADO", CAE: null }),
      pedidoFacturado(4, null, 4), // presupuesto: no pasa por ARCA
    ]);
    vi.mocked(avisarFactura).mockResolvedValue({ avisado: true, token: "t", tiendaNotificada: true });

    const data = await (await llamar(conToken)).json();

    expect(data.avisosFactura).toBe(2);
    expect(avisarFactura).toHaveBeenCalledTimes(2);
    expect(avisarFactura).toHaveBeenCalledWith(prisma, {
      pedidoId: 1n,
      tenantId: 10n,
      usuarioId: null,
      autorizado: true,
    });
    expect(avisarFactura).toHaveBeenCalledWith(prisma, expect.objectContaining({ pedidoId: 4n }));
  });

  it.each([
    [true, 0],
    [false, 2],
  ])("facturas sin registro de ARCA, proveedor que usa ARCA: %s → %i avisos", async (usaArca, avisos) => {
    dbMock.pedidoB2B.findMany.mockResolvedValue([pedidoFacturado(1, null), pedidoFacturado(2, null)]);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(usaArca);
    vi.mocked(avisarFactura).mockResolvedValue({ avisado: true, token: "t", tiendaNotificada: true });

    const data = await (await llamar(conToken)).json();

    expect(data).toMatchObject({ avisosFactura: avisos, errores: 0 });
    // Una sola consulta por proveedor, no una por pedido
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledTimes(1);
  });

  it("un aviso de factura ya hecho por otra corrida no se cuenta", async () => {
    dbMock.pedidoB2B.findMany.mockResolvedValue([pedidoFacturado(1, { Estado: "AUTORIZADO", CAE: "123" })]);
    vi.mocked(avisarFactura).mockResolvedValue({ avisado: false, motivo: "YA_AVISADO" });

    const data = await (await llamar(conToken)).json();

    expect(data).toMatchObject({ avisosFactura: 0, errores: 0 });
  });

  it("una fase que falla no impide las otras y suma el error", async () => {
    vi.mocked(seleccionarVencidas).mockRejectedValue(new Error("base caída"));
    vi.mocked(seleccionarPorVencerHoy).mockResolvedValue([pedidoSel(1, 10n)]);

    const data = await (await llamar(conToken)).json();

    expect(data).toEqual({ liberadas: 0, avisosVencenHoy: 1, avisosFactura: 0, errores: 1 });
  });
});
