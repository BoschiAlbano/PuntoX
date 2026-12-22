/**
 * Tests de los avisos de la recepción (SPEC-PROV-009, T10, D12, D14, D16, D23, R9, R11).
 * Se mockean Prisma, `notificarAdministradores`, el nombre del proveedor y `calcularPendientes`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { nombreDelProveedor } from "@/lib/pedidos/carrito";
import {
  avisarDiferenciaInformadaEnParada,
  avisarDiferenciaResuelta,
  avisarPendientesDeRegistro,
  avisarRecepcionConfirmada,
  ENTIDAD_AVISO,
  recordarRecepcionesSinConfirmar,
} from "./avisos";
import { calcularPendientes, type Pendientes } from "./pendientes";
import { contarPedidosSinConfirmar } from "./sinConfirmar";

vi.mock("@/DB/prisma", () => ({
  default: {
    pedidoB2B: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    notificacion: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/pedidos/carrito", () => ({ nombreDelProveedor: vi.fn() }));
vi.mock("./pendientes", () => ({ calcularPendientes: vi.fn() }));

const TIENDA = 20n;
const PROVEEDOR = 10n;
const HORA = 60 * 60 * 1000;
const AHORA = new Date("2026-12-21T13:00:00Z");

const pedidoDelProveedor = (extra: Record<string, unknown> = {}) => ({
  Id: 123n,
  NumeroPedido: 123,
  ProveedorTenantId: PROVEEDOR,
  PersonaCliente: { Persona: { Nombre: "Kiosco Central", Apellido: "-" } },
  ...extra,
});

const pedidoDeLaTienda = (extra: Record<string, unknown> = {}) => ({
  Id: 123n,
  NumeroPedido: 123,
  ProveedorTenantId: PROVEEDOR,
  TiendaTenantId: TIENDA,
  ...extra,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);
  vi.mocked(notificarAdministradores).mockResolvedValue(undefined);
  vi.mocked(nombreDelProveedor).mockResolvedValue("Distribuidora Norte");
});

describe("avisarRecepcionConfirmada (D14, D23)", () => {
  const resultado = (diferenciaInformada: boolean) => ({
    pedidoId: 123,
    proveedorTenantId: Number(PROVEEDOR),
    diferenciaInformada,
  });

  it("con diferencia informada avisa al proveedor, con el nombre de la tienda y el pedido", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDelProveedor() as never);
    await avisarRecepcionConfirmada(resultado(true));

    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      PROVEEDOR,
      expect.objectContaining({
        mensaje: "Kiosco Central informó una diferencia en el pedido PED-000123",
        accionUrl: "/portal-proveedor/pedidos/123",
        entidadTipo: ENTIDAD_AVISO.DIFERENCIA_INFORMADA,
        entidadId: "123",
      }),
    );
    // El pedido se busca del proveedor del resultado
    expect(prisma.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 123n, ProveedorTenantId: PROVEEDOR } }),
    );
  });

  it("sin diferencia no avisa ni consulta", async () => {
    await avisarRecepcionConfirmada(resultado(false));
    expect(prisma.pedidoB2B.findFirst).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("no lo repite si ya se avisó", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDelProveedor() as never);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as never);
    await avisarRecepcionConfirmada(resultado(true));
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(prisma.notificacion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: PROVEEDOR, EntidadTipo: ENTIDAD_AVISO.DIFERENCIA_INFORMADA, EntidadId: "123" },
      }),
    );
  });

  it("nunca lanza: si falla la base se loguea", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockRejectedValue(new Error("caída"));
    await expect(avisarRecepcionConfirmada(resultado(true))).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it("nunca lanza: si falla la notificación se loguea", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDelProveedor() as never);
    vi.mocked(notificarAdministradores).mockRejectedValue(new Error("caída"));
    await expect(avisarRecepcionConfirmada(resultado(true))).resolves.toBeUndefined();
  });
});

describe("avisarDiferenciaInformadaEnParada (D22)", () => {
  it("avisa al proveedor dueño del pedido", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDelProveedor() as never);
    await avisarDiferenciaInformadaEnParada({ pedidoId: 123 });
    expect(notificarAdministradores).toHaveBeenCalledWith(
      PROVEEDOR,
      expect.objectContaining({ mensaje: "Kiosco Central informó una diferencia en el pedido PED-000123" }),
    );
  });

  it("un pedido que no existe no avisa y no lanza", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(null);
    await expect(avisarDiferenciaInformadaEnParada({ pedidoId: 9 })).resolves.toBeUndefined();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("nunca lanza", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockRejectedValue(new Error("caída"));
    await expect(avisarDiferenciaInformadaEnParada({ pedidoId: 123 })).resolves.toBeUndefined();
  });
});

describe("avisarDiferenciaResuelta (D11, D23)", () => {
  it("aceptada: avisa a la tienda con el nombre del proveedor", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDeLaTienda() as never);
    await avisarDiferenciaResuelta({ pedidoId: 123, aceptada: true });
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({
        mensaje: "Distribuidora Norte aceptó la diferencia del pedido PED-000123 con una nota de crédito",
        accionUrl: "/compras/marketplace/pedidos/123",
        entidadTipo: ENTIDAD_AVISO.DIFERENCIA_ACEPTADA,
        entidadId: "123",
      }),
    );
  });

  it("rechazada: avisa a la tienda", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDeLaTienda() as never);
    await avisarDiferenciaResuelta({ pedidoId: 123, aceptada: false });
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({
        mensaje: "Distribuidora Norte rechazó la diferencia del pedido PED-000123",
        entidadTipo: ENTIDAD_AVISO.DIFERENCIA_RECHAZADA,
      }),
    );
  });

  it("un pedido sin tienda en PuntoX no avisa", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDeLaTienda({ TiendaTenantId: null }) as never);
    await avisarDiferenciaResuelta({ pedidoId: 123, aceptada: true });
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("no lo repite si ya se avisó", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDeLaTienda() as never);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as never);
    await avisarDiferenciaResuelta({ pedidoId: 123, aceptada: true });
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("nunca lanza", async () => {
    vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue(pedidoDeLaTienda() as never);
    vi.mocked(nombreDelProveedor).mockRejectedValue(new Error("caída"));
    await expect(avisarDiferenciaResuelta({ pedidoId: 123, aceptada: true })).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("recordarRecepcionesSinConfirmar (D12, R9)", () => {
  const candidato = (id: number, tienda = TIENDA, proveedor = PROVEEDOR) => ({
    Id: BigInt(id),
    TiendaTenantId: tienda,
    ProveedorTenantId: proveedor,
  });

  it("busca los entregados hace 48 h o más, sin confirmar y sin recordatorio", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([]);
    await recordarRecepcionesSinConfirmar(AHORA);

    const { where } = vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toMatchObject({
      TiendaTenantId: { not: null },
      Estado: { in: ["ENTREGADO", "ENTREGADO_PARCIAL"] },
      RecepcionConfirmada: false,
      RecordatorioEnviado: false,
      FechaEntrega: { lte: new Date(AHORA.getTime() - 48 * HORA) },
    });
  });

  it("un pedido de 49 h: un aviso y RecordatorioEnviado (actualización condicional)", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([candidato(5)] as never);
    vi.mocked(prisma.pedidoB2B.updateMany).mockResolvedValue({ count: 1 });

    const res = await recordarRecepcionesSinConfirmar(AHORA);

    expect(prisma.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: { in: [5n] }, TiendaTenantId: TIENDA, RecepcionConfirmada: false, RecordatorioEnviado: false },
      data: { RecordatorioEnviado: true },
    });
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({
        mensaje: "Tenés 1 pedido de Distribuidora Norte sin confirmar",
        accionUrl: "/compras/marketplace/pedidos/5",
        entidadTipo: ENTIDAD_AVISO.RECORDATORIO,
      }),
    );
    expect(res).toEqual({ pedidos: 1, avisos: 1, errores: 0 });
  });

  it("segunda corrida: ya no hay candidatos y no avisa de nuevo", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([]);
    const res = await recordarRecepcionesSinConfirmar(AHORA);
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(prisma.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(res).toEqual({ pedidos: 0, avisos: 0, errores: 0 });
  });

  it("si otra corrida se quedó con los pedidos (count 0), no avisa", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([candidato(5)] as never);
    vi.mocked(prisma.pedidoB2B.updateMany).mockResolvedValue({ count: 0 });
    const res = await recordarRecepcionesSinConfirmar(AHORA);
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(res.avisos).toBe(0);
  });

  it("agrupa por tienda y proveedor: dos pedidos, un aviso", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([
      candidato(5),
      candidato(6),
      candidato(7, 21n, PROVEEDOR),
      candidato(8, TIENDA, 11n),
    ] as never);
    vi.mocked(prisma.pedidoB2B.updateMany).mockImplementation((async (args: { where: { Id: { in: bigint[] } } }) => ({
      count: args.where.Id.in.length,
    })) as never);

    const res = await recordarRecepcionesSinConfirmar(AHORA);

    expect(notificarAdministradores).toHaveBeenCalledTimes(3);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({
        mensaje: "Tenés 2 pedidos de Distribuidora Norte sin confirmar",
        accionUrl: "/compras/marketplace/pedidos",
      }),
    );
    expect(res).toEqual({ pedidos: 4, avisos: 3, errores: 0 });
  });

  it("un grupo que falla no corta a los demás", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValue([candidato(5), candidato(7, 21n)] as never);
    vi.mocked(prisma.pedidoB2B.updateMany)
      .mockRejectedValueOnce(new Error("caída"))
      .mockResolvedValueOnce({ count: 1 });

    const res = await recordarRecepcionesSinConfirmar(AHORA);

    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    expect(notificarAdministradores).toHaveBeenCalledWith(21n, expect.anything());
    expect(res).toEqual({ pedidos: 1, avisos: 1, errores: 1 });
  });

  it("si falla la búsqueda lo cuenta como error y no lanza", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockRejectedValue(new Error("caída"));
    const res = await recordarRecepcionesSinConfirmar(AHORA);
    expect(res.errores).toBe(1);
  });
});

describe("avisarPendientesDeRegistro (D16, D23, R11)", () => {
  const pedido = (id: number) => ({
    Id: BigInt(id),
    NumeroPedido: id,
    TiendaTenantId: TIENDA,
    ProveedorTenantId: PROVEEDOR,
  });

  const pendientes = (extra: Partial<Pendientes> = {}): Pendientes => ({
    recepcionConfirmada: true,
    proveedor: "Distribuidora Norte",
    pago: null,
    notasCredito: [],
    saldoSegunProveedor: { proveedor: "Distribuidora Norte", saldo: 0 },
    ...extra,
  });

  const PAGO = {
    monto: 5000,
    tipoPago: 1,
    medio: "Efectivo",
    cobroProveedorId: 900,
    fechaCobro: new Date("2026-12-20T12:00:00Z"),
  };
  const NC = {
    id: 950,
    origen: "DIFERENCIA",
    esDevolucion: false,
    tipoTexto: "Nota de crédito",
    numeroTexto: "0003-00000890",
    fecha: new Date("2026-12-20T12:00:00Z"),
    total: 1500,
  } as unknown as Pendientes["notasCredito"][number];

  beforeEach(() => {
    vi.mocked(prisma.pedidoB2B.findMany).mockResolvedValueOnce([pedido(5)] as never).mockResolvedValue([]);
  });

  it("revisa los pedidos confirmados en los últimos 90 días, de la tienda de cada pedido", async () => {
    vi.mocked(calcularPendientes).mockResolvedValue(pendientes());
    await avisarPendientesDeRegistro(AHORA);

    const { where } = vi.mocked(prisma.pedidoB2B.findMany).mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(where).toMatchObject({
      TiendaTenantId: { not: null },
      RecepcionConfirmada: true,
      ComprobanteCompraId: { not: null },
      FechaRecepcion: { gte: new Date(AHORA.getTime() - 90 * 24 * HORA) },
    });
    expect(calcularPendientes).toHaveBeenCalledWith(prisma, { tiendaTenantId: TIENDA, pedidoId: 5n });
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("un pago por registrar: un aviso a la tienda", async () => {
    vi.mocked(calcularPendientes).mockResolvedValue(pendientes({ pago: PAGO }));
    const res = await avisarPendientesDeRegistro(AHORA);

    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({
        mensaje: expect.stringContaining("Tenés 1 pago de Distribuidora Norte por registrar"),
        accionUrl: "/compras/marketplace/pedidos/5",
        entidadTipo: ENTIDAD_AVISO.PAGO_POR_REGISTRAR,
        entidadId: "5:900",
      }),
    );
    expect(res).toMatchObject({ pedidos: 1, pagos: 1, notasCredito: 0, errores: 0 });
  });

  it("segunda corrida: el cobro ya se avisó, no se repite", async () => {
    vi.mocked(calcularPendientes).mockResolvedValue(pendientes({ pago: PAGO }));
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as never);
    const res = await avisarPendientesDeRegistro(AHORA);

    expect(prisma.notificacion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: TIENDA, EntidadTipo: ENTIDAD_AVISO.PAGO_POR_REGISTRAR, EntidadId: "5:900" },
      }),
    );
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(res.pagos).toBe(0);
  });

  it("un cobro del que no hay recibo se identifica por el pedido", async () => {
    vi.mocked(calcularPendientes).mockResolvedValue(pendientes({ pago: { ...PAGO, cobroProveedorId: null } }));
    await avisarPendientesDeRegistro(AHORA);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({ entidadId: "5:factura" }),
    );
  });

  it("una nota de crédito por registrar: un aviso por NC, con su id", async () => {
    vi.mocked(calcularPendientes).mockResolvedValue(
      pendientes({ notasCredito: [NC, { ...NC, id: 951 }] }),
    );
    const res = await avisarPendientesDeRegistro(AHORA);

    expect(notificarAdministradores).toHaveBeenCalledTimes(2);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      TIENDA,
      expect.objectContaining({
        mensaje: expect.stringContaining("Tenés 1 nota de crédito de Distribuidora Norte por registrar"),
        entidadTipo: ENTIDAD_AVISO.NC_POR_REGISTRAR,
        entidadId: "950",
      }),
    );
    expect(res.notasCredito).toBe(2);
  });

  it("un pedido que falla no corta a los demás", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockReset();
    vi.mocked(prisma.pedidoB2B.findMany)
      .mockResolvedValueOnce([pedido(5), pedido(6)] as never)
      .mockResolvedValue([]);
    vi.mocked(calcularPendientes)
      .mockRejectedValueOnce(new Error("caída"))
      .mockResolvedValueOnce(pendientes({ pago: PAGO }));

    const res = await avisarPendientesDeRegistro(AHORA);

    expect(res).toMatchObject({ pedidos: 2, pagos: 1, errores: 1 });
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
  });

  it("pagina por lotes con cursor por Id", async () => {
    const lote = Array.from({ length: 100 }, (_, i) => pedido(i + 1));
    vi.mocked(prisma.pedidoB2B.findMany).mockReset();
    vi.mocked(prisma.pedidoB2B.findMany)
      .mockResolvedValueOnce(lote as never)
      .mockResolvedValueOnce([pedido(101)] as never);
    vi.mocked(calcularPendientes).mockResolvedValue(pendientes());

    const res = await avisarPendientesDeRegistro(AHORA);

    expect(res.pedidos).toBe(101);
    expect(prisma.pedidoB2B.findMany).toHaveBeenCalledTimes(2);
    expect(vi.mocked(prisma.pedidoB2B.findMany).mock.calls[1][0]).toMatchObject({
      where: { Id: { gt: 100n } },
    });
  });

  it("si falla la búsqueda lo cuenta como error y no lanza", async () => {
    vi.mocked(prisma.pedidoB2B.findMany).mockReset();
    vi.mocked(prisma.pedidoB2B.findMany).mockRejectedValue(new Error("caída"));
    const res = await avisarPendientesDeRegistro(AHORA);
    expect(res.errores).toBe(1);
  });
});

describe("contarPedidosSinConfirmar (D12)", () => {
  it("cuenta los entregados sin confirmar de la tienda de la sesión", async () => {
    vi.mocked(prisma.pedidoB2B.count).mockResolvedValue(3);
    expect(await contarPedidosSinConfirmar(20)).toBe(3);
    expect(prisma.pedidoB2B.count).toHaveBeenCalledWith({
      where: {
        TiendaTenantId: 20n,
        Estado: { in: ["ENTREGADO", "ENTREGADO_PARCIAL"] },
        RecepcionConfirmada: false,
      },
    });
  });
});
