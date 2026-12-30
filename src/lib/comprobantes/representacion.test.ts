/**
 * Representación del comprobante (SPEC-COMP-002, D7): tipo, letra y código de
 * ARCA, número, renglones, totales (A con IVA de ARCA o calculado), QR,
 * leyendas (R4), logo y multi-tenant.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { datosImpresionDeComprobante } from "./datosImpresion";
import { armarRepresentacion } from "./representacion";

vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
  },
}));

vi.mock("./datosImpresion", () => ({
  datosImpresionDeComprobante: vi.fn(),
}));

const TENANT = 7n;
const COMPROBANTE = 100n;

const FACTURA_A = 1;
const FACTURA_B = 2;
const PRESUPUESTO = 4;
const REMITO = 5;
const NOTA_CREDITO = 6;
const DEVOLUCION = 11;

const DATOS = {
  version: 1,
  tomadaEn: "2026-12-01T10:00:00.000Z",
  emisor: {
    razonSocial: "Kiosco SA",
    nombreFantasia: null,
    cuit: "20-12345678-6",
    condicionIva: "IVA Responsable Inscripto",
    ingresosBrutos: null,
    inicioActividades: null,
    domicilio: "Calle 1",
    telefono: null,
  },
  sucursal: null,
  receptor: null,
  leyendaFiscal: "Leyenda de prueba",
  pie: "Gracias por su compra",
  origen: "EMISION" as const,
};

/** Comprobante tal como lo devuelve Prisma (importes como texto, como Decimal). */
function comprobanteDb(extra: Record<string, unknown> = {}) {
  return {
    Id: COMPROBANTE,
    // 22 h del 1/12 en Argentina (01:00 UTC del 2/12)
    Fecha: new Date("2026-12-02T01:00:00.000Z"),
    Numero: 123,
    SubTotal: "1500.00",
    Descuento: "150.00",
    Total: "1350.00",
    TipoComprobante: FACTURA_A,
    DetalleComprobante: [
      {
        Codigo: "A1",
        Descripcion: "Producto 21",
        Cantidad: "1.000",
        Iva: "21.00",
        Precio: "1000.00",
        SubTotal: "1000.00",
      },
      {
        Codigo: "B2",
        Descripcion: "Producto 10,5",
        Cantidad: "2.000",
        Iva: "10.50",
        Precio: "250.00",
        SubTotal: "500.00",
      },
    ],
    FormaPago: [{ TipoPago: 1 }],
    FacturaElectronica: null,
    Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
    Comprobante_NotaDebito: null,
    ...extra,
  };
}

/** Lo que ARCA recibió para el comprobante de arriba (descuento ya repartido). */
const FE_AUTORIZADA = {
  Estado: "AUTORIZADO",
  CAE: "71234567890123",
  CAEFchVto: new Date("2026-12-11T00:00:00.000Z"),
  CbteTipo: 1,
  CbteNumero: 45,
  PuntoVenta: 3,
  Detalles: [
    { IvaAfipId: 4, BaseImponible: "407.24", Importe: "42.76" },
    { IvaAfipId: 5, BaseImponible: "743.80", Importe: "156.20" },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(datosImpresionDeComprobante).mockResolvedValue(DATOS);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
    Foto: null,
    ShowFoto: false,
  } as never);
});

function cargar(comprobante: unknown) {
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(comprobante as never);
}

describe("armarRepresentacion", () => {
  it("es un objeto plano: sin BigInt ni Decimal", async () => {
    cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
    const rep = await armarRepresentacion(COMPROBANTE, TENANT);
    // Falla si hay un BigInt; el roundtrip deja solo valores planos
    expect(JSON.parse(JSON.stringify(rep))).toEqual(rep);
    expect(typeof rep.comprobanteId).toBe("number");
  });

  it("filtra todas las lecturas por comercio", async () => {
    cargar(comprobanteDb());
    await armarRepresentacion(COMPROBANTE, TENANT);
    const args = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
      where: unknown;
      select: Record<string, { where?: unknown }>;
    };
    expect(args.where).toEqual({ Id: COMPROBANTE, TenantId: TENANT });
    expect(args.select.DetalleComprobante.where).toMatchObject({ TenantId: TENANT });
    expect(args.select.FormaPago.where).toMatchObject({ TenantId: TENANT });
    expect(vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0]).toMatchObject({
      where: { TenantId: TENANT },
    });
    expect(datosImpresionDeComprobante).toHaveBeenCalledWith(COMPROBANTE, TENANT);
  });

  it("comprobante inexistente (o de otro comercio): 404", async () => {
    cargar(null);
    await expect(armarRepresentacion(COMPROBANTE, TENANT)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("un tipo que no se representa (cuenta corriente): 404", async () => {
    cargar(comprobanteDb({ TipoComprobante: 7 }));
    await expect(armarRepresentacion(COMPROBANTE, TENANT)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  describe("Factura A con descuento global y CAE", () => {
    it("el neto y el IVA salen de FacturaElectronicaIva", async () => {
      cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.totales.iva).toEqual([
        { alicuota: 10.5, base: 407.24, importe: 42.76 },
        { alicuota: 21, base: 743.8, importe: 156.2 },
      ]);
      expect(rep.totales.netoGravado).toBe(1151.04);
      // Neto + IVA = total
      const iva = rep.totales.iva!.reduce((a, d) => a + d.importe, 0);
      expect(Math.round((rep.totales.netoGravado! + iva) * 100) / 100).toBe(1350);
      expect(rep.totales.total).toBe(1350);
    });

    it("sin CAE, el cálculo desde los renglones coincide con lo que se informaría a ARCA", async () => {
      cargar(comprobanteDb());
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.totales.iva).toEqual([
        { alicuota: 10.5, base: 407.24, importe: 42.76 },
        { alicuota: 21, base: 743.8, importe: 156.2 },
      ]);
      expect(rep.totales.netoGravado).toBe(1151.04);
    });

    it("renglones y subtotal en neto, con la alícuota de cada uno", async () => {
      cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.renglones).toEqual([
        {
          codigo: "A1",
          descripcion: "Producto 21",
          cantidad: 1,
          precioUnitario: 826.45,
          alicuota: 21,
          subtotal: 826.45,
        },
        {
          codigo: "B2",
          descripcion: "Producto 10,5",
          cantidad: 2,
          precioUnitario: 226.24,
          alicuota: 10.5,
          subtotal: 452.49,
        },
      ]);
      expect(rep.totales.subtotal).toBe(1278.93);
      expect(rep.totales.descuento).toBe(127.89);
    });

    it("tipo, letra, código, número y punto de venta de ARCA", async () => {
      cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        comprobanteId: 100,
        tipo: "FACTURA",
        letra: "A",
        codigoArca: 1,
        puntoVenta: 3,
        numero: 45,
        numeroCompleto: "0003-00000045",
        // 22 h del 1/12 en Argentina: no el 2/12 de UTC
        fecha: "2026-12-01",
        leyendaNoValida: null,
        leyendaFiscal: "Leyenda de prueba",
        pie: "Gracias por su compra",
      });
    });

    it("CAE, vencimiento y QR con la fecha de emisión y el CUIT de la foto", async () => {
      cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.arca).not.toBeNull();
      expect(rep.arca!.cae).toBe("71234567890123");
      expect(rep.arca!.vencimientoCae).toBe("2026-12-11");

      const url = new URL(rep.arca!.urlQr);
      expect(url.origin + url.pathname).toBe("https://www.afip.gob.ar/fe/qr/");
      const qr = JSON.parse(Buffer.from(url.searchParams.get("p")!, "base64").toString());
      expect(qr).toMatchObject({
        fecha: "2026-12-01",
        cuit: 20123456786,
        ptoVta: 3,
        tipoCmp: 1,
        nroCmp: 45,
        importe: 1350,
        codAut: 71234567890123,
      });
    });
  });

  describe("Factura B", () => {
    const facturaB = (extra: Record<string, unknown> = {}) =>
      comprobanteDb({
        TipoComprobante: FACTURA_B,
        SubTotal: "1000.00",
        Descuento: "0.00",
        Total: "1000.00",
        DetalleComprobante: [
          {
            Codigo: "A1",
            Descripcion: "Producto",
            Cantidad: "2.000",
            Iva: "21.00",
            Precio: "500.00",
            SubTotal: "1000.00",
          },
        ],
        ...extra,
      });

    it("precios con IVA, sin neto ni IVA discriminado", async () => {
      cargar(
        facturaB({
          FacturaElectronica: {
            ...FE_AUTORIZADA,
            CbteTipo: 6,
            Detalles: [{ IvaAfipId: 5, BaseImponible: "826.45", Importe: "173.55" }],
          },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({ tipo: "FACTURA", letra: "B", codigoArca: 6 });
      expect(rep.renglones[0]).toMatchObject({
        precioUnitario: 500,
        subtotal: 1000,
        alicuota: 21,
      });
      expect(rep.totales).toEqual({
        subtotal: 1000,
        descuento: 0,
        total: 1000,
        netoGravado: null,
        iva: null,
      });
    });

    it("sin CAE: número interno, sin punto de venta, sin QR y con la leyenda de R4", async () => {
      cargar(facturaB());
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.codigoArca).toBe(6);
      expect(rep.puntoVenta).toBeNull();
      expect(rep.numero).toBe(123);
      expect(rep.numeroCompleto).toBe("00000123");
      expect(rep.arca).toBeNull();
      expect(rep.leyendaNoValida).toBe("Comprobante no válido como factura");
    });

    it("una FacturaElectronica sin autorizar no cuenta como CAE", async () => {
      cargar(
        facturaB({
          FacturaElectronica: { ...FE_AUTORIZADA, Estado: "RECHAZADO", CAE: null },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(rep.arca).toBeNull();
      expect(rep.numero).toBe(123);
    });
  });

  describe("Presupuesto y remito", () => {
    it("presupuesto: sin letra ni código, 'Documento no válido como factura'", async () => {
      cargar(comprobanteDb({ TipoComprobante: PRESUPUESTO }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        tipo: "PRESUPUESTO",
        letra: null,
        codigoArca: null,
        arca: null,
        leyendaNoValida: "Documento no válido como factura",
      });
      expect(rep.totales.netoGravado).toBeNull();
    });

    it("remito", async () => {
      cargar(comprobanteDb({ TipoComprobante: REMITO }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(rep).toMatchObject({
        tipo: "REMITO",
        letra: null,
        leyendaNoValida: "Documento no válido como factura",
      });
    });
  });

  describe("Nota de Crédito", () => {
    const notaCredito = (tipoFactura: number, extra: Record<string, unknown> = {}) =>
      comprobanteDb({
        TipoComprobante: NOTA_CREDITO,
        SubTotal: "500.00",
        Descuento: "0.00",
        Total: "500.00",
        DetalleComprobante: [
          {
            Codigo: "A1",
            Descripcion: "Devolución",
            Cantidad: "1.000",
            Iva: "21.00",
            Precio: "500.00",
            SubTotal: "500.00",
          },
        ],
        Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            TipoComprobante: tipoFactura,
          },
        },
        ...extra,
      });

    it("toma la letra de la factura que corrige y el código de NC de ARCA", async () => {
      cargar(
        notaCredito(FACTURA_B, {
          FacturaElectronica: { ...FE_AUTORIZADA, CbteTipo: 8, CbteNumero: 9 },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        tipo: "NOTA DE CRÉDITO",
        letra: "B",
        codigoArca: 8,
        numero: 9,
        leyendaNoValida: null,
      });
      expect(rep.arca).not.toBeNull();
    });

    it("sin CAE el código sale de la letra de la factura (NC A = 3)", async () => {
      cargar(notaCredito(FACTURA_A));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({ letra: "A", codigoArca: 3 });
      // Letra A: discrimina el IVA aunque no haya CAE
      expect(rep.totales.netoGravado).toBe(413.22);
      expect(rep.totales.iva).toEqual([
        { alicuota: 21, base: 413.22, importe: 86.78 },
      ]);
      expect(rep.leyendaNoValida).toBe("Comprobante no válido como factura");
    });
  });

  describe("Devolución (SPEC-COMP-003)", () => {
    const devolucion = (origen: unknown) =>
      comprobanteDb({
        TipoComprobante: DEVOLUCION,
        Numero: 7,
        SubTotal: "500.00",
        Descuento: "0.00",
        Total: "500.00",
        DetalleComprobante: [
          {
            Codigo: "A1",
            Descripcion: "Producto",
            Cantidad: "2.000",
            Iva: "21.00",
            Precio: "250.00",
            SubTotal: "500.00",
          },
        ],
        Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: origen
          ? { Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: origen }
          : null,
      });

    it("no es fiscal: título, sin letra, código, CAE ni QR, y con la leyenda de documento no válido", async () => {
      cargar(devolucion({ TipoComprobante: PRESUPUESTO, Numero: 120 }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        tipo: "DEVOLUCIÓN",
        letra: null,
        codigoArca: null,
        puntoVenta: null,
        arca: null,
        numero: 7,
        numeroCompleto: "00000007",
        leyendaNoValida: "Documento no válido como factura",
      });
      expect(rep.totales).toEqual({
        subtotal: 500,
        descuento: 0,
        total: 500,
        netoGravado: null,
        iva: null,
      });
    });

    it("cita su origen: presupuesto o remito", async () => {
      cargar(devolucion({ TipoComprobante: PRESUPUESTO, Numero: 120 }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).referencia).toBe(
        "Devolución del Presupuesto N.º 00000120",
      );

      cargar(devolucion({ TipoComprobante: REMITO, Numero: 33 }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).referencia).toBe(
        "Devolución del Remito N.º 00000033",
      );
    });

    it("sin origen cargado no hay referencia", async () => {
      cargar(devolucion(null));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).referencia).toBeNull();
    });

    it("los demás comprobantes no tienen referencia", async () => {
      for (const tipo of [FACTURA_A, FACTURA_B, PRESUPUESTO, REMITO, NOTA_CREDITO]) {
        cargar(comprobanteDb({ TipoComprobante: tipo }));
        expect((await armarRepresentacion(COMPROBANTE, TENANT)).referencia).toBeNull();
      }
    });

    it("lee el origen del comercio con el comprobante (misma consulta con TenantId)", async () => {
      cargar(devolucion({ TipoComprobante: PRESUPUESTO, Numero: 120 }));
      await armarRepresentacion(COMPROBANTE, TENANT);
      const args = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
        where: unknown;
        select: Record<string, unknown>;
      };
      expect(args.where).toEqual({ Id: COMPROBANTE, TenantId: TENANT });
      expect(args.select).toHaveProperty(
        "Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante",
      );
    });
  });

  describe("Condición de venta y logo", () => {
    it("Contado, o Cuenta corriente si se pagó con cuenta corriente", async () => {
      cargar(comprobanteDb({ FormaPago: [{ TipoPago: 1 }, { TipoPago: 2 }] }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).condicionVenta).toBe(
        "Contado",
      );

      cargar(comprobanteDb({ FormaPago: [{ TipoPago: 4 }] }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).condicionVenta).toBe(
        "Cuenta corriente",
      );
    });

    it("el logo sale de Configuracion.Foto solo si ShowFoto está activo", async () => {
      cargar(comprobanteDb());
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        Foto: "https://cdn.test/logo.png",
        ShowFoto: true,
      } as never);
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).logo).toBe(
        "https://cdn.test/logo.png",
      );

      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        Foto: "https://cdn.test/logo.png",
        ShowFoto: false,
      } as never);
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).logo).toBeNull();

      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).logo).toBeNull();
    });

    it("incluye la foto de los datos con su origen", async () => {
      cargar(comprobanteDb());
      vi.mocked(datosImpresionDeComprobante).mockResolvedValue({
        ...DATOS,
        origen: "ACTUAL",
      });
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(rep.datos.origen).toBe("ACTUAL");
      expect(rep.datos.emisor.razonSocial).toBe("Kiosco SA");
    });
  });

  describe("Factura A con CAE: manda lo informado a ARCA", () => {
    // Un renglón de 121 con IVA al 21 %: desde los renglones daría 100,00 + 21,00
    const facturaARedondeo = (detalles: Array<Record<string, unknown>>) =>
      comprobanteDb({
        SubTotal: "121.00",
        Descuento: "0.00",
        Total: "121.00",
        DetalleComprobante: [
          {
            Codigo: "A1",
            Descripcion: "Producto",
            Cantidad: "1.000",
            Iva: "21.00",
            Precio: "121.00",
            SubTotal: "121.00",
          },
        ],
        FacturaElectronica: { ...FE_AUTORIZADA, Detalles: detalles },
      });

    it("usa los importes de FacturaElectronicaIva aunque el cálculo desde renglones dé distinto por redondeo", async () => {
      // ARCA recibió 99,99 + 21,01 (= 121,00); el cálculo daría 100,00 + 21,00
      cargar(
        facturaARedondeo([{ IvaAfipId: 5, BaseImponible: "99.99", Importe: "21.01" }]),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.totales.iva).toEqual([{ alicuota: 21, base: 99.99, importe: 21.01 }]);
      expect(rep.totales.netoGravado).toBe(99.99);
      expect(rep.totales.total).toBe(121);
    });

    it("sin CAE, la misma factura sale del cálculo (100,00 + 21,00)", async () => {
      cargar({ ...facturaARedondeo([]), FacturaElectronica: null });
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.totales.iva).toEqual([{ alicuota: 21, base: 100, importe: 21 }]);
      expect(rep.totales.netoGravado).toBe(100);
    });

    it("con CAE pero sin renglones de IVA guardados, calcula desde los renglones", async () => {
      cargar(facturaARedondeo([]));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.arca).not.toBeNull();
      expect(rep.totales.iva).toEqual([{ alicuota: 21, base: 100, importe: 21 }]);
    });

    it("el neto gravado es la suma de las bases de ARCA y la alícuota 0 % (IvaAfipId 3) se traduce", async () => {
      cargar(
        facturaARedondeo([
          { IvaAfipId: 3, BaseImponible: "10.00", Importe: "0.00" },
          { IvaAfipId: 5, BaseImponible: "90.00", Importe: "18.90" },
        ]),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.totales.iva).toEqual([
        { alicuota: 0, base: 10, importe: 0 },
        { alicuota: 21, base: 90, importe: 18.9 },
      ]);
      expect(rep.totales.netoGravado).toBe(100);
    });

    it("los renglones y el subtotal en neto salen del cálculo, no de ARCA", async () => {
      cargar(
        facturaARedondeo([{ IvaAfipId: 5, BaseImponible: "99.99", Importe: "21.01" }]),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.renglones[0]).toMatchObject({
        precioUnitario: 100,
        subtotal: 100,
        alicuota: 21,
      });
      expect(rep.totales.subtotal).toBe(100);
      expect(rep.totales.descuento).toBe(0);
    });
  });

  describe("Factura C", () => {
    const facturaC = (extra: Record<string, unknown> = {}) =>
      comprobanteDb({
        TipoComprobante: 3,
        SubTotal: "1000.00",
        Descuento: "100.00",
        Total: "900.00",
        DetalleComprobante: [
          {
            Codigo: "A1",
            Descripcion: "Producto",
            Cantidad: "2.000",
            Iva: "21.00",
            Precio: "500.00",
            SubTotal: "1000.00",
          },
        ],
        ...extra,
      });

    it("con CAE: letra C, código 11 y sin IVA discriminado", async () => {
      cargar(
        facturaC({
          FacturaElectronica: { ...FE_AUTORIZADA, CbteTipo: 11, Detalles: [] },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        tipo: "FACTURA",
        letra: "C",
        codigoArca: 11,
        leyendaNoValida: null,
      });
      expect(rep.arca).not.toBeNull();
      // Importes tal como están guardados, sin neto ni IVA
      expect(rep.totales).toEqual({
        subtotal: 1000,
        descuento: 100,
        total: 900,
        netoGravado: null,
        iva: null,
      });
      expect(rep.renglones[0]).toMatchObject({ precioUnitario: 500, subtotal: 1000 });
    });

    it("sin CAE: código 11 igual y leyenda de no válido como factura", async () => {
      cargar(facturaC());
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        letra: "C",
        codigoArca: 11,
        arca: null,
        leyendaNoValida: "Comprobante no válido como factura",
      });
    });
  });

  describe("Nota de Débito", () => {
    const notaDebito = (tipoFactura: number, extra: Record<string, unknown> = {}) =>
      comprobanteDb({
        TipoComprobante: 10,
        SubTotal: "600.00",
        Descuento: "0.00",
        Total: "600.00",
        DetalleComprobante: [
          {
            Codigo: "ND",
            Descripcion: "Recargo",
            Cantidad: "1.000",
            Iva: "21.00",
            Precio: "600.00",
            SubTotal: "600.00",
          },
        ],
        Comprobante_NotaDebito: { FacturaAsociada: { TipoComprobante: tipoFactura } },
        ...extra,
      });

    it("sobre una Factura A: letra A, código 2 y IVA discriminado, aunque no haya CAE", async () => {
      cargar(notaDebito(FACTURA_A));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        tipo: "NOTA DE DÉBITO",
        letra: "A",
        codigoArca: 2,
        leyendaNoValida: "Comprobante no válido como factura",
      });
      // 600 / 1,21 = 495,87 de neto y 104,13 de IVA
      expect(rep.totales.netoGravado).toBe(495.87);
      expect(rep.totales.iva).toEqual([{ alicuota: 21, base: 495.87, importe: 104.13 }]);
      expect(rep.renglones[0]).toMatchObject({ precioUnitario: 495.87, subtotal: 495.87 });
    });

    it("sobre una Factura B: letra B, código 7, sin discriminar IVA", async () => {
      cargar(notaDebito(FACTURA_B));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({ tipo: "NOTA DE DÉBITO", letra: "B", codigoArca: 7 });
      expect(rep.totales.iva).toBeNull();
      expect(rep.totales.netoGravado).toBeNull();
      expect(rep.totales.total).toBe(600);
    });

    it("sobre una Factura C con CAE: toma la letra de la factura asociada y el código informado (12)", async () => {
      cargar(
        notaDebito(3, {
          FacturaElectronica: { ...FE_AUTORIZADA, CbteTipo: 12, CbteNumero: 8, Detalles: [] },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({
        letra: "C",
        codigoArca: 12,
        numero: 8,
        numeroCompleto: "0003-00000008",
        leyendaNoValida: null,
      });
      expect(rep.arca).not.toBeNull();
    });

    it("con CAE de ND A, la letra es A y el IVA sale de lo informado a ARCA", async () => {
      cargar(
        notaDebito(FACTURA_A, {
          FacturaElectronica: {
            ...FE_AUTORIZADA,
            CbteTipo: 2,
            Detalles: [{ IvaAfipId: 5, BaseImponible: "495.87", Importe: "104.13" }],
          },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep).toMatchObject({ letra: "A", codigoArca: 2 });
      expect(rep.totales.iva).toEqual([{ alicuota: 21, base: 495.87, importe: 104.13 }]);
    });
  });

  describe("número de ARCA y número interno", () => {
    it("con CAE se muestra el de ARCA, aunque sea distinto del interno", async () => {
      // Numero interno 123; ARCA lo autorizó como 45 en el punto de venta 3
      cargar(comprobanteDb({ Numero: 123, FacturaElectronica: FE_AUTORIZADA }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.numero).toBe(45);
      expect(rep.puntoVenta).toBe(3);
      expect(rep.numeroCompleto).toBe("0003-00000045");
    });

    it("sin CAE se muestra el interno, sin punto de venta", async () => {
      cargar(comprobanteDb({ Numero: 123 }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.numero).toBe(123);
      expect(rep.puntoVenta).toBeNull();
      expect(rep.numeroCompleto).toBe("00000123");
    });

    it.each([
      [1, 1, "0001-00000001"],
      [12, 7, "0012-00000007"],
      [5, 12345678, "0005-12345678"],
    ])("numeroCompleto con punto de venta %i y número %i es %s", async (pv, nro, esperado) => {
      cargar(
        comprobanteDb({
          FacturaElectronica: { ...FE_AUTORIZADA, PuntoVenta: pv, CbteNumero: nro },
        }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(rep.numeroCompleto).toBe(esperado);
    });

    it("una FacturaElectronica pendiente con CAE cargado no cuenta: sigue el número interno", async () => {
      cargar(
        comprobanteDb({ FacturaElectronica: { ...FE_AUTORIZADA, Estado: "PENDIENTE" } }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.arca).toBeNull();
      expect(rep.numero).toBe(123);
      expect(rep.leyendaNoValida).toBe("Comprobante no válido como factura");
    });
  });

  describe("leyenda de no válido como factura (R4)", () => {
    it("un presupuesto y un remito la llevan siempre", async () => {
      for (const tipo of [PRESUPUESTO, REMITO]) {
        cargar(comprobanteDb({ TipoComprobante: tipo }));
        const rep = await armarRepresentacion(COMPROBANTE, TENANT);
        expect(rep.leyendaNoValida).toBe("Documento no válido como factura");
        expect(rep.arca).toBeNull();
        expect(rep.codigoArca).toBeNull();
      }
    });

    it("Factura A sin CAE: 'Comprobante no válido como factura'", async () => {
      cargar(comprobanteDb());
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(rep.leyendaNoValida).toBe("Comprobante no válido como factura");
      expect(rep.arca).toBeNull();
    });

    it("una factura, NC o ND con CAE no lleva la leyenda", async () => {
      for (const extra of [
        { TipoComprobante: FACTURA_A },
        { TipoComprobante: 3 },
        {
          TipoComprobante: NOTA_CREDITO,
          Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
            Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
              TipoComprobante: FACTURA_B,
            },
          },
        },
        {
          TipoComprobante: 10,
          Comprobante_NotaDebito: { FacturaAsociada: { TipoComprobante: FACTURA_B } },
        },
      ]) {
        cargar(comprobanteDb({ ...extra, FacturaElectronica: FE_AUTORIZADA }));
        const rep = await armarRepresentacion(COMPROBANTE, TENANT);
        expect(rep.leyendaNoValida).toBeNull();
      }
    });

    it("la leyenda fiscal y el pie salen de la foto tal cual, también cuando son null", async () => {
      cargar(comprobanteDb());
      vi.mocked(datosImpresionDeComprobante).mockResolvedValue({
        ...DATOS,
        leyendaFiscal: null,
        pie: null,
      });
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.leyendaFiscal).toBeNull();
      expect(rep.pie).toBeNull();
    });
  });

  describe("QR de ARCA y fechas", () => {
    function qrDe(urlQr: string) {
      const url = new URL(urlQr);
      return JSON.parse(Buffer.from(url.searchParams.get("p")!, "base64").toString());
    }

    it("el QR lleva el CUIT de la foto aunque haya otro comercio con otra configuración", async () => {
      cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
      vi.mocked(datosImpresionDeComprobante).mockResolvedValue({
        ...DATOS,
        emisor: { ...DATOS.emisor, cuit: "30-71111111-0" },
      });
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(qrDe(rep.arca!.urlQr).cuit).toBe(30711111110);
    });

    it("el QR lleva el importe del comprobante y el tipo y número informados a ARCA", async () => {
      cargar(comprobanteDb({ FacturaElectronica: FE_AUTORIZADA }));
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(qrDe(rep.arca!.urlQr)).toMatchObject({
        ver: 1,
        ptoVta: 3,
        tipoCmp: 1,
        nroCmp: 45,
        importe: 1350,
        moneda: "PES",
        tipoCodAut: "E",
      });
    });

    it("borde de la medianoche argentina: 02:59:59Z es el día anterior y 03:00:00Z el nuevo (fecha y QR coinciden)", async () => {
      cargar(
        comprobanteDb({
          Fecha: new Date("2026-12-04T02:59:59.000Z"),
          FacturaElectronica: FE_AUTORIZADA,
        }),
      );
      const antes = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(antes.fecha).toBe("2026-12-03");
      expect(qrDe(antes.arca!.urlQr).fecha).toBe("2026-12-03");

      cargar(
        comprobanteDb({
          Fecha: new Date("2026-12-04T03:00:00.000Z"),
          FacturaElectronica: FE_AUTORIZADA,
        }),
      );
      const despues = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(despues.fecha).toBe("2026-12-04");
      expect(qrDe(despues.arca!.urlQr).fecha).toBe("2026-12-04");
    });

    it("vencimiento del CAE en el día correcto: medianoche UTC o medianoche argentina", async () => {
      // Medianoche del servidor en UTC (producción)
      cargar(
        comprobanteDb({
          FacturaElectronica: {
            ...FE_AUTORIZADA,
            CAEFchVto: new Date("2026-12-11T00:00:00.000Z"),
          },
        }),
      );
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).arca!.vencimientoCae).toBe(
        "2026-12-11",
      );

      // Medianoche del servidor en hora Argentina (desarrollo)
      cargar(
        comprobanteDb({
          FacturaElectronica: {
            ...FE_AUTORIZADA,
            CAEFchVto: new Date("2026-12-11T03:00:00.000Z"),
          },
        }),
      );
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).arca!.vencimientoCae).toBe(
        "2026-12-11",
      );
    });

    it("vencimiento del CAE a fin de mes y de año no se corre de día", async () => {
      cargar(
        comprobanteDb({
          FacturaElectronica: {
            ...FE_AUTORIZADA,
            CAEFchVto: new Date("2026-12-31T00:00:00.000Z"),
          },
        }),
      );
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).arca!.vencimientoCae).toBe(
        "2026-12-31",
      );
    });

    it("sin vencimiento informado: vencimientoCae es null y el resto del bloque de ARCA sigue", async () => {
      cargar(
        comprobanteDb({ FacturaElectronica: { ...FE_AUTORIZADA, CAEFchVto: null } }),
      );
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.arca).not.toBeNull();
      expect(rep.arca!.vencimientoCae).toBeNull();
      expect(rep.arca!.cae).toBe("71234567890123");
    });

    it("sin CAE no hay bloque de ARCA ni QR", async () => {
      cargar(comprobanteDb());
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).arca).toBeNull();
    });
  });

  describe("multi-tenant y lecturas", () => {
    it("los renglones se leen sin los eliminados y en el orden en que se cargaron", async () => {
      cargar(comprobanteDb());
      await armarRepresentacion(COMPROBANTE, TENANT);
      const args = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
        select: Record<string, { where?: unknown; orderBy?: unknown }>;
      };

      expect(args.select.DetalleComprobante.where).toEqual({
        EstaEliminado: false,
        TenantId: TENANT,
      });
      expect(args.select.DetalleComprobante.orderBy).toEqual({ Id: "asc" });
      expect(args.select.FormaPago.where).toEqual({
        EstaEliminado: false,
        TenantId: TENANT,
      });
    });

    it("la configuración (logo) se lee solo del comercio y sin eliminadas", async () => {
      cargar(comprobanteDb());
      await armarRepresentacion(COMPROBANTE, TENANT);

      expect(vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0]).toMatchObject({
        where: { TenantId: TENANT, EstaEliminado: false },
      });
    });

    it("otro comercio: el 404 sale antes de leer la foto y la configuración", async () => {
      cargar(null);
      await expect(armarRepresentacion(COMPROBANTE, 999n)).rejects.toMatchObject({
        statusCode: 404,
      });

      const where = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as {
        where: unknown;
      };
      expect(where.where).toEqual({ Id: COMPROBANTE, TenantId: 999n });
      expect(datosImpresionDeComprobante).not.toHaveBeenCalled();
      expect(prisma.configuracion.findFirst).not.toHaveBeenCalled();
    });

    it("la foto se pide con el comercio recibido", async () => {
      cargar(comprobanteDb());
      await armarRepresentacion(COMPROBANTE, 55n);
      expect(datosImpresionDeComprobante).toHaveBeenCalledWith(COMPROBANTE, 55n);
    });
  });

  describe("condición de venta", () => {
    it("pago mixto con cuenta corriente: 'Cuenta corriente'", async () => {
      cargar(comprobanteDb({ FormaPago: [{ TipoPago: 1 }, { TipoPago: 4 }] }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).condicionVenta).toBe(
        "Cuenta corriente",
      );
    });

    it("sin formas de pago (presupuesto, remito): 'Contado'", async () => {
      cargar(comprobanteDb({ TipoComprobante: PRESUPUESTO, FormaPago: [] }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).condicionVenta).toBe(
        "Contado",
      );
    });

    it("transferencia y cheque son contado", async () => {
      cargar(comprobanteDb({ FormaPago: [{ TipoPago: 3 }, { TipoPago: 5 }] }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).condicionVenta).toBe(
        "Contado",
      );
    });
  });

  describe("foto de los datos", () => {
    it("la foto va entera, con su origen EMISION cuando se tomó al emitir", async () => {
      cargar(comprobanteDb());
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);

      expect(rep.datos).toEqual(DATOS);
      expect(rep.datos.origen).toBe("EMISION");
    });

    it("origen ACTUAL (comprobante sin foto) llega a la representación", async () => {
      cargar(comprobanteDb({ TipoComprobante: PRESUPUESTO }));
      vi.mocked(datosImpresionDeComprobante).mockResolvedValue({
        ...DATOS,
        origen: "ACTUAL",
      });
      const rep = await armarRepresentacion(COMPROBANTE, TENANT);
      expect(rep.datos.origen).toBe("ACTUAL");
    });
  });

  it("remito de entrega (SPEC-CALLE-002 D14): no fiscal y sin condición de venta", async () => {
    cargar(comprobanteDb({ TipoComprobante: 12, FormaPago: [] }));
    expect(await armarRepresentacion(COMPROBANTE, TENANT)).toMatchObject({
      tipo: "REMITO DE ENTREGA", letra: null, arca: null, codigoArca: null, condicionVenta: null,
      leyendaNoValida: "Documento no válido como factura",
    });
  });

  describe("recibo de la calle (SPEC-CALLE-003 D8)", () => {
    const recibo = (extra: object = {}) =>
      comprobanteDb({
        TipoComprobante: 7, Total: "1500.00", DetalleComprobante: [],
        FormaPago: [{ TipoPago: 1, Monto: "1000.50" }, { TipoPago: 5, Monto: "499.50" }],
        Comprobante_CuentaCorriente: { RendicionCalleId: 1n, FacturaImputada: null, PedidoB2B: null, ...extra },
      });
    const factura = { Id: 1n, Numero: 25, TipoComprobante: FACTURA_A, Total: "1", Fecha: new Date(), EstaEliminado: false, FacturaElectronica: null };

    it("dice con qué pagó y qué factura, y que no vale como factura", async () => {
      cargar(recibo({ FacturaImputada: factura }));
      expect(await armarRepresentacion(COMPROBANTE, TENANT)).toMatchObject({
        tipo: "RECIBO", letra: null, arca: null, referencia: "Pago de Factura A N.º 00000025",
        medios: [{ medio: "Efectivo", monto: 1000.5 }, { medio: "Transferencia", monto: 499.5 }],
      });
    });

    it("sin factura, dice el pedido o que es a cuenta", async () => {
      cargar(recibo({ PedidoB2B: { NumeroPedido: 123 } }));
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).referencia).toBe("Pago del pedido PED-000123");
      cargar(recibo());
      expect((await armarRepresentacion(COMPROBANTE, TENANT)).referencia).toBe("Pago a cuenta");
    });

    it("los demás comprobantes no traen medios", async () => {
      cargar(comprobanteDb());
      expect(await armarRepresentacion(COMPROBANTE, TENANT)).not.toHaveProperty("medios");
    });
  });
});
