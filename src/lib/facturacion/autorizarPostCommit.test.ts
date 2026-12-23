/**
 * Tests de la autorización post-commit (SPEC-FISC-003 T11): nunca lanza, y ante una
 * excepción informa el estado real de la factura electrónica.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import prisma from "@/DB/prisma";
import { autorizarComprobante } from "@/lib/services/facturacion.service";
import { autorizarPostCommit } from "./autorizarPostCommit";

vi.mock("@/DB/prisma", () => ({
  default: { facturaElectronica: { findFirst: vi.fn() } },
}));
vi.mock("@/lib/services/facturacion.service", () => ({ autorizarComprobante: vi.fn() }));

const params = {
  comprobanteId: 10n,
  tenantId: 1n,
  sucursalId: 4n,
  operacion: "venta" as const,
  usuarioId: 2n,
};

let spyError: ReturnType<typeof vi.spyOn>;
let spyWarn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  spyError = vi.spyOn(console, "error").mockImplementation(() => {});
  spyWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  spyError.mockRestore();
  spyWarn.mockRestore();
});

describe("autorizarPostCommit", () => {
  it("pasa el origen y el usuario al intento y devuelve el resultado crudo", async () => {
    const resultado = { success: true, cae: "1", cbteNumero: 5, estadoVisible: "Sí" };
    vi.mocked(autorizarComprobante).mockResolvedValue(resultado as never);

    const r = await autorizarPostCommit(params);

    expect(autorizarComprobante).toHaveBeenCalledWith(10n, 1n, 4n, {
      procesoOrigen: "VENTA",
      usuarioId: 2n,
    });
    expect(r.resultado).toBe(resultado);
    expect(r.fiscal.estadoVisible).toBe("Sí");
    expect(prisma.facturaElectronica.findFirst).not.toHaveBeenCalled();
  });

  it("una excepción con la factura ya autorizada en la base informa `Sí` con su CAE", async () => {
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("falló al guardar"));
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue({
      Estado: "AUTORIZADO",
      EstadoTecnico: "AUTORIZADO",
      CAE: "7000",
      CAEFchVto: new Date("2026-12-21T00:00:00Z"),
      CbteNumero: 3,
      IntentoVigenteId: 9n,
    } as never);

    const r = await autorizarPostCommit(params);

    expect(r.resultado).toBeNull();
    expect(r.fiscal).toMatchObject({ estadoVisible: "Sí", cae: "7000", cbteNumero: 3, intentoId: 9 });
    expect(r.compat.arcaStatus).toBe("AUTORIZADO");
  });

  it("una excepción con una solicitud en curso sin dueño (SOLICITANDO) es `Por verificar`", async () => {
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("boom"));
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue({
      Estado: "PENDIENTE",
      EstadoTecnico: "SOLICITANDO",
      CAE: null,
      CAEFchVto: null,
      CbteNumero: 3,
      IntentoVigenteId: 9n,
    } as never);

    const r = await autorizarPostCommit(params);

    expect(r.fiscal.estadoVisible).toBe("Por verificar");
    expect(r.compat.arcaStatus).toBe("PENDIENTE");
  });

  it("una excepción con un rechazo confirmado ya guardado informa `Rechazada`", async () => {
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("boom"));
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue({
      Estado: "RECHAZADO",
      EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO",
      CAE: null,
      CAEFchVto: null,
      CbteNumero: null,
      IntentoVigenteId: null,
    } as never);

    expect((await autorizarPostCommit(params)).fiscal.estadoVisible).toBe("Rechazada");
  });

  it("filtra por comercio al releer y no lanza si la lectura también falla", async () => {
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("boom"));
    vi.mocked(prisma.facturaElectronica.findFirst).mockRejectedValue(new Error("base caída"));

    const r = await autorizarPostCommit(params);

    expect(r.fiscal.estadoVisible).toBe("Por verificar");
    expect(vi.mocked(prisma.facturaElectronica.findFirst).mock.calls[0][0]).toMatchObject({
      where: { ComprobanteId: 10n, TenantId: 1n },
    });
  });
});
