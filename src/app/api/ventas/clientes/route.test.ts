/**
 * Tests para la API de clientes en ventas (GET).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { crearComprobanteSimulado } from "@/lib/cuentaCorriente/dbSimulada.testutil";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    persona: { findMany: vi.fn() },
    formaPago: { findMany: vi.fn() },
    comprobante: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((err: unknown) =>
    new Response(JSON.stringify({ error: err instanceof PermisoError ? err.message : "Error interno" }), {
      status: err instanceof PermisoError ? 403 : 500,
    })
  ),
}));

describe("GET /api/ventas/clientes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Por defecto, sin movimientos de cuenta corriente
    vi.mocked(prisma.comprobante.findMany).mockReset().mockResolvedValue([] as any);
  });

  it("retorna 403 si no tiene permiso CLIENTES", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/ventas/clientes");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con array de clientes cuando tiene permiso", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Nombre: "Juan",
        Apellido: "Pérez",
        Dni: "12345678",
        Mail: "juan@test.com",
        Direccion: "Calle 1",
        Persona_Cliente: {
          Id: 1,
          ActivarCtaCte: false,
          TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0,
        },
      },
    ] as any);

    const req = new NextRequest("http://localhost:3000/api/ventas/clientes");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(Array.isArray(data)).toBe(true);
    expect(data[0].nombre).toBe("Juan");
    expect(data[0].apellido).toBe("Pérez");
    expect(data[0].nombreCompleto).toBe("Juan Pérez");
    expect(data[0].condicionIvaId).toBeNull();
    // Sin movimientos: saldo y vencido en cero, sin margen (no tiene límite)
    expect(data[0].saldoActual).toBe(0);
    expect(data[0].vencido).toBe(0);
    expect(data[0].diasAtraso).toBe(0);
    expect(data[0].margenDisponible).toBeNull();
  });

  it("devuelve la condición IVA del cliente (decide la letra de la factura)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      {
        Id: BigInt(2),
        Nombre: "Kiosco",
        Apellido: "Monotributista",
        Dni: "20123456786",
        Mail: null,
        Direccion: null,
        Persona_Cliente: {
          Id: 2,
          ActivarCtaCte: false,
          TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0,
          ListaPrecioId: null,
          CondicionIvaId: BigInt(3),
        },
      },
    ] as any);

    const req = new NextRequest("http://localhost:3000/api/ventas/clientes");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data[0].condicionIvaId).toBe(3);
    const select = vi.mocked(prisma.persona.findMany).mock.calls[0][0]!.select as any;
    expect(select.Persona_Cliente.select.CondicionIvaId).toBe(true);
  });

  it("devuelve el teléfono del cliente (para compartir el comprobante por WhatsApp)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      {
        Id: BigInt(3),
        Nombre: "María",
        Apellido: "López",
        Dni: "20123456786",
        Mail: null,
        Telefono: "11 5555-1234",
        Direccion: null,
        Persona_Cliente: {
          Id: 3,
          ActivarCtaCte: false,
          TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0,
          ListaPrecioId: null,
          CondicionIvaId: null,
        },
      },
      {
        Id: BigInt(4),
        Nombre: "Pedro",
        Apellido: "Gómez",
        Dni: "30111222",
        Mail: null,
        Telefono: null,
        Direccion: null,
        Persona_Cliente: {
          Id: 4,
          ActivarCtaCte: false,
          TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0,
          ListaPrecioId: null,
          CondicionIvaId: null,
        },
      },
    ] as any);

    const req = new NextRequest("http://localhost:3000/api/ventas/clientes");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data[0].telefono).toBe("11 5555-1234");
    // Sin teléfono cargado: null, no undefined (la clave viaja en el JSON)
    expect(data[1].telefono).toBeNull();
    // Y se pide a la base
    const select = vi.mocked(prisma.persona.findMany).mock.calls[0][0]!.select as any;
    expect(select.Telefono).toBe(true);
  });

  describe("saldo con el cálculo único (SPEC-CTA-001)", () => {
    const CTX = {
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    };
    const persona = (id: bigint, cliente: Record<string, unknown> = {}) => ({
      Id: id,
      Nombre: "Cli",
      Apellido: `N${id}`,
      Dni: null,
      Mail: null,
      Telefono: null,
      Direccion: null,
      Persona_Cliente: {
        Id: Number(id),
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        ListaPrecioId: null,
        CondicionIvaId: null,
        ...cliente,
      },
    });
    const cc = (clienteId: bigint, monto: number) => ({
      TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
      Monto: monto,
      ClienteId: clienteId,
    });
    const pedir = async () => {
      const res = await GET(new NextRequest("http://localhost:3000/api/ventas/clientes"));
      return { res, data: await res.json() };
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-14T15:00:00Z"));
      vi.mocked(getAuthContext).mockResolvedValue(CTX);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("cliente sin la marca de cuenta corriente y con deuda: el saldo se ve (R14, E8)", async () => {
      const sim = crearComprobanteSimulado([
        {
          Id: 100n,
          TenantId: 1n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
          Fecha: new Date("2026-12-01T15:00:00Z"),
          FormaPago: [cc(7n, 5000)],
        },
      ]);
      vi.mocked(prisma.persona.findMany).mockResolvedValue([persona(7n, { ActivarCtaCte: false })] as any);
      vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);

      const { data } = await pedir();

      expect(data[0].activarCtaCte).toBe(false);
      expect(data[0].saldoActual).toBe(5000);
      // Sin plazo no hay vencimiento
      expect(data[0].vencido).toBe(0);
      expect(data[0].diasAtraso).toBe(0);
      // Siempre se filtra por comercio (R7)
      expect(sim.llamadas.every((l) => l.where.TenantId === 1n)).toBe(true);
    });

    it("incluye presupuestos y resta la NC; devuelve vencido y días de atraso", async () => {
      const sim = crearComprobanteSimulado([
        {
          Id: 100n,
          TenantId: 1n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
          Fecha: new Date("2026-11-20T15:00:00Z"),
          // vence el 01/12: 13 días de atraso al 14/12
          FechaVencimientoPago: new Date("2026-12-01T00:00:00Z"),
          FormaPago: [cc(7n, 100000)],
        },
        {
          Id: 101n,
          TenantId: 1n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
          Fecha: new Date("2026-11-25T15:00:00Z"),
          FormaPago: [cc(7n, 10000)],
          origenId: 100n,
        },
        {
          Id: 102n,
          TenantId: 1n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
          Fecha: new Date("2026-12-10T15:00:00Z"),
          FormaPago: [cc(7n, 20000)],
        },
      ]);
      vi.mocked(prisma.persona.findMany).mockResolvedValue([persona(7n, { ActivarCtaCte: true })] as any);
      vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);

      const { data } = await pedir();

      expect(data[0].saldoActual).toBe(110000);
      expect(data[0].vencido).toBe(90000);
      expect(data[0].diasAtraso).toBe(13);
    });

    it("el margen disponible usa el saldo único (límite − saldo)", async () => {
      const sim = crearComprobanteSimulado([
        {
          Id: 100n,
          TenantId: 1n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
          Fecha: new Date("2026-12-01T15:00:00Z"),
          FormaPago: [cc(7n, 30000)],
        },
        {
          Id: 101n,
          TenantId: 1n,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
          Fecha: new Date("2026-12-02T15:00:00Z"),
          FormaPago: [cc(7n, 5000)],
          origenId: 100n,
        },
      ]);
      vi.mocked(prisma.persona.findMany).mockResolvedValue([
        persona(7n, { ActivarCtaCte: true, TieneLimiteCompra: true, MontoMaximoCtaCte: 50000 }),
        persona(8n, { ActivarCtaCte: true, TieneLimiteCompra: false }),
      ] as any);
      vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);

      const { data } = await pedir();

      expect(data[0].saldoActual).toBe(25000);
      expect(data[0].margenDisponible).toBe(25000);
      // Sin límite: sin margen
      expect(data[1].saldoActual).toBe(0);
      expect(data[1].margenDisponible).toBeNull();
    });

    it("no suma FormaPago por su cuenta: lee con dos consultas de comprobantes por lote", async () => {
      vi.mocked(prisma.persona.findMany).mockResolvedValue([persona(7n), persona(8n), persona(9n)] as any);

      await pedir();

      expect(prisma.comprobante.findMany).toHaveBeenCalledTimes(2);
      expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    });
  });

  it("con ?Id= busca solo ese cliente, sin el filtro de texto (POS en modo pedido)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1, usuarioId: 1, user: {} as any, sucursalId: 0, isSuperAdmin: false, permissions: ["clientes"],
    } as any);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([] as any);
    await GET(new NextRequest("http://localhost:3000/api/ventas/clientes?Id=42&q=juan"));
    const where = vi.mocked(prisma.persona.findMany).mock.calls[0][0]!.where as any;
    expect(where.Id).toBe(BigInt(42));
    expect(where.TenantId).toBe(BigInt(1));
    expect(where.OR).toBeUndefined();
  });

  it("con ?Id= inválido devuelve una lista vacía sin consultar", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1, usuarioId: 1, user: {} as any, sucursalId: 0, isSuperAdmin: false, permissions: ["clientes"],
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/ventas/clientes?Id=abc"));
    expect(await res.json()).toEqual([]);
    expect(prisma.persona.findMany).not.toHaveBeenCalled();
  });
});
