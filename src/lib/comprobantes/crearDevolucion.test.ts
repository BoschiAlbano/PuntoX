/**
 * `crearDevolucion()` (SPEC-COMP-003, T03): controles propios de la devolución.
 *   - R6: el comprobante es del comercio de la sesión (404 si no).
 *   - D15 / R2: solo presupuestos (4) y remitos de venta (5); una factura va con NC.
 *   - Cliente desde `Comprobante_Presupuesto` / `Comprobante_Remito`.
 *   - La firma de D10 llega entera al paso común (sucursal explícita, `alConfirmar`).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { crearDevolucion } from "./crearDevolucion";
import { acreditarEnTransaccion } from "./acreditar";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({ default: { comprobante: { findFirst: vi.fn() } } }));
vi.mock("./acreditar", () => ({ acreditarEnTransaccion: vi.fn() }));

const TENANT = 1n;
const ORIGEN = 99n;

const personaAna = { Nombre: "Ana", Apellido: "Pérez" };

const origen = (over: Record<string, unknown> = {}) => ({
  Id: ORIGEN,
  TipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  SubTotal: 500,
  Descuento: 0,
  DescontoStock: true,
  Comprobante_Presupuesto: { ClienteId: 55n, Persona_Cliente: { Persona: personaAna } },
  Comprobante_Remito: null,
  DetalleComprobante: [{ Id: 1n }],
  ...over,
});

const params = (over: Record<string, unknown> = {}) => ({
  tenantId: TENANT,
  usuarioId: 2n,
  empleadoId: 3n,
  sucursalId: 4n,
  comprobanteOrigenId: ORIGEN,
  renglones: [{ detalleId: 1, cantidad: 2 }],
  formaDevolucion: TIPO_PAGO.EFECTIVO,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(origen() as never);
  vi.mocked(acreditarEnTransaccion).mockResolvedValue({ Id: 70n, Numero: 8 } as never);
});

describe("crearDevolucion: el origen", () => {
  it("lo busca por Id, de este comercio y no eliminado (R6), con su cliente y sus renglones", async () => {
    await crearDevolucion(params());

    const args = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
      where: unknown;
      select: Record<string, unknown>;
    };
    expect(args.where).toEqual({ Id: ORIGEN, TenantId: TENANT, EstaEliminado: false });
    expect(Object.keys(args.select)).toEqual(
      expect.arrayContaining([
        "TipoComprobante",
        "DescontoStock",
        "Comprobante_Presupuesto",
        "Comprobante_Remito",
        "DetalleComprobante",
      ]),
    );
  });

  it("404 'Comprobante no encontrado' si no existe, es de otro comercio o está eliminado: sin transacción", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

    await expect(crearDevolucion(params())).rejects.toMatchObject({
      message: "Comprobante no encontrado",
      statusCode: 404,
    });
    expect(acreditarEnTransaccion).not.toHaveBeenCalled();
  });

  it("404 si es un presupuesto o remito sin su fila de cliente", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      origen({ Comprobante_Presupuesto: null }) as never,
    );

    await expect(crearDevolucion(params())).rejects.toMatchObject({ statusCode: 404 });
    expect(acreditarEnTransaccion).not.toHaveBeenCalled();
  });
});

describe("crearDevolucion: D15, qué tipos se devuelven", () => {
  it.each([
    ["factura A", TIPO_COMPROBANTE_VENTA.FACTURA_A],
    ["factura B", TIPO_COMPROBANTE_VENTA.FACTURA_B],
    ["factura C", TIPO_COMPROBANTE_VENTA.FACTURA_C],
  ])("%s: 400 'Las facturas se corrigen con una Nota de Crédito'", async (_n, tipo) => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      origen({ TipoComprobante: tipo }) as never,
    );

    await expect(crearDevolucion(params())).rejects.toMatchObject({
      message: "Las facturas se corrigen con una Nota de Crédito",
      statusCode: 400,
    });
    expect(acreditarEnTransaccion).not.toHaveBeenCalled();
  });

  it.each([
    ["nota de crédito", TIPO_COMPROBANTE_VENTA.NOTA_CREDITO],
    ["cobro de cuenta corriente", TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE],
    ["nota de débito", TIPO_COMPROBANTE_VENTA.NOTA_DEBITO],
    ["devolución", TIPO_COMPROBANTE_VENTA.DEVOLUCION],
    ["compra", 8],
  ])("%s: 400 'La devolución es solo para presupuestos y remitos de venta'", async (_n, tipo) => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      origen({ TipoComprobante: tipo }) as never,
    );

    await expect(crearDevolucion(params())).rejects.toMatchObject({
      message: "La devolución es solo para presupuestos y remitos de venta",
      statusCode: 400,
    });
    expect(acreditarEnTransaccion).not.toHaveBeenCalled();
  });

  it("presupuesto: toma el cliente de Comprobante_Presupuesto y llama al paso común como 'devolucion'", async () => {
    await crearDevolucion(params());

    const [, acreditacion] = vi.mocked(acreditarEnTransaccion).mock.calls[0];
    expect(acreditacion.tipo).toBe("devolucion");
    expect(acreditacion.cliente).toEqual({ id: 55n, persona: personaAna });
    expect(acreditacion.origen).toMatchObject({ Id: ORIGEN, DescontoStock: true });
  });

  it("remito de venta: toma el cliente de Comprobante_Remito", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      origen({
        TipoComprobante: TIPO_COMPROBANTE_VENTA.REMITO,
        Comprobante_Presupuesto: null,
        Comprobante_Remito: { ClienteId: 77n, Persona_Cliente: { Persona: { Nombre: "Luis", Apellido: "Gómez" } } },
      }) as never,
    );

    await crearDevolucion(params());

    expect(vi.mocked(acreditarEnTransaccion).mock.calls[0][1].cliente).toEqual({
      id: 77n,
      persona: { Nombre: "Luis", Apellido: "Gómez" },
    });
  });
});

describe("crearDevolucion: D10, la firma llega al paso común", () => {
  it("pasa la sucursal explícita, la forma y los renglones tal cual, sin leer nada del contexto", async () => {
    const p = params({ sucursalId: 9n, formaDevolucion: TIPO_PAGO.CUENTA_CORRIENTE });

    await crearDevolucion(p);

    expect(vi.mocked(acreditarEnTransaccion).mock.calls[0][0]).toBe(p);
  });

  it("devuelve el comprobante creado", async () => {
    expect(await crearDevolucion(params())).toEqual({ Id: 70n, Numero: 8 });
  });

  it("si el paso común falla, el error sale tal cual (R4: nada queda)", async () => {
    vi.mocked(acreditarEnTransaccion).mockRejectedValue(new Error("Stock o caja"));

    await expect(crearDevolucion(params())).rejects.toThrow("Stock o caja");
  });
});
