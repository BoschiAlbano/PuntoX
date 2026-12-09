/**
 * Tests de POST /api/cobros/[id]: cobro de una factura pendiente del modo
 * "puesto de caja separado".
 *
 * Lo central:
 * - El cobro entra en la caja abierta por el propio usuario en la sucursal
 *   activa (antes, en cualquier caja abierta del comercio) y una factura de
 *   otra sucursal no se puede cobrar acá.
 * - La factura se autoriza en ARCA al cobrarla (antes nunca se enviaba y
 *   quedaba sin CAE), con el punto de venta de la sucursal donde se emitió, y
 *   un error de ARCA no deshace el cobro.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import {
  autorizarComprobante,
  isFacturacionElectronicaHabilitada,
} from "@/lib/services/facturacion.service";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  autorizarComprobante: vi.fn(),
  isFacturacionElectronicaHabilitada: vi.fn(),
}));
// Se mockea solo la lectura de los datos de impresión (tiene su propio test);
// el resto del módulo sigue real porque lo usa la leyenda fiscal.
vi.mock("@/lib/comprobantes/datosImpresion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comprobantes/datosImpresion")>()),
  datosImpresionDeComprobanteONulo: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const tx = {
    comprobante_Factura: {
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    comprobante: { update: vi.fn() },
    formaPago: { create: vi.fn(async () => ({ Id: BigInt(900) })) },
    formaPago_CtaCte: { create: vi.fn() },
    movimiento: { create: vi.fn() },
    caja: { update: vi.fn() },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      update: vi.fn(),
      create: vi.fn(),
    },
  };
  return {
    default: {
      usuario: { findFirst: vi.fn() },
      caja: { findFirst: vi.fn() },
      comprobante: { findFirst: vi.fn() },
      persona_Cliente: { findFirst: vi.fn() },
      facturaElectronica: { findUnique: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});

const SUCURSAL = BigInt(3);
const OTRA_SUCURSAL = BigInt(7);

function facturaPendiente(overrides: Record<string, unknown> = {}) {
  return {
    Id: BigInt(55),
    Numero: BigInt(12),
    TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    Total: 1000,
    SubTotal: 1000,
    Descuento: 0,
    Fecha: new Date("2026-12-02T12:00:00Z"),
    SucursalId: SUCURSAL,
    Comprobante_Factura: {
      Id: BigInt(55),
      ClienteId: BigInt(1),
      Estado: ESTADO_FACTURA.PENDIENTE,
      Persona_Cliente: {
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        Persona: { Id: BigInt(1), Nombre: "Consumidor", Apellido: "Final", Dni: null },
      },
    },
    DetalleComprobante: [],
    ...overrides,
  };
}

/** Datos de impresión como los devuelve el módulo (SPEC-COMP-001). */
const datosImpresionFalsos = {
  version: 1 as const,
  tomadaEn: "2026-12-03T12:00:00.000Z",
  emisor: {
    razonSocial: "Kiosco SRL",
    nombreFantasia: null,
    cuit: "30712345678",
    condicionIva: "IVA Responsable Inscripto",
    ingresosBrutos: null,
    inicioActividades: null,
    domicilio: "Av. Siempre Viva 742",
    telefono: null,
  },
  sucursal: { nombre: "Centro", direccion: null, domicilioFiscal: null },
  receptor: null,
  leyendaFiscal: null,
  pie: null,
  origen: "EMISION" as const,
};

function cobrar(body: unknown = { formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }] }) {
  const req = new NextRequest("http://localhost:3000/api/cobros/55", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ id: "55" }) });
}

describe("POST /api/cobros/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: { id: "auth-1" } as any,
      sucursalId: 3,
      isSuperAdmin: false,
      permissions: ["caja:set"],
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({
      Id: BigInt(10),
      SucursalId: SUCURSAL,
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaPendiente() as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);
  });

  it("retorna 403 sin permiso de caja", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await cobrar();
    expect(res.status).toBe(403);
  });

  it("retorna 400 si los pagos no suman el total", async () => {
    const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }] });
    expect(res.status).toBe(400);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  describe("caja del cobro", () => {
    it("busca la caja abierta por el usuario en la sucursal activa", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      await cobrar();
      expect(prisma.caja.findFirst).toHaveBeenCalledWith({
        where: {
          TenantId: BigInt(1),
          UsuarioAperturaId: BigInt(1),
          EstaEliminado: false,
          FechaCierre: null,
          UsuarioCierreId: null,
          SucursalId: SUCURSAL,
        },
      });
    });

    it("sin sucursal activa usa la predeterminada del usuario (P5)", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
        Sucursales: [{ SucursalId: SUCURSAL }],
      } as any);
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        usuarioId: 1,
        user: { id: "auth-1" } as any,
        sucursalId: 0,
        isSuperAdmin: false,
        permissions: ["caja:set"],
      } as any);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

      await cobrar();
      const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
      expect(where).toMatchObject({
        UsuarioAperturaId: BigInt(1),
        SucursalId: SUCURSAL,
      });
    });

    it("retorna 400 si el usuario no tiene una caja abierta en la sucursal", async () => {
      vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toMatch(/caja abierta en esta sucursal/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("no deja cobrar una factura de otra sucursal", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        facturaPendiente({ SucursalId: OTRA_SUCURSAL }) as any,
      );

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toMatch(/otra sucursal/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("registra el movimiento en la caja del usuario y a su nombre", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      let movimiento: any;
      vi.mocked(prisma.$transaction).mockImplementationOnce(async (fn: any) =>
        fn({
          comprobante_Factura: {
            update: vi.fn(),
            updateMany: vi.fn(async () => ({ count: 1 })),
          },
          comprobante: { update: vi.fn() },
          formaPago: { create: vi.fn(async () => ({ Id: BigInt(900) })) },
          formaPago_CtaCte: { create: vi.fn() },
          movimiento: {
            create: vi.fn(async (args: any) => {
              movimiento = args.data;
            }),
          },
          caja: { update: vi.fn() },
          detalleCaja: { findFirst: vi.fn(async () => null), update: vi.fn(), create: vi.fn() },
        }),
      );

      const res = await cobrar();

      expect(res.status).toBe(200);
      expect(movimiento).toMatchObject({
        CajaId: BigInt(10),
        UsuarioId: BigInt(1),
        SucursalId: SUCURSAL,
      });
    });
  });

  it("autoriza la factura en ARCA al cobrarla, con la sucursal donde se emitió", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
    });
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({ PuntoVenta: 4 } as any);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(1), SUCURSAL);
    expect(data.cobro).toMatchObject({
      arcaStatus: "AUTORIZADO",
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
      puntoVenta: 4,
    });
  });

  it("usa la sucursal de la caja si la factura no tiene sucursal", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      facturaPendiente({ SucursalId: null }) as any,
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" });
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);

    await cobrar();
    expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(1), SUCURSAL);
  });

  it("si ARCA rechaza, el cobro queda hecho y devuelve el error", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "10016: fecha anterior al último comprobante",
    });

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.cobro.arcaStatus).toBe("RECHAZADO");
    expect(data.cobro.arcaErrores).toContain("10016");
    expect(data.cobro.cae).toBeUndefined();
  });

  it("si ARCA tira una excepción, el cobro igual responde 200 con el aviso", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("ECONNRESET"));

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.cobro.arcaStatus).toBe("RECHAZADO");
    expect(data.cobro.arcaErrores).toMatch(/reintentala desde Caja/);
  });

  it("no llama a ARCA si el comercio no tiene la facturación electrónica habilitada", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(data.cobro.arcaStatus).toBeNull();
  });

  it("no llama a ARCA si al cobrar se pasa a cobro de cuenta corriente", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const res = await cobrar({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
      tipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
    });

    expect(res.status).toBe(200);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  describe("datosImpresion (Tarea 5)", () => {
    it("la respuesta cobro incluye datosImpresion tal como lo da el módulo", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.cobro.datosImpresion).toEqual(datosImpresionFalsos);
      // Lo demás del cobro sigue igual
      expect(data.cobro).toMatchObject({ comprobanteId: 55, total: 1000 });
    });

    it("los pide con el Id de la factura y el tenant de la sesión (R7)", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

      await cobrar();

      expect(datosImpresionDeComprobanteONulo).toHaveBeenCalledTimes(1);
      expect(datosImpresionDeComprobanteONulo).toHaveBeenCalledWith(BigInt(55), BigInt(1));
    });

    it("los calcula DESPUÉS de autorizar en ARCA, para traer la foto retomada", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "76123456789012",
        caeFchVto: "20261212",
        cbteNumero: 48,
      });
      vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({ PuntoVenta: 4 } as any);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(autorizarComprobante).toHaveBeenCalledTimes(1);
      const ordenArca = vi.mocked(autorizarComprobante).mock.invocationCallOrder[0];
      const ordenDatos = vi.mocked(datosImpresionDeComprobanteONulo).mock.invocationCallOrder[0];
      expect(ordenDatos).toBeGreaterThan(ordenArca);
      expect(data.cobro.datosImpresion).toEqual(datosImpresionFalsos);
    });

    it("si ARCA rechaza, igual devuelve datosImpresion junto al rechazo", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        errores: "10016: fecha anterior al último comprobante",
      });

      const data = await (await cobrar()).json();

      expect(data.cobro.arcaStatus).toBe("RECHAZADO");
      expect(data.cobro.datosImpresion).toEqual(datosImpresionFalsos);
    });

    it("si el módulo devuelve null, el cobro responde 200 con datosImpresion: null", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.cobro).toHaveProperty("datosImpresion", null);
    });

    it("no devuelve leyendaFiscal suelta: la leyenda viaja dentro de datosImpresion", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      const data = await (await cobrar()).json();
      expect(data.cobro).not.toHaveProperty("leyendaFiscal");
      expect(data.cobro.datosImpresion).toHaveProperty("leyendaFiscal");
    });

    it("si el cobro no se hace (400), no calcula los datos de impresión", async () => {
      const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }] });

      expect(res.status).toBe(400);
      expect(datosImpresionDeComprobanteONulo).not.toHaveBeenCalled();
    });
  });

  // SPEC-COR-001, Tarea 6 (A14, D9): la factura se reclama con un updateMany
  // condicional como primera escritura de la transacción.
  describe("una sola confirmación del cobro (A14, D9)", () => {
    function armarTx(count: number) {
      return {
        comprobante_Factura: {
          update: vi.fn(),
          updateMany: vi.fn(async () => ({ count })),
        },
        comprobante: { update: vi.fn() },
        formaPago: { create: vi.fn(async () => ({ Id: BigInt(900) })) },
        formaPago_CtaCte: { create: vi.fn() },
        movimiento: { create: vi.fn() },
        caja: { update: vi.fn() },
        detalleCaja: { findFirst: vi.fn(async () => null), update: vi.fn(), create: vi.fn() },
      };
    }

    /** Todas las escrituras de tx salvo el updateMany de reclamo. */
    function otrasEscrituras(tx: ReturnType<typeof armarTx>) {
      return [
        tx.comprobante_Factura.update,
        tx.comprobante.update,
        tx.formaPago.create,
        tx.formaPago_CtaCte.create,
        tx.movimiento.create,
        tx.caja.update,
        tx.detalleCaja.update,
        tx.detalleCaja.create,
      ];
    }

    function usarTx(tx: ReturnType<typeof armarTx>) {
      vi.mocked(prisma.$transaction).mockImplementationOnce(async (fn: any) => fn(tx));
    }

    const conCtaCteYCambios = {
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
        { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 600 },
      ],
      clienteId: 9,
      tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_A,
    };

    beforeEach(() => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" });
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({
        ActivarCtaCte: true,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
      } as any);
    });

    it("con count 0 responde 409 'Este comprobante ya fue cobrado'", async () => {
      usarTx(armarTx(0));

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(409);
      expect(data.error.message).toBe("Este comprobante ya fue cobrado");
    });

    it("con count 0 no crea pagos, movimientos ni toca la caja", async () => {
      const tx = armarTx(0);
      usarTx(tx);

      await cobrar(conCtaCteYCambios);

      expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.formaPago_CtaCte.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
      expect(tx.caja.update).not.toHaveBeenCalled();
      expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
      expect(tx.detalleCaja.update).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    });

    it("con count 0 no cambia el cliente ni el tipo de comprobante", async () => {
      const tx = armarTx(0);
      usarTx(tx);

      await cobrar(conCtaCteYCambios);

      expect(tx.comprobante_Factura.update).not.toHaveBeenCalled();
      expect(tx.comprobante.update).not.toHaveBeenCalled();
    });

    it("con count 0 no autoriza en ARCA ni calcula datos de impresión", async () => {
      usarTx(armarTx(0));

      await cobrar();

      expect(autorizarComprobante).not.toHaveBeenCalled();
      expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
      expect(datosImpresionDeComprobanteONulo).not.toHaveBeenCalled();
    });

    it("el reclamo filtra por Id y Estado PENDIENTE y pasa a CONFIRMADO", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      await cobrar();

      expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledWith({
        where: { Id: BigInt(55), Estado: ESTADO_FACTURA.PENDIENTE },
        data: { Estado: ESTADO_FACTURA.CONFIRMADO },
      });
    });

    it("el updateMany se llama antes que cualquier otra escritura de la transacción", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      const res = await cobrar(conCtaCteYCambios);
      expect(res.status).toBe(200);

      const ordenReclamo = tx.comprobante_Factura.updateMany.mock.invocationCallOrder[0];
      const escrituras = otrasEscrituras(tx);
      // El caso de prueba dispara cliente, tipo, pagos, ctacte, movimiento y caja
      const llamadas = escrituras.flatMap((fn) => fn.mock.invocationCallOrder);
      expect(llamadas.length).toBeGreaterThanOrEqual(6);
      for (const orden of llamadas) {
        expect(ordenReclamo).toBeLessThan(orden);
      }
    });

    it("con count 1 el flujo es el de siempre: pagos, movimiento y caja", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      const res = await cobrar({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
          { tipoPago: TIPO_PAGO.TARJETA, monto: 600 },
        ],
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.cobro).toMatchObject({ comprobanteId: 55, total: 1000 });
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx.caja.update).toHaveBeenCalledTimes(2);
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(2);
    });

    it("con count 1 y CtaCte crea el vínculo a nombre del cliente nuevo", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      const res = await cobrar(conCtaCteYCambios);

      expect(res.status).toBe(200);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
        data: { Id: BigInt(900), ClienteId: BigInt(9) },
      });
      expect(tx.comprobante_Factura.update).toHaveBeenCalledWith({
        where: { Id: BigInt(55) },
        data: { ClienteId: BigInt(9) },
      });
      expect(tx.comprobante.update).toHaveBeenCalledWith({
        where: { Id: BigInt(55) },
        data: { TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_A },
      });
    });

    it("ya no confirma la factura con un update al final de la transacción", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      await cobrar();

      // Sin cambio de cliente, comprobante_Factura.update no se usa para nada
      expect(tx.comprobante_Factura.update).not.toHaveBeenCalled();
    });

    it("dos cobros del mismo comprobante: uno confirma y el otro recibe 409 sin escribir", async () => {
      // El estado de la factura vive en la base: el primer reclamo lo gana
      let pendiente = true;
      const crear = () => {
        const tx = armarTx(1);
        tx.comprobante_Factura.updateMany = vi.fn(async () => {
          const count = pendiente ? 1 : 0;
          pendiente = false;
          return { count };
        });
        return tx;
      };
      const tx1 = crear();
      const tx2 = crear();
      usarTx(tx1);
      usarTx(tx2);

      const res1 = await cobrar();
      const res2 = await cobrar();

      expect(res1.status).toBe(200);
      expect(res2.status).toBe(409);
      expect(tx1.formaPago.create).toHaveBeenCalledTimes(1);
      expect(tx1.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx2.formaPago.create).not.toHaveBeenCalled();
      expect(tx2.movimiento.create).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001 Tarea 8 (D8, R10): el cobro busca la caja con buscarCajaAbierta
// en la sucursal del header o, si no viene, la EsDefault del usuario.
// ---------------------------------------------------------------------------
describe("POST /api/cobros/[id]: caja por sucursal (D8, R10)", () => {
  const MENSAJE_OTRA = "Tu caja está abierta en Sucursal Norte: cambiá a esa sucursal";
  const DEFAULT = BigInt(8);

  /** `caja.findFirst` según la consulta: en la sucursal (`SucursalId` = valor) o en otra (`{ not }`). */
  function cajas(opciones: { enSucursal?: unknown; enOtra?: unknown }) {
    vi.mocked(prisma.caja.findFirst).mockImplementation((async (args: any) =>
      args.where.SucursalId?.not !== undefined
        ? (opciones.enOtra ?? null)
        : (opciones.enSucursal ?? null)) as any);
  }

  const sinHeader = () =>
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: { id: "auth-1" } as any,
      sucursalId: undefined,
      isSuperAdmin: false,
      permissions: ["caja:set"],
    } as any);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: { id: "auth-1" } as any,
      sucursalId: 3,
      isSuperAdmin: false,
      permissions: ["caja:set"],
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Sucursales: [{ SucursalId: DEFAULT }],
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaPendiente() as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);
  });

  it("caja abierta en otra sucursal: 400 con el mensaje del helper, sin transacción ni escrituras", async () => {
    cajas({ enOtra: { Id: BigInt(20), SucursalId: OTRA_SUCURSAL, Sucursal: { Nombre: "Sucursal Norte" } } });

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe(MENSAJE_OTRA);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.comprobante.findFirst).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("caja en la sucursal del header: la busca con esa sucursal, una sola consulta, sin leer la sucursal del usuario", async () => {
    cajas({ enSucursal: { Id: BigInt(10), SucursalId: SUCURSAL } });

    const res = await cobrar();

    expect(res.status).toBe(200);
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({
      TenantId: BigInt(1),
      UsuarioAperturaId: BigInt(1),
      SucursalId: SUCURSAL,
    });
  });

  it("sin ninguna caja abierta: su mensaje de siempre, sin transacción", async () => {
    cajas({});

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe(
      "No tenés una caja abierta en esta sucursal. Abrí la caja antes de cobrar.",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin header usa la sucursal EsDefault del usuario y cobra en su caja", async () => {
    sinHeader();
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      facturaPendiente({ SucursalId: DEFAULT }) as any,
    );
    cajas({ enSucursal: { Id: BigInt(11), SucursalId: DEFAULT } });

    const res = await cobrar();

    expect(res.status).toBe(200);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({ UsuarioAperturaId: BigInt(1), SucursalId: DEFAULT });
  });

  it("sin header y con la caja en otra sucursal que la EsDefault: 400 con el aviso del helper", async () => {
    sinHeader();
    cajas({ enOtra: { Id: BigInt(20), SucursalId: OTRA_SUCURSAL, Sucursal: { Nombre: "Sucursal Norte" } } });

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe(MENSAJE_OTRA);
    expect(vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where).toMatchObject({
      SucursalId: DEFAULT,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin header y sin sucursal EsDefault: 400 'No tenés una sucursal asignada' y no busca caja", async () => {
    sinHeader();
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Sucursales: [] } as any);
    cajas({ enSucursal: { Id: BigInt(10), SucursalId: SUCURSAL } });

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe("No tenés una sucursal asignada");
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin header y usuario no encontrado: también 400 'No tenés una sucursal asignada'", async () => {
    sinHeader();
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe("No tenés una sucursal asignada");
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });
});
