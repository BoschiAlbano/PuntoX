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
    } as any);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(getVoucherInfo).mockResolvedValue({
      ResultGet: { ImpTotal: 1210, CodAutorizacion: "75999999999999", FchVto: "20261210" },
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
    } as any);
    vi.mocked(getUltimoComprobanteAutorizado).mockResolvedValue(4);
    vi.mocked(getVoucherInfo).mockResolvedValue({
      ResultGet: { ImpTotal: 1210, CodAutorizacion: "75999999999999", FchVto: "20261210" },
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
