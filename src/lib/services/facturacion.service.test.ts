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
  getVoucherInfo,
} from "./arca.service";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";
import { armarUrlQrArca } from "@/lib/comprobantes/qrArca";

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
      delete: vi.fn(),
    },
    facturaElectronicaIva: { deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue({}),
}));

vi.mock("./arca.service", () => ({
  getArcaConfig: vi.fn(),
  getPuntoVentaSucursal: vi.fn(),
  getUltimoComprobanteAutorizado: vi.fn(),
  autorizarVoucher: vi.fn(),
  getVoucherInfo: vi.fn(),
  interpretarErrorArca: vi.fn((mensaje: string) => mensaje),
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

  it.each([
    // 22:30 en Argentina (01:30 UTC del día siguiente): sigue siendo el mismo día
    ["2026-12-02T01:30:00.000Z", "20261201"],
    // Mediodía de Argentina (como guarda el PATCH)
    ["2026-12-01T15:00:00.000Z", "20261201"],
    // 00:00 UTC todavía es el día anterior en Argentina
    ["2026-12-02T00:00:00.000Z", "20261201"],
    // 03:00 UTC ya es medianoche de Argentina: día nuevo
    ["2026-12-02T03:00:00.000Z", "20261202"],
  ])("informa a ARCA el día en hora Argentina: %s -> CbteFch %s (E11)", async (fecha, esperado) => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...notaDebito({
        TipoComprobante: 2,
        Comprobante_Factura: null,
        FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 12 },
      }),
      Fecha: new Date(fecha),
    } as any);

    await autorizarComprobante(8n, 1n, 1n);

    expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteFch).toBe(esperado);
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

describe("autorizarComprobante — foto de impresión al autorizar (SPEC-COMP-001 R2, R3, R9)", () => {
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
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
      Id: 1n,
      CbteNumero: 1,
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({
      Resultado: "A",
      CAE: "75123456789012",
      CAEFchVto: "20261210",
    } as any);
    vi.mocked(tomarFotoComprobante).mockResolvedValue({} as any);
  });

  const renglon = {
    Cantidad: 1,
    Precio: 1210,
    SubTotal: 1210,
    Iva: 21,
    Articulo: { Iva: { Porcentaje: 21 } },
  };

  const factura = (
    tipo: number,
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
    Total: 1210,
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
    DetalleComprobante: [renglon],
  });

  /** Índice (en las llamadas a update) de la que guarda el CAE como AUTORIZADO. */
  const ordenGuardadoCae = () => {
    const mock = vi.mocked(prisma.facturaElectronica.update).mock;
    const i = mock.calls.findIndex(
      ([args]) => (args as any).data?.Estado === "AUTORIZADO",
    );
    expect(i, "no se guardó el CAE como AUTORIZADO").toBeGreaterThanOrEqual(0);
    return mock.invocationCallOrder[i];
  };

  it("R2: si ARCA aprueba, retoma la foto una vez, con el prisma global, el comprobante y el tenant, después de guardar el CAE", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(true);
    expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
    expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, 1n, 1n);
    expect(vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0]).toBeGreaterThan(
      ordenGuardadoCae(),
    );
  });

  it("R2: usa el Id del comprobante y el tenant que recibe, no valores fijos", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...factura(1),
      Id: 77n,
      TenantId: 9n,
    } as any);

    await autorizarComprobante(77n, 9n, 1n);

    expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, 77n, 9n);
  });

  it("R2: el camino del CAE recuperado (falso negativo) también retoma la foto, después de guardar el CAE", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({
      Id: 1n,
      Estado: "PENDIENTE",
      CbteNumero: 4,
      CAE: null,
      DocTipo: 99,
      DocNro: "0",
    } as any);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(getVoucherInfo).mockResolvedValue({
      ResultGet: { ImpTotal: 1210, DocTipo: 99, DocNro: 0, CodAutorizacion: "75999999999999", FchVto: "20261210" },
    } as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(true);
    expect(r.observaciones).toContain("CAE Recuperado");
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
    expect(tomarFotoComprobante).toHaveBeenCalledWith(prisma, 1n, 1n);
    expect(vi.mocked(tomarFotoComprobante).mock.invocationCallOrder[0]).toBeGreaterThan(
      ordenGuardadoCae(),
    );
  });

  it("R2: el falso negativo cuyo total no coincide con ARCA no recupera el CAE ni retoma la foto antes de reenviar", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({
      Id: 1n,
      Estado: "PENDIENTE",
      CbteNumero: 4,
      CAE: null,
    } as any);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(getVoucherInfo).mockResolvedValue({
      ResultGet: { ImpTotal: 999, CodAutorizacion: "75999999999999", FchVto: "20261210" },
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({
      Resultado: "R",
      Errores: "rechazado",
    } as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("si ARCA rechaza el comprobante, no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({
      Resultado: "R",
      Errores: "Error 10015: documento inválido",
    } as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(prisma.facturaElectronica.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ Estado: "RECHAZADO" }) }),
    );
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("si falla la conexión con ARCA, no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("timeout"));

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("R3: un comprobante que ya tenía CAE devuelve éxito y no retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({
      Id: 30n,
      Estado: "AUTORIZADO",
      CAE: "75000000000001",
      CAEFchVto: new Date("2026-12-10T00:00:00Z"),
      CbteNumero: 12,
    } as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r).toMatchObject({
      success: true,
      cae: "75000000000001",
      cbteNumero: 12,
      facturaElectronicaId: 30n,
    });
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("R9: si la foto falla, devuelve el mismo éxito con CAE, no lanza y registra el error con el Id del comprobante", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...factura(1),
      Id: 4321n,
    } as any);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(tomarFotoComprobante).mockRejectedValueOnce(new Error("la base se cayó"));

    try {
      const r = await autorizarComprobante(4321n, 1n, 1n);

      expect(r).toMatchObject({
        success: true,
        cae: "75123456789012",
        caeFchVto: "20261210",
        cbteNumero: 1,
        resultado: "A",
        facturaElectronicaId: 1n,
      });
      expect(tomarFotoComprobante).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledTimes(1);
      const [mensaje, error] = consoleError.mock.calls[0];
      expect(String(mensaje)).toContain("4321");
      expect((error as Error).message).toBe("la base se cayó");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("R9: si la foto falla en el camino del CAE recuperado, el éxito se mantiene y no se revierte el CAE", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(1) as any);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({
      Id: 1n,
      Estado: "PENDIENTE",
      CbteNumero: 4,
      CAE: null,
      DocTipo: 99,
      DocNro: "0",
    } as any);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(getVoucherInfo).mockResolvedValue({
      ResultGet: { ImpTotal: 1210, DocTipo: 99, DocNro: 0, CodAutorizacion: "75999999999999", FchVto: "20261210" },
    } as any);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(tomarFotoComprobante).mockRejectedValueOnce(new Error("falló"));

    try {
      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r).toMatchObject({ success: true, cae: "75999999999999" });
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(String(consoleError.mock.calls[0][0])).toContain("1");
      expect(prisma.facturaElectronica.update).toHaveBeenCalledTimes(1);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("una letra que no corresponde al cliente no llega a ARCA ni retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(2, "20123456786", "Monotributista") as any,
    );

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("un comprobante A sin CUIT no llega a ARCA ni retoma la foto", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(1, "12345678") as any,
    );

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(false);
    expect(r.errores).toContain("requieren el CUIT");
    expect(autorizarVoucher).not.toHaveBeenCalled();
    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });

  it("sin configuración ARCA, sin punto de venta o sin comprobante no retoma la foto", async () => {
    vi.mocked(getArcaConfig).mockResolvedValueOnce(null as any);
    expect((await autorizarComprobante(1n, 1n, 1n)).success).toBe(false);

    vi.mocked(getPuntoVentaSucursal).mockResolvedValueOnce(null as any);
    expect((await autorizarComprobante(1n, 1n, 1n)).success).toBe(false);

    vi.mocked(prisma.comprobante.findFirst).mockResolvedValueOnce(null);
    expect((await autorizarComprobante(1n, 1n, 1n)).success).toBe(false);

    expect(tomarFotoComprobante).not.toHaveBeenCalled();
  });
});

describe("autorizarComprobante — día del comprobante en hora Argentina (SPEC-COMP-002 D9, R8, E11)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 30711111111,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(3);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(76);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 90n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
      Id: 90n,
      CbteNumero: 77,
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({
      Resultado: "A",
      CAE: "75123456789012",
      CAEFchVto: "20261213",
    } as any);
  });

  const renglon = {
    Cantidad: 1,
    Precio: 1210,
    SubTotal: 1210,
    Iva: 21,
    Articulo: { Iva: { Porcentaje: 21 } },
  };

  const clienteRI = {
    ClienteId: 5n,
    Persona_Cliente: {
      CondicionIvaId: 1n,
      CondicionIva: { Descripcion: "Responsable Inscripto" },
      Persona: { Dni: "20123456786" },
    },
  };

  /**
   * Factura A, B o C emitida en `fecha`. La A va a un Responsable Inscripto; la B
   * y las notas sobre B, a un Consumidor Final (la letra tiene que corresponder
   * a la condición del cliente, RG 5003).
   */
  const factura = (tipo: number, fecha: Date | string) => ({
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: tipo,
    Numero: 1,
    Fecha: new Date(fecha),
    SubTotal: 0,
    Descuento: 0,
    Total: 1210,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: tipo === 2 ? null : clienteRI,
    DetalleComprobante: [renglon],
  });

  /** Nota de Crédito (6) o de Débito (10) sobre una Factura B autorizada. */
  const nota = (tipo: 6 | 10, fecha: Date | string) => {
    const facturaAsociada = {
      TipoComprobante: 2, // Factura B
      Comprobante_Factura: null, // Consumidor Final
      FacturaElectronica: { Estado: "AUTORIZADO", PuntoVenta: 3, CbteNumero: 12 },
    };
    return {
      ...factura(tipo, fecha),
      Comprobante_Factura: null,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante:
        tipo === 6
          ? {
              ComprobanteId: 3n,
              Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: facturaAsociada,
            }
          : null,
      Comprobante_NotaDebito:
        tipo === 10 ? { ComprobanteId: 3n, FacturaAsociada: facturaAsociada } : null,
    };
  };

  const cbteFchInformado = () =>
    vi.mocked(autorizarVoucher).mock.calls[0][1].CbteFch as string;

  /** Lo que lleva el QR que se imprime para esa misma factura, con el CAE y el número que devolvió ARCA. */
  const fechaDelQr = (fecha: Date | string, tipoCbte: number) => {
    const url = armarUrlQrArca({
      cuit: "30-71111111-1",
      puntoVenta: 3,
      cbteNro: 77,
      tipoCbte,
      importe: 1210,
      moneda: "PES",
      cae: "75123456789012",
      fechaEmision: fecha,
    });
    const p = new URL(url).searchParams.get("p")!;
    return JSON.parse(Buffer.from(p, "base64").toString()).fecha as string;
  };

  it("Factura emitida a la noche: a las 22:30 del 03/12/2026 se informa CbteFch 20261203 y el QR lleva 2026-12-03", async () => {
    // 22:30 en Argentina = 01:30 UTC del 04/12
    const fecha = "2026-12-04T01:30:00.000Z";
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(2, fecha) as any);

    const r = await autorizarComprobante(1n, 1n, 1n);

    expect(r.success).toBe(true);
    expect(cbteFchInformado()).toBe("20261203");
    expect(fechaDelQr(fecha, 6)).toBe("2026-12-03");
  });

  it("Corregir la fecha de una factura rechazada: guardada al mediodía de Argentina se informa CbteFch 20261201 y el QR lleva 2026-12-01", async () => {
    // Lo que guarda el PATCH para "2026-12-01"
    const fecha = new Date("2026-12-01T12:00:00-03:00");
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(2, fecha) as any);

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toBe("20261201");
    expect(fechaDelQr(fecha, 6)).toBe("2026-12-01");
  });

  it.each([
    ["Factura A", 1, 1],
    ["Factura B", 2, 6],
    ["Factura C", 3, 11],
  ])("%s: el CbteFch es el día en hora Argentina, no el de UTC", async (_nombre, tipo, tipoCbte) => {
    const fecha = "2026-12-04T01:30:00.000Z";
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(tipo, fecha) as any);

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toBe("20261203");
    // y es el mismo día que lleva el QR
    expect(fechaDelQr(fecha, tipoCbte).replace(/-/g, "")).toBe(cbteFchInformado());
  });

  describe("borde exacto de la medianoche argentina", () => {
    it.each([
      ["2026-12-04T02:59:59.999Z", "20261203"],
      ["2026-12-04T03:00:00.000Z", "20261204"],
    ])("fecha %s -> CbteFch %s, igual que el QR", async (fecha, esperado) => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura(2, fecha) as any);

      await autorizarComprobante(1n, 1n, 1n);

      expect(cbteFchInformado()).toBe(esperado);
      expect(fechaDelQr(fecha, 6).replace(/-/g, "")).toBe(esperado);
    });
  });

  it("a las 22:00 del 31/12 no se informa el año nuevo a ARCA", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(2, "2027-01-01T01:00:00.000Z") as any,
    );

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toBe("20261231");
  });

  describe("Notas de Crédito y de Débito informan el CbteFch en hora Argentina", () => {
    it("Nota de Crédito B emitida a las 22:30: CbteFch 20261203 (y el QR coincide)", async () => {
      const fecha = "2026-12-04T01:30:00.000Z";
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(nota(6, fecha) as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(true);
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteTipo).toBe(8); // NC B
      expect(cbteFchInformado()).toBe("20261203");
      expect(fechaDelQr(fecha, 8).replace(/-/g, "")).toBe(cbteFchInformado());
    });

    it("Nota de Débito B emitida a las 22:30: CbteFch 20261203 (y el QR coincide)", async () => {
      const fecha = "2026-12-04T01:30:00.000Z";
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(nota(10, fecha) as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(true);
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteTipo).toBe(7); // ND B
      expect(cbteFchInformado()).toBe("20261203");
      expect(fechaDelQr(fecha, 7).replace(/-/g, "")).toBe(cbteFchInformado());
    });

    it.each([
      [6, "2026-12-04T02:59:59.999Z", "20261203"],
      [6, "2026-12-04T03:00:00.000Z", "20261204"],
      [10, "2026-12-04T02:59:59.999Z", "20261203"],
      [10, "2026-12-04T03:00:00.000Z", "20261204"],
    ] as const)("tipo local %i, fecha %s -> CbteFch %s (borde de medianoche)", async (tipo, fecha, esperado) => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(nota(tipo, fecha) as any);

      await autorizarComprobante(1n, 1n, 1n);

      expect(cbteFchInformado()).toBe(esperado);
    });

    it("una Nota de Crédito con la fecha corregida al mediodía de Argentina informa ese día", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        nota(6, new Date("2026-12-01T12:00:00-03:00")) as any,
      );

      await autorizarComprobante(1n, 1n, 1n);

      expect(cbteFchInformado()).toBe("20261201");
    });
  });

  it("el formato de CbteFch es AAAAMMDD de 8 dígitos, sin guiones", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura(2, "2026-01-05T15:00:00.000Z") as any,
    );

    await autorizarComprobante(1n, 1n, 1n);

    expect(cbteFchInformado()).toMatch(/^\d{8}$/);
    expect(cbteFchInformado()).toBe("20260105");
  });
});

describe("autorizarComprobante — resultado incierto y recuperación de CAE (SPEC-COR-001 A1, A2, D6, D7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getArcaConfig).mockResolvedValue({
      cuit: 20123456786,
      cert: "cert",
      key: "key",
      production: false,
    } as any);
    vi.mocked(getPuntoVentaSucursal).mockResolvedValue(1);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.facturaElectronica.create).mockResolvedValue({ Id: 40n } as any);
    vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
      Id: 40n,
      CbteNumero: 5,
    } as any);
    vi.mocked(autorizarVoucher).mockResolvedValue({
      Resultado: "A",
      CAE: "75123456789012",
      CAEFchVto: "20261210",
    } as any);
    vi.mocked(tomarFotoComprobante).mockResolvedValue({} as any);
  });

  /** Factura B de $1210 a Consumidor Final (DocTipo 99, DocNro 0). */
  const facturaB = {
    Id: 1n,
    TenantId: 1n,
    SucursalId: 1n,
    TipoComprobante: 2,
    Numero: 1,
    Fecha: new Date("2026-11-30T12:00:00Z"),
    SubTotal: 0,
    Descuento: 0,
    Total: 1210,
    Iva21: 0,
    Iva105: 0,
    Comprobante_Factura: null,
    DetalleComprobante: [
      {
        Cantidad: 1,
        Precio: 1210,
        SubTotal: 1210,
        Iva: 21,
        Articulo: { Iva: { Porcentaje: 21 } },
      },
    ],
  };

  /** FE PENDIENTE guardada antes de un corte: número 4, Consumidor Final. */
  const fePendiente = (extra: Record<string, unknown> = {}) => ({
    Id: 40n,
    Estado: "PENDIENTE",
    CbteNumero: 4,
    CAE: null,
    DocTipo: 99,
    DocNro: "0",
    ...extra,
  });

  const respuestaArca = (resultGet: Record<string, unknown>) => ({ ResultGet: resultGet });

  const updatesConEstado = (estado: string) =>
    vi
      .mocked(prisma.facturaElectronica.update)
      .mock.calls.filter(([args]) => (args as any).data?.Estado === estado);

  describe("A1/D6: createVoucher lanza una excepción", () => {
    it("deja la FE PENDIENTE con el mensaje en Observaciones y no la pasa a RECHAZADO", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("ETIMEDOUT contra ARCA"));

      await autorizarComprobante(1n, 1n, 1n);

      expect(prisma.facturaElectronica.update).toHaveBeenCalledWith({
        where: { Id: 40n },
        data: { Observaciones: "ETIMEDOUT contra ARCA" },
      });
      expect(updatesConEstado("RECHAZADO")).toHaveLength(0);
      expect(updatesConEstado("AUTORIZADO")).toHaveLength(0);
      // y no se borra nada: el registro es la pista para verificar después
      expect(prisma.facturaElectronica.delete).not.toHaveBeenCalled();
    });

    it("responde success:false, explica que quedó PENDIENTE de verificación en ARCA y devuelve el id de la FE", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("ETIMEDOUT contra ARCA"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(false);
      expect(r.errores).toContain("ETIMEDOUT contra ARCA");
      expect(r.errores).toContain("quedó PENDIENTE de verificación en ARCA");
      expect(r.facturaElectronicaId).toBe(40n);
      expect(r.cae).toBeUndefined();
    });

    it("no retoma la foto de impresión", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("timeout"));

      await autorizarComprobante(1n, 1n, 1n);

      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });

    it("si ARCA responde un rechazo explícito (Resultado R, sin excepción), sigue pasando a RECHAZADO", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
      vi.mocked(autorizarVoucher).mockResolvedValueOnce({
        Resultado: "R",
        Errores: "[10015] Documento inválido",
      } as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(false);
      expect(updatesConEstado("RECHAZADO")).toHaveLength(1);
    });

    it("en un reintento sobre una FE PENDIENTE que ARCA nunca procesó (último número menor) reemite con número nuevo y vuelve a dejar PENDIENTE si lanza", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
      vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(
        fePendiente({ CbteNumero: 5 }) as any,
      );
      vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
      vi.mocked(autorizarVoucher).mockRejectedValueOnce(new Error("timeout"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      // ultimoNumero (4) < CbteNumero (5): no hay nada que consultar
      expect(getVoucherInfo).not.toHaveBeenCalled();
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteDesde).toBe(5);
      expect(r.success).toBe(false);
      expect(r.errores).toContain("quedó PENDIENTE de verificación en ARCA");
      expect(updatesConEstado("RECHAZADO")).toHaveLength(0);
    });
  });

  describe("A2/D7: FE PENDIENTE con ultimoNumero >= CbteNumero", () => {
    beforeEach(() => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
      vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(fePendiente() as any);
      vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    });

    it("si coinciden ImpTotal, DocTipo, DocNro y hay CodAutorizacion, recupera el CAE sin llamar a autorizarVoucher", async () => {
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({
          ImpTotal: 1210,
          DocTipo: 99,
          DocNro: 0,
          CodAutorizacion: "75999999999999",
          FchVto: "20261210",
        }) as any,
      );
      vi.mocked(prisma.facturaElectronica.update).mockResolvedValue({
        Id: 40n,
        CbteNumero: 4,
      } as any);

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(getVoucherInfo).toHaveBeenCalledWith(expect.anything(), 1, 6, 4);
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.delete).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { Id: 40n },
          data: expect.objectContaining({
            CAE: "75999999999999",
            Estado: "AUTORIZADO",
            Resultado: "A",
          }),
        }),
      );
      expect(r).toMatchObject({
        success: true,
        cae: "75999999999999",
        cbteNumero: 4,
        facturaElectronicaId: 40n,
      });
    });

    it("recupera también cuando ARCA ya avanzó (ultimoNumero mayor que el de la FE) y el comprobante es nuestro", async () => {
      vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(9);
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({
          ImpTotal: "1210.00",
          DocTipo: "99",
          DocNro: "0",
          CodAutorizacion: "75999999999999",
          FchVto: "20261210",
        }) as any,
      );

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(true);
      expect(r.cae).toBe("75999999999999");
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("recupera un comprobante a un cliente con CUIT cuando DocNro coincide (la FE guarda el DocNro como texto)", async () => {
      vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(
        fePendiente({ DocTipo: 80, DocNro: "20123456786" }) as any,
      );
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({
          ImpTotal: 1210,
          DocTipo: 80,
          DocNro: 20123456786,
          CodAutorizacion: "75111111111111",
          FchVto: "20261210",
        }) as any,
      );

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(true);
      expect(autorizarVoucher).not.toHaveBeenCalled();
    });

    it("si DocNro difiere, no es nuestro: borra la FE stale y reemite con el número siguiente al último de ARCA", async () => {
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({
          ImpTotal: 1210,
          DocTipo: 99,
          DocNro: 20123456786,
          CodAutorizacion: "75999999999999",
          FchVto: "20261210",
        }) as any,
      );

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(prisma.facturaElectronicaIva.deleteMany).toHaveBeenCalledWith({
        where: { FacturaElectronicaId: 40n },
      });
      expect(prisma.facturaElectronica.delete).toHaveBeenCalledWith({ where: { Id: 40n } });
      expect(autorizarVoucher).toHaveBeenCalledTimes(1);
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1]).toMatchObject({
        CbteDesde: 5,
        CbteHasta: 5,
      });
      // el CAE ajeno no se adopta
      expect(r.cae).toBe("75123456789012");
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ CAE: "75999999999999" }),
        }),
      );
    });

    it("si DocTipo difiere, no es nuestro: borra la FE stale y reemite", async () => {
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({
          ImpTotal: 1210,
          DocTipo: 80,
          DocNro: 0,
          CodAutorizacion: "75999999999999",
          FchVto: "20261210",
        }) as any,
      );

      await autorizarComprobante(1n, 1n, 1n);

      expect(prisma.facturaElectronica.delete).toHaveBeenCalledWith({ where: { Id: 40n } });
      expect(autorizarVoucher).toHaveBeenCalledTimes(1);
      expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteDesde).toBe(5);
    });

    it("si ImpTotal difiere, no es nuestro: borra la FE stale y reemite", async () => {
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({
          ImpTotal: 999,
          DocTipo: 99,
          DocNro: 0,
          CodAutorizacion: "75999999999999",
          FchVto: "20261210",
        }) as any,
      );

      await autorizarComprobante(1n, 1n, 1n);

      expect(prisma.facturaElectronica.delete).toHaveBeenCalledWith({ where: { Id: 40n } });
      expect(autorizarVoucher).toHaveBeenCalledTimes(1);
    });

    it("si ARCA no devuelve DocTipo ni DocNro (no se puede confirmar), no se adopta el CAE", async () => {
      vi.mocked(getVoucherInfo).mockResolvedValue(
        respuestaArca({ ImpTotal: 1210, CodAutorizacion: "75999999999999", FchVto: "20261210" }) as any,
      );

      await autorizarComprobante(1n, 1n, 1n);

      expect(prisma.facturaElectronica.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ CAE: "75999999999999" }),
        }),
      );
      expect(autorizarVoucher).toHaveBeenCalledTimes(1);
    });

    it("si ARCA devuelve null (el comprobante no existe), reemite con número nuevo", async () => {
      vi.mocked(getVoucherInfo).mockResolvedValue(null);

      await autorizarComprobante(1n, 1n, 1n);

      expect(prisma.facturaElectronica.delete).toHaveBeenCalledWith({ where: { Id: 40n } });
      expect(autorizarVoucher).toHaveBeenCalledTimes(1);
    });

    it("si getVoucherInfo lanza: success:false con 'No se pudo verificar en ARCA', la FE sigue PENDIENTE y no se borra ni se reemite", async () => {
      vi.mocked(getVoucherInfo).mockRejectedValue(new Error("socket hang up"));

      const r = await autorizarComprobante(1n, 1n, 1n);

      expect(r.success).toBe(false);
      expect(r.errores).toContain("No se pudo verificar en ARCA");
      expect(r.facturaElectronicaId).toBe(40n);
      expect(prisma.facturaElectronica.delete).not.toHaveBeenCalled();
      expect(prisma.facturaElectronicaIva.deleteMany).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.create).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
      expect(autorizarVoucher).not.toHaveBeenCalled();
      expect(tomarFotoComprobante).not.toHaveBeenCalled();
    });
  });

  it("A2: con una FE PENDIENTE y ultimoNumero menor que su CbteNumero no consulta el comprobante (ARCA no lo procesó)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaB as any);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(
      fePendiente({ CbteNumero: 8 }) as any,
    );
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);

    await autorizarComprobante(1n, 1n, 1n);

    expect(getVoucherInfo).not.toHaveBeenCalled();
    expect(autorizarVoucher).toHaveBeenCalledTimes(1);
    expect(vi.mocked(autorizarVoucher).mock.calls[0][1].CbteDesde).toBe(5);
  });
});
