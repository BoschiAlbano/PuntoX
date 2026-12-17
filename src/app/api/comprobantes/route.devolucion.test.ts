/**
 * Tests de GET /api/comprobantes?id=&detalle=true para la devolución
 * (SPEC-COMP-003, PD6): un presupuesto o remito trae sus devoluciones y lo que
 * queda por devolver de cada renglón; una devolución trae su origen; las
 * facturas siguen igual.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { comprobante: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  datosImpresionDeComprobanteONulo: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn().mockResolvedValue(false),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/ventas/crearVenta", () => ({ crearVenta: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({ consultarSesionCaja: vi.fn() }));

// `src/DB/prisma.ts` (mockeado acá) es quien serializa los BigInt como número
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
  return Number(this);
};

const TENANT = 7;
const PRESUPUESTO = 4;
const REMITO = 5;
const FACTURA_B = 2;
const DEVOLUCION = 11;

/** Un renglón tal como lo devuelve Prisma con `DetalleComprobante: true`. */
const renglon = (id: number, articuloId: number, cantidad: number, precio: number) => ({
  Id: BigInt(id),
  ArticuloId: BigInt(articuloId),
  Codigo: `A${articuloId}`,
  Descripcion: `Artículo ${articuloId}`,
  Cantidad: String(cantidad),
  Precio: String(precio),
  SubTotal: String(cantidad * precio),
  Iva: "21.00",
  Costo: String(cantidad * precio * 0.6),
});

/** Una devolución ya emitida, con las cantidades de sus renglones. */
const devolucionDe = (
  id: number,
  numero: number,
  total: number,
  renglones: Array<{ articuloId: number; cantidad: number }>,
) => ({
  Comprobante_Comprobante_Devolucion_IdToComprobante: {
    Id: BigInt(id),
    Numero: numero,
    Total: String(total),
    Fecha: new Date("2026-12-10T15:00:00.000Z"),
    DetalleComprobante: renglones.map((r) => ({
      ArticuloId: BigInt(r.articuloId),
      Cantidad: String(r.cantidad),
    })),
  },
});

const personaCliente = (nombre: string, apellido: string) => ({
  ActivarCtaCte: false,
  Persona: { Nombre: nombre, Apellido: apellido },
});

const base = (extra: Record<string, unknown> = {}) => ({
  Id: BigInt(55),
  TenantId: BigInt(TENANT),
  SucursalId: BigInt(2),
  Numero: 120,
  TipoComprobante: PRESUPUESTO,
  Total: "500.00",
  Fecha: new Date("2026-12-01T12:00:00Z"),
  Comprobante_Factura: null,
  Comprobante_CuentaCorriente: null,
  DetalleComprobante: [],
  ...extra,
});

const pedir = (query = "id=55&detalle=true") =>
  GET(new NextRequest(`http://localhost:3000/api/comprobantes?${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    user: { id: "auth-1" },
    tenantId: TENANT,
    usuarioId: 3,
    sucursalId: 2,
    isAdministrador: false,
    isSuperAdmin: false,
  } as never);
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ accesoSucursal: true } as never);
  vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null);
});

function cargar(comprobante: unknown) {
  vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobante as never);
}

describe("GET /api/comprobantes?id= — presupuesto o remito con devoluciones", () => {
  it.each([PRESUPUESTO, REMITO])(
    "tipo %i: trae sus devoluciones y lo disponible por renglón (por artículo, como la NC)",
    async (tipo) => {
      cargar(
        base({
          TipoComprobante: tipo,
          DetalleComprobante: [renglon(1, 10, 5, 100), renglon(2, 20, 2, 50)],
          Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante: [
            devolucionDe(70, 3, 200, [{ articuloId: 10, cantidad: 2 }]),
            devolucionDe(71, 4, 50, [{ articuloId: 10, cantidad: 1 }]),
          ],
        }),
      );

      const data = await (await pedir()).json();

      expect(data.devoluciones).toEqual([
        { id: 70, numero: 3, total: 200, fecha: "2026-12-10T15:00:00.000Z" },
        { id: 71, numero: 4, total: 50, fecha: "2026-12-10T15:00:00.000Z" },
      ]);
      // Del artículo 10 se devolvieron 3 de 5; del 20, nada
      expect(data.disponibleDevolucion).toEqual({ "1": 2, "2": 2 });
      // Las NC no se mezclan con las devoluciones
      expect(data.notasCredito).toEqual([]);
      expect(data.disponibleNotaCredito).toEqual({});
      expect(data.origenDevolucion).toBeNull();
    },
  );

  it("sin devoluciones, todo el renglón está disponible", async () => {
    cargar(base({ DetalleComprobante: [renglon(1, 10, 5, 100)] }));

    const data = await (await pedir()).json();

    expect(data.devoluciones).toEqual([]);
    expect(data.disponibleDevolucion).toEqual({ "1": 5 });
  });

  it("lo devuelto se reparte entre renglones del mismo artículo, empezando por el más caro", async () => {
    cargar(
      base({
        DetalleComprobante: [renglon(1, 10, 3, 100), renglon(2, 10, 2, 120)],
        Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante: [
          devolucionDe(70, 3, 240, [{ articuloId: 10, cantidad: 2 }]),
        ],
      }),
    );

    const data = await (await pedir()).json();

    expect(data.disponibleDevolucion).toEqual({ "1": 3, "2": 0 });
  });

  it("pide las devoluciones no eliminadas, con las cantidades de sus renglones", async () => {
    cargar(base());

    await pedir();

    const include = (vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any).include;
    const devoluciones =
      include.Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante;
    expect(devoluciones.where).toEqual({
      Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false },
    });
    expect(
      devoluciones.select.Comprobante_Comprobante_Devolucion_IdToComprobante.select
        .DetalleComprobante,
    ).toEqual({
      where: { EstaEliminado: false },
      select: { ArticuloId: true, Cantidad: true },
    });
  });

  it("trae el cliente del presupuesto o remito", async () => {
    cargar(
      base({ Comprobante_Presupuesto: { Persona_Cliente: personaCliente("Marta", "Gómez") } }),
    );

    const data = await (await pedir()).json();

    expect(data.cliente).toMatchObject({ Nombre: "Marta", Apellido: "Gómez" });
  });
});

describe("GET /api/comprobantes?id= — devolución", () => {
  it("trae su origen (id, tipo y número) y el cliente de ese origen", async () => {
    cargar(
      base({
        Id: BigInt(70),
        TipoComprobante: DEVOLUCION,
        Numero: 3,
        Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
          Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
            Id: BigInt(55),
            Numero: 120,
            TipoComprobante: REMITO,
            Comprobante_Presupuesto: null,
            Comprobante_Remito: { Persona_Cliente: personaCliente("Lucía", "Torres") },
          },
        },
      }),
    );

    const data = await (await pedir("id=70&detalle=true")).json();

    expect(data.origenDevolucion).toEqual({ id: 55, tipoComprobante: REMITO, numero: 120 });
    expect(data.cliente).toMatchObject({ Nombre: "Lucía", Apellido: "Torres" });
    // Una devolución no se vuelve a devolver
    expect(data.disponibleDevolucion).toEqual({});
    expect(data.devoluciones).toEqual([]);
  });

  it("pide el origen con su cliente, filtrando el comprobante por comercio", async () => {
    cargar(base({ TipoComprobante: DEVOLUCION }));

    await pedir("id=70&detalle=true");

    const arg = vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any;
    expect(arg.where).toEqual({ Id: BigInt(70), TenantId: BigInt(TENANT) });
    const origen =
      arg.include.Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante.include
        .Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante.select;
    expect(origen).toMatchObject({ Id: true, Numero: true, TipoComprobante: true });
    expect(origen.Comprobante_Presupuesto).toBeDefined();
    expect(origen.Comprobante_Remito).toBeDefined();
  });
});

describe("GET /api/comprobantes?id= — facturas sin cambios", () => {
  it("una factura no tiene devoluciones ni origen y conserva sus notas de crédito", async () => {
    cargar(
      base({
        TipoComprobante: FACTURA_B,
        Comprobante_Factura: { Persona_Cliente: personaCliente("Pedro", "Ruiz") },
        DetalleComprobante: [renglon(1, 10, 5, 100)],
        Comprobante_NotaCredito_Comprobante_NotaCredito_ComprobanteIdToComprobante: [
          {
            Comprobante_Comprobante_NotaCredito_IdToComprobante: {
              Id: BigInt(80),
              Numero: 9,
              Total: "100.00",
              DetalleComprobante: [{ ArticuloId: BigInt(10), Cantidad: "1" }],
            },
          },
        ],
      }),
    );

    const data = await (await pedir()).json();

    expect(data.notasCredito).toEqual([{ id: 80, numero: 9, total: 100 }]);
    expect(data.disponibleNotaCredito).toEqual({ "1": 4 });
    expect(data.devoluciones).toEqual([]);
    expect(data.disponibleDevolucion).toEqual({});
    expect(data.origenDevolucion).toBeNull();
    expect(data.cliente).toMatchObject({ Nombre: "Pedro", Apellido: "Ruiz" });
  });
});

describe("GET /api/comprobantes?id= — multi-tenant", () => {
  it("de otro comercio responde 404", async () => {
    cargar(null);

    const res = await pedir();

    expect(res.status).toBe(404);
    const arg = vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any;
    expect(arg.where.TenantId).toBe(BigInt(TENANT));
  });
});
