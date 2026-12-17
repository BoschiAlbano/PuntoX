/**
 * `crearNotaCredito()` (SPEC-COMP-003, T03): controles propios de la NC. Los casos de la
 * ruta (HTTP) están en `app/api/comprobantes/nota-credito/*.test.ts`; acá, el núcleo.
 *   - Solo facturas A/B/C del comercio (404 si no); no pendiente ni anulada.
 *   - Con ARCA habilitada, la factura tiene que estar autorizada.
 *   - Devuelve la nota y `arcaHabilitada` para que la ruta llame a ARCA después del commit.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { crearNotaCredito } from "./crearNotaCredito";
import { acreditarEnTransaccion } from "./acreditar";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({ default: { comprobante: { findFirst: vi.fn() } } }));
vi.mock("./acreditar", () => ({ acreditarEnTransaccion: vi.fn() }));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
}));

const TENANT = 1n;
const FACTURA = 99n;

const factura = (over: Record<string, unknown> = {}) => ({
  Id: FACTURA,
  TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
  SubTotal: 3000,
  Descuento: 300,
  DescontoStock: true,
  Comprobante_Factura: {
    ClienteId: 55n,
    Estado: 2,
    Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
  },
  FacturaElectronica: null,
  DetalleComprobante: [{ Id: 1n }],
  ...over,
});

const params = (over: Record<string, unknown> = {}) => ({
  tenantId: TENANT,
  usuarioId: 2n,
  empleadoId: 3n,
  sucursalId: 4n,
  comprobanteOrigenId: FACTURA,
  renglones: [{ detalleId: 1, cantidad: 1 }],
  formaDevolucion: TIPO_PAGO.EFECTIVO,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as never);
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
  vi.mocked(acreditarEnTransaccion).mockResolvedValue({ Id: 60n, Numero: 4 } as never);
});

describe("crearNotaCredito: la factura", () => {
  it("la busca por Id, de este comercio, no eliminada y solo de tipo 1, 2 o 3 (R6)", async () => {
    await crearNotaCredito(params());

    const { where, select } = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    };
    expect(where).toEqual({
      Id: FACTURA,
      TenantId: TENANT,
      EstaEliminado: false,
      TipoComprobante: { in: [1, 2, 3] },
    });
    expect(Object.keys(select)).toEqual(
      expect.arrayContaining(["TipoComprobante", "DescontoStock", "Comprobante_Factura"]),
    );
  });

  it("404 'Factura no encontrada' si no existe, es de otro comercio o no es una factura: sin transacción", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

    await expect(crearNotaCredito(params())).rejects.toMatchObject({
      message: "Factura no encontrada",
      statusCode: 404,
    });
    expect(acreditarEnTransaccion).not.toHaveBeenCalled();
  });

  it("404 si el registro no tiene su fila de factura", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ Comprobante_Factura: null }) as never,
    );

    await expect(crearNotaCredito(params())).rejects.toMatchObject({ statusCode: 404 });
  });

  it.each([
    [1, "pendiente de cobro"],
    [3, "anulada"],
  ])("estado %s: 400 (%s), sin transacción", async (estado, texto) => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: { ClienteId: 55n, Estado: estado, Persona_Cliente: null },
      }) as never,
    );

    await expect(crearNotaCredito(params())).rejects.toMatchObject({
      message: expect.stringContaining(texto),
      statusCode: 400,
    });
    expect(acreditarEnTransaccion).not.toHaveBeenCalled();
  });
});

describe("crearNotaCredito: ARCA", () => {
  it.each([null, { Estado: "PENDIENTE" }, { Estado: "RECHAZADO" }])(
    "habilitada y la factura no está autorizada (%j): 400, sin transacción",
    async (fe) => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({ FacturaElectronica: fe }) as never,
      );

      await expect(crearNotaCredito(params())).rejects.toMatchObject({
        message: "La factura no está autorizada por ARCA: no se le puede hacer una Nota de Crédito.",
        statusCode: 400,
      });
      expect(acreditarEnTransaccion).not.toHaveBeenCalled();
    },
  );

  it("habilitada y autorizada: crea y devuelve arcaHabilitada = true", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as never,
    );

    const res = await crearNotaCredito(params());

    expect(res).toEqual({ comprobante: { Id: 60n, Numero: 4 }, arcaHabilitada: true });
  });

  it("deshabilitada: no importa el estado de la factura electrónica; arcaHabilitada = false", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "RECHAZADO" } }) as never,
    );

    const res = await crearNotaCredito(params());

    expect(res.arcaHabilitada).toBe(false);
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledWith(TENANT);
  });
});

describe("crearNotaCredito: D10, la firma llega al paso común", () => {
  it("pasa los parámetros tal cual y el cliente de la factura, como 'nota-credito'", async () => {
    const p = params({ sucursalId: 9n });

    await crearNotaCredito(p);

    const [recibidos, acreditacion] = vi.mocked(acreditarEnTransaccion).mock.calls[0];
    expect(recibidos).toBe(p);
    expect(acreditacion.tipo).toBe("nota-credito");
    expect(acreditacion.cliente).toEqual({
      id: 55n,
      persona: { Nombre: "Ana", Apellido: "Pérez" },
    });
    expect(acreditacion.origen).toMatchObject({ Id: FACTURA, DescontoStock: true });
  });

  it("si el paso común falla, el error sale tal cual (R4: nada queda y no hay ARCA)", async () => {
    vi.mocked(acreditarEnTransaccion).mockRejectedValue(new Error("alConfirmar falló"));

    await expect(crearNotaCredito(params())).rejects.toThrow("alConfirmar falló");
  });
});
