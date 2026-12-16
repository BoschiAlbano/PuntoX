/**
 * La factura del pedido para el detalle del proveedor y de la tienda (SPEC-PROV-006, D10).
 * Los links se mockean: acá solo se lee, nunca se crea uno.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { obtenerEnlaceVigente } from "@/lib/comprobantes/enlaces";
import { linkDeLaFactura, numeroDeLaFactura, tipoDeLaFactura } from "./facturaDelPedido";

vi.mock("@/lib/comprobantes/enlaces", () => ({ obtenerEnlaceVigente: vi.fn() }));

const ENLACE = {
  Id: 1n,
  Token: "abcdefghijklmnopqrstuv",
  FechaCreacion: new Date(),
  Accesos: 0,
  UltimoAcceso: null,
};

beforeEach(() => vi.resetAllMocks());

describe("numeroDeLaFactura", () => {
  it("con CAE usa el punto de venta y el número de ARCA", () => {
    expect(
      numeroDeLaFactura({
        Numero: 25,
        FacturaElectronica: { Estado: "AUTORIZADO", CAE: "7412", PuntoVenta: 1, CbteNumero: 123 },
      }),
    ).toBe("0001-00000123");
  });

  it("sin registro de ARCA (presupuesto, remito, comercio sin ARCA) usa el número interno", () => {
    expect(numeroDeLaFactura({ Numero: 25, FacturaElectronica: null })).toBe("00000025");
  });

  it.each([
    ["rechazada", { Estado: "RECHAZADO", CAE: null, PuntoVenta: 1, CbteNumero: null }],
    ["pendiente", { Estado: "PENDIENTE", CAE: null, PuntoVenta: 1, CbteNumero: 40 }],
    ["autorizada sin CAE guardado", { Estado: "AUTORIZADO", CAE: null, PuntoVenta: 1, CbteNumero: 40 }],
    ["autorizada sin número", { Estado: "AUTORIZADO", CAE: "7412", PuntoVenta: 1, CbteNumero: null }],
  ])("factura electrónica %s: número interno", (_nombre, fe) => {
    expect(numeroDeLaFactura({ Numero: 25, FacturaElectronica: fe })).toBe("00000025");
  });
});

describe("tipoDeLaFactura", () => {
  it.each([
    [1, "Factura A"],
    [2, "Factura B"],
    [3, "Factura C"],
    [4, "Presupuesto"],
    [5, "Remito"],
    [999, "Comprobante"],
  ])("tipo %s", (tipo, texto) => {
    expect(tipoDeLaFactura({ TipoComprobante: tipo })).toBe(texto);
  });
});

describe("linkDeLaFactura", () => {
  it("arma la URL pública con el origen pedido", async () => {
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(ENLACE);
    const link = await linkDeLaFactura({ Id: 8n, EstaEliminado: false }, 7n, "https://app.puntox.com.ar/");
    expect(link).toBe("https://app.puntox.com.ar/c/abcdefghijklmnopqrstuv");
    expect(obtenerEnlaceVigente).toHaveBeenCalledWith(8n, 7n);
  });

  it("sin link vigente devuelve null (no crea ninguno)", async () => {
    vi.mocked(obtenerEnlaceVigente).mockResolvedValue(null);
    expect(await linkDeLaFactura({ Id: 8n, EstaEliminado: false }, 7n, "https://x.com")).toBeNull();
  });

  it("un comprobante dado de baja no tiene link ni consulta nada", async () => {
    expect(await linkDeLaFactura({ Id: 8n, EstaEliminado: true }, 7n, "https://x.com")).toBeNull();
    expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
  });
});
