/**
 * Tests de POST /api/facturacion/electronica/bulk-reprocesar.
 *
 * Cubre el gating de plan y, de SPEC-COR-001 (Tarea 2):
 * - A3: no se borra ninguna FE antes de `autorizarComprobante`; ante P2002 (u otra
 *   excepción) el ítem queda con error, no se borran FE de otros comprobantes y
 *   el lote sigue.
 * - A4: con FE PENDIENTE no se cambia fecha ni tipo.
 * - A5 / D8: sucursal del comprobante; si no tiene, la del header; si no hay, error.
 * - Tras `success:false`, una FE PENDIENTE no se borra; una RECHAZADA sí.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { planIncluyeAFIP } from "@/lib/planes/features";
import prisma from "@/DB/prisma";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/planes/features", () => ({
  planIncluyeAFIP: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/arca.service", () => ({
  getArcaConfig: vi.fn(),
  getUltimoComprobanteAutorizado: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findUnique: vi.fn(), update: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    facturaElectronica: {
      delete: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      aggregate: vi.fn(),
    },
    facturaElectronicaIva: { deleteMany: vi.fn() },
  },
}));

const db = prisma as any;

function crearReq(body: unknown) {
  return new NextRequest(
    "http://localhost:3000/api/facturacion/electronica/bulk-reprocesar",
    { method: "POST", body: JSON.stringify(body) },
  );
}

function comprobante(overrides: Record<string, unknown> = {}) {
  return {
    Id: 1n,
    TenantId: 1n,
    SucursalId: 5n,
    TipoComprobante: 3,
    Total: "100.00",
    FacturaElectronica: null,
    ...overrides,
  };
}

describe("POST /api/facturacion/electronica/bulk-reprocesar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 0,
    } as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    // Para el bloque final (FE sintética): se asume que ya tiene FE y no crea nada
    db.facturaElectronica.findUnique.mockResolvedValue({ Id: 99n });
  });

  it("retorna 403 cuando el plan no incluye Facturación Electrónica", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(false);

    const res = await POST(crearReq({ comprobantesIds: [1, 2] }));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error).toContain("no incluye Facturación Electrónica");
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
  });

  describe("A3: no se borra la FE antes de autorizarComprobante", () => {
    it("con una FE previa RECHAZADA, no borra nada antes de llamar a autorizarComprobante", async () => {
      db.comprobante.findUnique.mockResolvedValue(
        comprobante({
          FacturaElectronica: { Id: 10n, Estado: "RECHAZADO" },
        }),
      );
      const eventos: string[] = [];
      db.facturaElectronica.delete.mockImplementation(async () => {
        eventos.push("delete");
      });
      db.facturaElectronicaIva.deleteMany.mockImplementation(async () => {
        eventos.push("deleteMany");
      });
      vi.mocked(autorizarComprobante).mockImplementation(async () => {
        eventos.push("autorizar");
        return { success: true, cae: "123" } as any;
      });

      const res = await POST(crearReq({ comprobantesIds: [1] }));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.resumen).toEqual({ exitosos: 1, fallidos: 0, total: 1 });
      expect(eventos).toEqual(["autorizar"]);
      expect(db.facturaElectronica.delete).not.toHaveBeenCalled();
      expect(db.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
    });

    it("ante P2002: ítem con error de conflicto, no borra FE de otros comprobantes y sigue con el siguiente", async () => {
      db.comprobante.findUnique
        .mockResolvedValueOnce(
          comprobante({ Id: 1n, FacturaElectronica: { Id: 10n, Estado: "RECHAZADO" } }),
        )
        .mockResolvedValueOnce(comprobante({ Id: 2n }));
      vi.mocked(autorizarComprobante)
        .mockRejectedValueOnce(
          Object.assign(new Error("Unique constraint failed"), {
            code: "P2002",
          }),
        )
        .mockResolvedValueOnce({ success: true, cae: "999" } as any);

      const res = await POST(crearReq({ comprobantesIds: [1, 2] }));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.resumen).toEqual({ exitosos: 1, fallidos: 1, total: 2 });
      expect(data.resultados[0]).toMatchObject({ id: 1, status: "error" });
      expect(data.resultados[0].message).toContain(
        "Conflicto de número de comprobante",
      );
      expect(data.resultados[1]).toMatchObject({
        id: 2,
        status: "success",
        cae: "999",
      });
      expect(autorizarComprobante).toHaveBeenCalledTimes(2);
      expect(db.facturaElectronica.findMany).not.toHaveBeenCalled();
      expect(db.facturaElectronica.delete).not.toHaveBeenCalled();
      expect(db.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
    });

    it("ante otra excepción: ítem con 'Error inesperado', no borra y el lote sigue", async () => {
      db.comprobante.findUnique
        .mockResolvedValueOnce(comprobante({ Id: 1n }))
        .mockResolvedValueOnce(comprobante({ Id: 2n }));
      vi.mocked(autorizarComprobante)
        .mockRejectedValueOnce(new Error("timeout de red"))
        .mockResolvedValueOnce({ success: true, cae: "5" } as any);

      const res = await POST(crearReq({ comprobantesIds: [1, 2] }));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.resumen).toEqual({ exitosos: 1, fallidos: 1, total: 2 });
      expect(data.resultados[0].status).toBe("error");
      expect(data.resultados[0].message).toContain("timeout de red");
      expect(data.resultados[1].status).toBe("success");
      expect(db.facturaElectronica.findMany).not.toHaveBeenCalled();
      expect(db.facturaElectronica.delete).not.toHaveBeenCalled();
    });
  });

  describe("A4: FE PENDIENTE no admite cambiar fecha ni tipo", () => {
    const pendiente = () =>
      comprobante({ FacturaElectronica: { Id: 10n, Estado: "PENDIENTE" } });

    it("con fecha en el body: ítem con error, sin update ni autorizar", async () => {
      db.comprobante.findUnique.mockResolvedValue(pendiente());

      const res = await POST(
        crearReq({ comprobantesIds: [1], fecha: "2026-12-01" }),
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.resumen).toEqual({ exitosos: 0, fallidos: 1, total: 1 });
      expect(data.resultados[0]).toMatchObject({ id: 1, status: "error" });
      expect(data.resultados[0].message).toBe(
        "Tiene una autorización pendiente de verificar: reprocesalo primero sin cambiar fecha ni tipo",
      );
      expect(db.comprobante.update).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("con tipoComprobante en el body: ítem con error, sin update ni autorizar", async () => {
      db.comprobante.findUnique.mockResolvedValue(pendiente());

      const res = await POST(
        crearReq({ comprobantesIds: [1], tipoComprobante: 1 }),
      );
      const data = await res.json();

      expect(data.resultados[0].message).toContain(
        "Tiene una autorización pendiente de verificar",
      );
      expect(db.comprobante.update).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("sin fecha ni tipo: la FE PENDIENTE se reprocesa normalmente", async () => {
      db.comprobante.findUnique.mockResolvedValue(pendiente());
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "77",
      } as any);

      const res = await POST(crearReq({ comprobantesIds: [1] }));
      const data = await res.json();

      expect(data.resumen).toEqual({ exitosos: 1, fallidos: 0, total: 1 });
      expect(autorizarComprobante).toHaveBeenCalledTimes(1);
      expect(db.comprobante.update).not.toHaveBeenCalled();
    });

    it("el lote sigue: el ítem pendiente falla y otro sin FE con fecha sí se actualiza y autoriza", async () => {
      db.comprobante.findUnique
        .mockResolvedValueOnce(pendiente())
        .mockResolvedValueOnce(comprobante({ Id: 2n }));
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "88",
      } as any);

      const res = await POST(
        crearReq({ comprobantesIds: [1, 2], fecha: "2026-12-01" }),
      );
      const data = await res.json();

      expect(data.resumen).toEqual({ exitosos: 1, fallidos: 1, total: 2 });
      expect(db.comprobante.update).toHaveBeenCalledTimes(1);
      expect(db.comprobante.update).toHaveBeenCalledWith({
        where: { Id: 2n },
        data: { Fecha: new Date(Date.UTC(2026, 11, 1)) },
      });
      expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    });

    it("una FE RECHAZADA sí admite cambiar fecha", async () => {
      db.comprobante.findUnique.mockResolvedValue(
        comprobante({ FacturaElectronica: { Id: 10n, Estado: "RECHAZADO" } }),
      );
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "1",
      } as any);

      const res = await POST(
        crearReq({ comprobantesIds: [1], fecha: "2026-12-01" }),
      );
      const data = await res.json();

      expect(data.resumen.exitosos).toBe(1);
      expect(db.comprobante.update).toHaveBeenCalledTimes(1);
    });
  });

  describe("A5 / D8: sucursal del reproceso", () => {
    it("usa la sucursal del comprobante como tercer argumento", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        sucursalId: 9,
      } as any);
      db.comprobante.findUnique.mockResolvedValue(
        comprobante({ SucursalId: 5n }),
      );
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "1",
      } as any);

      await POST(crearReq({ comprobantesIds: [1] }));

      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 5n);
    });

    it("sin sucursal en el comprobante usa la del header", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        sucursalId: 9,
      } as any);
      db.comprobante.findUnique.mockResolvedValue(
        comprobante({ SucursalId: null }),
      );
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "1",
      } as any);

      await POST(crearReq({ comprobantesIds: [1] }));

      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 9n);
    });

    it.each([0, undefined])(
      "sin sucursal en el comprobante y header %s: 'Sin sucursal asignada' sin autorizar",
      async (header) => {
        vi.mocked(getAuthContext).mockResolvedValue({
          tenantId: 1,
          sucursalId: header,
        } as any);
        db.comprobante.findUnique.mockResolvedValue(
          comprobante({ SucursalId: null }),
        );

        const res = await POST(crearReq({ comprobantesIds: [1] }));
        const data = await res.json();

        expect(data.resumen).toEqual({ exitosos: 0, fallidos: 1, total: 1 });
        expect(data.resultados[0]).toMatchObject({
          id: 1,
          status: "error",
          message: "Sin sucursal asignada",
        });
        expect(autorizarComprobante).not.toHaveBeenCalled();
      },
    );
  });

  describe("resultado success:false con facturaElectronicaId", () => {
    const rechazoARCA = {
      success: false,
      errores: "Rechazado por ARCA",
      facturaElectronicaId: 55n,
    };

    it("FE PENDIENTE: no se borra (se verifica en el próximo reproceso)", async () => {
      db.comprobante.findUnique.mockResolvedValue(comprobante());
      vi.mocked(autorizarComprobante).mockResolvedValue(rechazoARCA as any);
      db.facturaElectronica.findUnique.mockResolvedValue({
        Estado: "PENDIENTE",
      });

      const res = await POST(crearReq({ comprobantesIds: [1] }));
      const data = await res.json();

      expect(data.resumen).toEqual({ exitosos: 0, fallidos: 1, total: 1 });
      expect(data.resultados[0].status).toBe("error");
      expect(db.facturaElectronica.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { Id: 55n } }),
      );
      expect(db.facturaElectronica.delete).not.toHaveBeenCalled();
      expect(db.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
    });

    it("FE RECHAZADA: se borra con sus IVA, como antes", async () => {
      db.comprobante.findUnique.mockResolvedValue(comprobante());
      vi.mocked(autorizarComprobante).mockResolvedValue(rechazoARCA as any);
      db.facturaElectronica.findUnique.mockResolvedValue({
        Estado: "RECHAZADO",
      });

      const res = await POST(crearReq({ comprobantesIds: [1] }));
      const data = await res.json();

      expect(data.resumen.fallidos).toBe(1);
      expect(db.facturaElectronicaIva.deleteMany).toHaveBeenCalledWith({
        where: { FacturaElectronicaId: 55n },
      });
      expect(db.facturaElectronica.delete).toHaveBeenCalledWith({
        where: { Id: 55n },
      });
    });
  });
});
