/**
 * Tests unitarios para isFacturacionElectronicaHabilitada
 * (lib/services/facturacion.service): combina configuración AFIP del tenant
 * con el gating de plan (src/lib/planes/features.ts).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "./facturacion.service";
import {
  getArcaConfig,
  getPuntoVentaSucursal,
  getUltimoComprobanteAutorizado,
  autorizarVoucher,
} from "./arca.service";

vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    tenant: { findUnique: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    facturaElectronica: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));
vi.mock("./arca.service", () => ({
  getArcaConfig: vi.fn(),
  getPuntoVentaSucursal: vi.fn(),
  getUltimoComprobanteAutorizado: vi.fn(),
  autorizarVoucher: vi.fn(),
  getVoucherInfo: vi.fn(),
}));

const configCompleta = {
  AfipHabilitado: true,
  AfipCertificado: "cert",
  AfipClavePrivada: "key",
};

describe("isFacturacionElectronicaHabilitada", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna true cuando el plan incluye AFIP y la configuración está completa", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configCompleta as any,
    );
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"incluyeAFIP":true}' },
    } as any);

    await expect(isFacturacionElectronicaHabilitada(1n)).resolves.toBe(true);
  });

  it("retorna false cuando el plan NO incluye AFIP, aunque la configuración esté completa", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configCompleta as any,
    );
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"incluyeAFIP":false}' },
    } as any);

    await expect(isFacturacionElectronicaHabilitada(1n)).resolves.toBe(false);
  });

  it("retorna false cuando el plan incluye AFIP pero falta configuración/certificados", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      AfipHabilitado: false,
      AfipCertificado: null,
      AfipClavePrivada: null,
    } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"incluyeAFIP":true}' },
    } as any);

    await expect(isFacturacionElectronicaHabilitada(1n)).resolves.toBe(false);
  });
});

describe("autorizarComprobante — Nota de Crédito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456789,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
  });

  const baseComprobanteNC = {
    Id: 5n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: 6, // NOTA_CREDITO
    Numero: 1,
    Fecha: new Date("2026-01-01"),
    SubTotal: 100,
    Descuento: 0,
    Total: 100,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: null,
    DetalleComprobante: [],
  };

  it("retorna error si la Nota de Crédito no tiene factura asociada registrada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...baseComprobanteNC,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
    } as any);

    const result = await autorizarComprobante(5n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("no tiene una factura asociada");
  });

  it("retorna error si la factura asociada no fue autorizada por AFIP", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...baseComprobanteNC,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        ComprobanteId: 3n,
        Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
          TipoComprobante: 2, // FACTURA_B
          Comprobante_Factura: null,
          FacturaElectronica: { Estado: "PENDIENTE" },
        },
      },
    } as any);

    const result = await autorizarComprobante(5n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("no fue autorizada por AFIP");
  });
});

describe("autorizarComprobante — Nota de Débito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456789,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(3);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 70n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
      Id: 70n,
      CbteNumero: 5,
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({
      Resultado: "A",
      CAE: "75123456789012",
      CAEFchVto: "20261210",
    } as any);
  });

  /** ND con un renglón sin artículo (el concepto) al 21%. */
  const notaDebito = (facturaAsociada: unknown) => ({
    Id: 8n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: 10, // NOTA_DEBITO
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 1210,
    Descuento: 0,
    Total: 1210,
    Iva21: 210,
    Iva105: 0,
    Comprobante_Factura: null,
    Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
    Comprobante_NotaDebito: facturaAsociada
      ? { ComprobanteId: 3n, FacturaAsociada: facturaAsociada }
      : null,
    DetalleComprobante: [
      { Cantidad: 1, Precio: 1210, SubTotal: 1210, Iva: 21, Articulo: null },
    ],
  });

  it("retorna error si no tiene factura asociada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(notaDebito(null) as any);
    const result = await autorizarComprobante(8n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("Nota de Débito no tiene una factura asociada");
  });

  it("retorna error si la factura asociada no está autorizada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      notaDebito({
        TipoComprobante: 2,
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "RECHAZADO", PuntoVenta: 3, CbteNumero: 12 },
      }) as any,
    );
    const result = await autorizarComprobante(8n, 1n, 1n);
    expect(result.success).toBe(false);
    expect(result.errores).toContain("no fue autorizada por AFIP");
    expect(autorizarVoucher).not.toHaveBeenCalled();
  });

  it("envía una ND B (7) asociada a la Factura B, con el IVA del concepto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      notaDebito({
        TipoComprobante: 2, // FACTURA_B
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 12 },
      }) as any,
    );

    const result = await autorizarComprobante(8n, 1n, 1n);

    expect(result.success).toBe(true);
    expect(getUltimoComprobanteAutorizado).toHaveBeenCalledWith(expect.anything(), 3, 7);
    const voucher = vi.mocked(autorizarVoucher).mock.calls[0][1];
    expect(voucher).toMatchObject({
      CbteTipo: 7,
      CbteDesde: 5,
      ImpTotal: 1210,
      ImpNeto: 1000,
      ImpIVA: 210,
      Iva: [{ Id: 5, BaseImp: 1000, Importe: 210 }],
      CbtesAsoc: [{ Tipo: 6, PtoVta: 3, Nro: 12, Cuit: "20123456789" }],
    });
  });

  it("una ND C (12) no discrimina IVA", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...notaDebito({
        TipoComprobante: 3, // FACTURA_C
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 40 },
      }),
      Iva21: 0,
      DetalleComprobante: [
        { Cantidad: 1, Precio: 1210, SubTotal: 1210, Iva: 0, Articulo: null },
      ],
    } as any);

    await autorizarComprobante(8n, 1n, 1n);

    const voucher = vi.mocked(autorizarVoucher).mock.calls[0][1];
    expect(voucher).toMatchObject({
      CbteTipo: 12,
      ImpNeto: 1210,
      ImpIVA: 0,
      CbtesAsoc: [{ Tipo: 11, PtoVta: 3, Nro: 40 }],
    });
    expect(voucher.Iva).toBeUndefined();
  });
});

describe("autorizarComprobante — descuento del comprobante y CUIT", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456786,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(0);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({ Resultado: "A", CAE: "1" } as any);
  });

  const renglon = (subtotal: number, porcentaje: number) => ({
    Cantidad: 1,
    Precio: subtotal,
    SubTotal: subtotal,
    Iva: porcentaje,
    Articulo: { Iva: { Porcentaje: porcentaje } },
  });

  const factura = (
    tipo: number,
    total: number,
    detalles: unknown[],
    dni: string | null = "20123456786",
    condicion = "Responsable Inscripto",
  ) => ({
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: tipo,
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 0,
    Descuento: 0,
    Total: total,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: {
      ClienteId: 5n,
      Persona_Cliente: {
        CondicionIvaId: 1n,
        CondicionIva: { Descripcion: condicion },
        Persona: { Dni: dni },
      },
    },
    DetalleComprobante: detalles,
  });

  const enviado = () => vi.mocked(autorizarVoucher).mock.calls[0][1];
  const centavos = (v: number) => Math.round(v * 100);

  it("aplica el descuento: neto + IVA es igual al total", async () => {
    // $1210 + $1105 con 10% de descuento
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(1, 2083.5, [renglon(1210, 21), renglon(1105, 10.5)]) as any,
    );
    await autorizarComprobante(1n, 1n, 1n);
    expect(enviado()).toMatchObject({
      ImpTotal: 2083.5,
      ImpNeto: 1800,
      ImpIVA: 283.5,
      Iva: [
        { Id: 5, BaseImp: 900, Importe: 189 },
        { Id: 4, BaseImp: 900, Importe: 94.5 },
      ],
    });
  });

  it("con importes que redondean, la suma sigue cerrando al centavo", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(
        2,
        90.01,
        [renglon(33.33, 21), renglon(33.33, 10.5), renglon(33.35, 21)],
        null,
        "Consumidor Final",
      ) as any,
    );
    await autorizarComprobante(1n, 1n, 1n);
    const v = enviado();
    expect(centavos(v.ImpNeto) + centavos(v.ImpIVA)).toBe(centavos(90.01));
  });

  it("un comprobante A sin CUIT no se envía", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(1, 1210, [renglon(1210, 21)], "12345678") as any,
    );
    const r = await autorizarComprobante(1n, 1n, 1n);
    expect(r.success).toBe(false);
    expect(r.errores).toContain("requieren el CUIT");
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(prisma.facturaElectronica.create).not.toHaveBeenCalled();
  });

  describe("condición IVA del receptor (RG 5616) y letra (RG 5003)", () => {
    it("informa a ARCA los códigos de su tabla: RI 1, monotributo 6, consumidor final 5, exento 4", async () => {
      const casos: [number, string, string | null, number][] = [
        [1, "Responsable Inscripto", "20123456786", 1],
        [1, "Monotributista", "20123456786", 6],
        [2, "Consumidor Final", null, 5],
        [2, "Exento", "20123456786", 4],
      ];
      for (const [tipo, condicion, dni, esperado] of casos) {
        vi.mocked(autorizarVoucher).mockClear();
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          factura(tipo, 1210, [renglon(1210, 21)], dni, condicion) as any,
        );
        const r = await autorizarComprobante(1n, 1n, 1n);
        expect(r.success, condicion).toBe(true);
        expect(enviado().CondicionIVAReceptorId, condicion).toBe(esperado);
      }
    });

    it("una Factura A a un monotributista se envía (RG 5003)", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(1, 1210, [renglon(1210, 21)], "20123456786", "Monotributista") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(true);
      expect(enviado()).toMatchObject({ CbteTipo: 1, DocTipo: 80 });
    });

    it("una Factura B a un monotributista no se envía y explica que corresponde la A", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(2, 1210, [renglon(1210, 21)], "20123456786", "Monotributista") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(false);
      expect(r.errores).toContain("monotributista le corresponde un comprobante A");
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("una Factura A a un consumidor final no se envía", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(1, 1210, [renglon(1210, 21)], "20123456786", "Consumidor Final") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(false);
      expect(r.errores).toContain("solo para clientes Responsables Inscriptos o monotributistas");
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("una Factura C admite cualquier condición del receptor", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura(3, 1210, [renglon(1210, 0)], "20123456786", "Responsable Inscripto") as any,
      );
      const r = await autorizarComprobante(1n, 1n, 1n);
      expect(r.success).toBe(true);
    });
  });
});
