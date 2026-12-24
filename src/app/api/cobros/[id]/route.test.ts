/**
 * Tests de POST /api/cobros/[id]: cobro de una factura pendiente del modo
 * "puesto de caja separado".
 *
 * Lo central:
 * - SPEC-CAJA-001 T10B: dentro de la transacción, primero el timeout de locks,
 *   después la autorización + lock de sucursal + caja abierta (`exigirCajaParaEscritura`),
 *   después el reclamo condicional de la factura y recién ahí las escrituras. La
 *   caja ya no se busca antes de la transacción.
 * - Una factura se cobra en la sucursal donde se emitió; la parte a crédito
 *   (cuenta corriente) no suma a la caja; el cobro se hace una sola vez.
 * - La factura se autoriza en ARCA al cobrarla (después del commit, nunca bajo
 *   lock), con el punto de venta de la sucursal donde se emitió, y un error de
 *   ARCA no deshace el cobro.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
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
vi.mock("@/lib/caja/sesionCaja", () => ({
  exigirCajaParaEscritura: vi.fn(),
}));
vi.mock("@/lib/db/lock", () => ({
  configurarTimeoutLocks: vi.fn(),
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
    comprobante: { update: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn(async () => ({ Id: BigInt(900) })) },
    formaPago_CtaCte: { create: vi.fn() },
    movimiento: { create: vi.fn() },
    caja: { updateMany: vi.fn(async () => ({ count: 1 })), count: vi.fn(async () => 1) },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      update: vi.fn(),
      create: vi.fn(),
    },
  };
  return {
    default: {
      usuario: { findFirst: vi.fn() },
      comprobante: { findFirst: vi.fn() },
      persona_Cliente: { findFirst: vi.fn() },
      facturaElectronica: { findUnique: vi.fn(), findFirst: vi.fn() },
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

/** Transacción de mentira con todas las escrituras del cobro. */
function armarTx(count = 1) {
  return {
    comprobante_Factura: { update: vi.fn(), updateMany: vi.fn(async () => ({ count })) },
    comprobante: { update: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn(async () => ({ Id: BigInt(900) })) },
    formaPago_CtaCte: { create: vi.fn() },
    movimiento: { create: vi.fn() },
    caja: { updateMany: vi.fn(async () => ({ count: 1 })), count: vi.fn(async () => 1) },
    detalleCaja: { findFirst: vi.fn(async () => null), update: vi.fn(), create: vi.fn() },
  };
}
type TxCobro = ReturnType<typeof armarTx>;

const usarTx = (tx: TxCobro) =>
  vi.mocked(prisma.$transaction).mockImplementationOnce(async (fn: any) => fn(tx));

/** Todas las escrituras de tx salvo el reclamo de la factura. */
function otrasEscrituras(tx: TxCobro) {
  return [
    tx.caja.updateMany,
    tx.caja.count,
    tx.comprobante_Factura.update,
    tx.comprobante.update,
    tx.comprobante.updateMany,
    tx.formaPago.create,
    tx.formaPago_CtaCte.create,
    tx.movimiento.create,
    tx.detalleCaja.update,
    tx.detalleCaja.create,
  ];
}

/** Estado base de cada test: contexto con sucursal 3, sesión con caja 10, factura pendiente. */
function estadoBase() {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: 1,
    user: { id: "auth-1" } as any,
    sucursalId: 3,
    isSuperAdmin: false,
    permissions: ["caja:set"],
  } as any);
  vi.mocked(configurarTimeoutLocks).mockResolvedValue(undefined);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
    caja: { Id: BigInt(10), SucursalId: SUCURSAL },
  } as any);
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaPendiente() as any);
  vi.mocked(prisma.persona_Cliente.findFirst).mockReset();
  vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);
}

describe("POST /api/cobros/[id]", () => {
  beforeEach(estadoBase);

  it("retorna 403 sin permiso de caja", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await cobrar();
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("retorna 400 si los pagos no suman el total", async () => {
    const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }] });
    expect(res.status).toBe(400);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  describe("caja y autorización del cobro (T10B)", () => {
    it("resuelve la sesión dentro de la transacción con la sucursal del contexto y el permiso de caja", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

      const res = await cobrar();

      expect(res.status).toBe(200);
      expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
        tenantId: BigInt(1),
        usuarioId: BigInt(1),
        sucursalId: SUCURSAL,
      });
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][2]).toEqual({
        permisoDominio: "caja:set",
      });
      expect(vi.mocked(prisma.$transaction).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(exigirCajaParaEscritura).mock.invocationCallOrder[0],
      );
    });

    it("la transacción lleva timeout de 30 s", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      await cobrar();
      expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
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

      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toMatchObject({
        sucursalId: SUCURSAL,
      });
    });

    it("sin sucursal activa ni predeterminada: 400 'No tenés una sucursal asignada' y no abre la transacción", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        usuarioId: 1,
        user: { id: "auth-1" } as any,
        sucursalId: undefined,
        isSuperAdmin: false,
        permissions: ["caja:set"],
      } as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Sucursales: [] } as any);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error.message).toBe("No tenés una sucursal asignada");
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("sin header y usuario no encontrado: también 400 'No tenés una sucursal asignada'", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        usuarioId: 1,
        user: { id: "auth-1" } as any,
        sucursalId: undefined,
        isSuperAdmin: false,
        permissions: ["caja:set"],
      } as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

      const res = await cobrar();

      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toBe("No tenés una sucursal asignada");
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("sin caja abierta en la sucursal: 409, sin escrituras, sin ARCA ni datos de impresión", async () => {
      const tx = armarTx();
      usarTx(tx);
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("No hay una caja abierta en esta sucursal"),
      );

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(409);
      expect(data.error.message).toBe("No hay una caja abierta en esta sucursal");
      expect(tx.comprobante_Factura.updateMany).not.toHaveBeenCalled();
      for (const escritura of otrasEscrituras(tx)) expect(escritura).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
      expect(datosImpresionDeComprobanteONulo).not.toHaveBeenCalled();
    });

    it("403 si el usuario no puede operar la caja de la sucursal (sin permisos): no escribe nada", async () => {
      const tx = armarTx();
      usarTx(tx);
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
      );

      const res = await cobrar();

      expect(res.status).toBe(403);
      expect(tx.comprobante_Factura.updateMany).not.toHaveBeenCalled();
      for (const escritura of otrasEscrituras(tx)) expect(escritura).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("caja cerrada entre la autorización y la escritura (0 filas): 409 y no crea pagos ni movimiento", async () => {
      const tx = armarTx();
      tx.caja.updateMany.mockResolvedValue({ count: 0 });
      usarTx(tx);

      const res = await cobrar();

      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toMatch(/caja se cerró/);
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("el acumulador de la caja se actualiza con condición de tenant, sucursal y FechaCierre null", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      const tx = armarTx();
      usarTx(tx);

      await cobrar();

      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: {
          Id: BigInt(10),
          TenantId: BigInt(1),
          SucursalId: SUCURSAL,
          FechaCierre: null,
        },
        data: { TotalEntradaEfectivo: { increment: 1000 } },
      });
    });

    it("no deja cobrar una factura de otra sucursal: 409, sin transacción ni ARCA", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        facturaPendiente({ SucursalId: OTRA_SUCURSAL }) as any,
      );

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(409);
      expect(data.error.message).toMatch(/otra sucursal/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("registra el movimiento con la caja de la sesión, la sucursal del cobro y el operador", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar();

      expect(res.status).toBe(200);
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect((tx.movimiento.create.mock.calls[0][0] as any).data).toMatchObject({
        CajaId: BigInt(10),
        TenantId: BigInt(1),
        UsuarioId: BigInt(1),
        SucursalId: SUCURSAL,
        ComprobanteId: BigInt(55),
        Monto: 1000,
        TipoMovimiento: 1,
      });
    });

    it("el operador del movimiento es quien cobra, aunque la caja la haya abierto otro (COMPARTIDA)", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        usuarioId: 5,
        user: { id: "auth-5" } as any,
        sucursalId: 3,
        isSuperAdmin: false,
        permissions: ["caja:set"],
      } as any);
      vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
        caja: { Id: BigInt(10), SucursalId: SUCURSAL, UsuarioAperturaId: BigInt(1) },
      } as any);
      const tx = armarTx();
      usarTx(tx);

      await cobrar();

      expect((tx.movimiento.create.mock.calls[0][0] as any).data.UsuarioId).toBe(BigInt(5));
    });
  });

  it("autoriza la factura en ARCA al cobrarla, con la sucursal donde se emitió", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
      estadoVisible: "Sí",
      intentoId: BigInt(12),
    });
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({ PuntoVenta: 4 } as any);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(1), SUCURSAL, {
      procesoOrigen: "COBRO",
      usuarioId: BigInt(1),
    });
    expect(data.cobro).toMatchObject({
      arcaStatus: "AUTORIZADO",
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
      puntoVenta: 4,
    });
    expect(data.cobro.fiscal).toEqual({
      estadoVisible: "Sí",
      mensaje: "El cobro quedó registrado y la factura fue autorizada por ARCA.",
      cae: "76123456789012",
      cbteNumero: 48,
      intentoId: 12,
    });
  });

  it("usa la sucursal del contexto si la factura no tiene sucursal (histórica)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      facturaPendiente({ SucursalId: null }) as any,
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "1",
      estadoVisible: "Sí",
    });
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);

    await cobrar();
    expect(autorizarComprobante).toHaveBeenCalledWith(
      BigInt(55),
      BigInt(1),
      SUCURSAL,
      expect.any(Object),
    );
  });

  it("si ARCA rechaza (confirmado), el cobro queda hecho y devuelve `Rechazada` con el error", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "10016: fecha anterior al último comprobante",
      estadoVisible: "Rechazada",
      motivo: "RECHAZO_ARCA",
    });

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.cobro.arcaStatus).toBe("RECHAZADO");
    expect(data.cobro.arcaErrores).toContain("10016");
    expect(data.cobro.cae).toBeUndefined();
    expect(data.cobro.fiscal).toMatchObject({
      estadoVisible: "Rechazada",
      motivo: "RECHAZO_ARCA",
      mensaje: expect.stringContaining("ARCA rechazó la factura: 10016"),
    });
  });

  describe("si ARCA tira una excepción, el cobro igual responde 200 con el estado real", () => {
    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockRejectedValue(new Error("ECONNRESET"));
    });
    afterEach(() => vi.mocked(console.error).mockRestore());

    it("con la factura electrónica ya reservada: `Por verificar`, nunca RECHAZADO", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue({
        Estado: "PENDIENTE",
        EstadoTecnico: "RESULTADO_INCIERTO",
        CAE: null,
        CAEFchVto: null,
        CbteNumero: 49,
        IntentoVigenteId: BigInt(7),
      } as any);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.cobro.arcaStatus).toBe("PENDIENTE");
      expect(data.cobro.fiscal).toMatchObject({ estadoVisible: "Por verificar", intentoId: 7 });
      expect(data.cobro.fiscal.mensaje).toContain("quedó por verificar en ARCA");
      expect(data.cobro.cbteNumero).toBeUndefined();
    });

    it("sin factura electrónica (no se envió nada): `No` con detalle", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);

      const data = await (await cobrar()).json();

      expect(data.cobro.fiscal.estadoVisible).toBe("No");
      expect(data.cobro.fiscal.mensaje).toContain("antes de enviarla a ARCA");
      expect(data.cobro.arcaStatus).toBe("PENDIENTE");
    });
  });

  it("un corte de red (resultado incierto) se informa `Por verificar`, no como un rechazo", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores:
        "Error de conexión con ARCA/AFIP: ETIMEDOUT. El comprobante quedó PENDIENTE de verificación en ARCA.",
      facturaElectronicaId: 40n,
      estadoVisible: "Por verificar",
      motivo: "RESULTADO_INCIERTO",
      intentoId: BigInt(3),
    } as any);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.cobro.arcaStatus).toBe("PENDIENTE");
    expect(data.cobro.fiscal).toEqual({
      estadoVisible: "Por verificar",
      mensaje:
        "El cobro quedó registrado; la factura quedó por verificar en ARCA. No la vuelvas a emitir: verificala desde Caja.",
      intentoId: 3,
      motivo: "RESULTADO_INCIERTO",
    });
  });

  it("ARCA se llama DESPUÉS de que termina la transacción, nunca bajo lock", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({ PuntoVenta: 4 } as any);
    let enTransaccion = false;
    const estadoAlLlamarArca: boolean[] = [];
    vi.mocked(autorizarComprobante).mockImplementation(async () => {
      estadoAlLlamarArca.push(enTransaccion);
      return { success: true, cae: "1", estadoVisible: "Sí" };
    });
    vi.mocked(prisma.$transaction).mockImplementationOnce(async (fn: any) => {
      enTransaccion = true;
      try {
        return await fn(armarTx());
      } finally {
        enTransaccion = false;
      }
    });

    const res = await cobrar();

    expect(res.status).toBe(200);
    expect(estadoAlLlamarArca).toEqual([false]);
    expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledTimes(1);
  });

  it("ARCA pendiente o caída no deshace ni repite el pago: la transacción corre una sola vez", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "PENDIENTE de confirmación",
      estadoVisible: "Por verificar",
    });
    const tx = armarTx();
    usarTx(tx);

    const res = await cobrar();

    expect(res.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
  });

  it("no llama a ARCA si el comercio no tiene la facturación electrónica habilitada", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(data.cobro.arcaStatus).toBeNull();
    expect(data.cobro.fiscal.estadoVisible).toBe("No aplica");
  });

  it("no llama a ARCA si al cobrar se pasa a cobro de cuenta corriente", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const res = await cobrar({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
      tipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
    });

    expect(res.status).toBe(200);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    const data = await res.json();
    expect(data.cobro.fiscal.estadoVisible).toBe("No aplica");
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
        estadoVisible: "Sí",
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
        estadoVisible: "Rechazada",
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

  // SPEC-COR-001 Tarea 6 (A14, D9) + SPEC-CAJA-001 T10B: la factura se reclama
  // con un updateMany condicional (Id, Estado, tenant y sucursal) como primera
  // escritura de la transacción, después de timeout y autorización.
  describe("una sola confirmación del cobro (A14, D9, T10B)", () => {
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
      for (const escritura of otrasEscrituras(tx)) expect(escritura).not.toHaveBeenCalled();
      expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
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

    it("el reclamo filtra por Id, Estado PENDIENTE, comercio y sucursal de la factura, y pasa a CONFIRMADO", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      await cobrar();

      expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledWith({
        where: {
          Id: BigInt(55),
          Estado: ESTADO_FACTURA.PENDIENTE,
          Comprobante: { TenantId: BigInt(1), SucursalId: SUCURSAL },
        },
        data: { Estado: ESTADO_FACTURA.CONFIRMADO },
      });
    });

    it("orden dentro de la transacción: timeout -> autorización/caja -> reclamo -> escrituras", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      const res = await cobrar(conCtaCteYCambios);
      expect(res.status).toBe(200);

      const orden = (fn: { mock: { invocationCallOrder: number[] } }) =>
        fn.mock.invocationCallOrder[0];
      const ordenTimeout = orden(vi.mocked(configurarTimeoutLocks));
      const ordenAuth = orden(vi.mocked(exigirCajaParaEscritura));
      const ordenReclamo = orden(tx.comprobante_Factura.updateMany);

      expect(orden(vi.mocked(prisma.$transaction))).toBeLessThan(ordenTimeout);
      expect(ordenTimeout).toBeLessThan(ordenAuth);
      expect(ordenAuth).toBeLessThan(ordenReclamo);
      // El caso dispara cliente, tipo, pagos, cta cte, movimiento, caja y detalle
      const llamadas = otrasEscrituras(tx).flatMap((fn) => fn.mock.invocationCallOrder);
      expect(llamadas.length).toBeGreaterThanOrEqual(6);
      for (const o of llamadas) expect(ordenReclamo).toBeLessThan(o);
    });

    it("el timeout de locks se configura con el tx de la transacción", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      await cobrar();

      expect(vi.mocked(configurarTimeoutLocks).mock.calls[0][0]).toBe(tx);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
    });

    it("con count 1 el flujo es el de siempre: pagos, movimiento y caja", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      const res = await cobrar({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
          { tipoPago: TIPO_PAGO.TARJETA, monto: 600, tipoTarjeta: "CREDITO" },
        ],
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.cobro).toMatchObject({ comprobanteId: 55, total: 1000 });
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      // Una sola sentencia para los acumuladores, con un campo por medio
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect((tx.caja.updateMany.mock.calls[0][0] as any).data).toEqual({
        TotalEntradaEfectivo: { increment: 400 },
        TotalEntradaTarjeta: { increment: 600 },
      });
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(2);
    });

    it("dos líneas del mismo medio suman una sola vez por acumulador y por DetalleCaja", async () => {
      const tx = armarTx(1);
      usarTx(tx);

      const res = await cobrar({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 700 },
        ],
      });

      expect(res.status).toBe(200);
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect((tx.caja.updateMany.mock.calls[0][0] as any).data).toEqual({
        TotalEntradaEfectivo: { increment: 1000 },
      });
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
      expect(tx.detalleCaja.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 1000 }),
      });
    });

    it("con count 1, cambio de cliente desde Consumidor Final y CtaCte: la factura y el crédito quedan con el MISMO cliente", async () => {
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

    it("dos cobros de la misma factura: uno confirma y el otro recibe 409 por reclamo sin filas, sin escribir", async () => {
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
      expect((await res2.json()).error.message).toBe("Este comprobante ya fue cobrado");
      expect(tx1.formaPago.create).toHaveBeenCalledTimes(1);
      expect(tx1.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx2.formaPago.create).not.toHaveBeenCalled();
      expect(tx2.movimiento.create).not.toHaveBeenCalled();
      expect(tx2.caja.updateMany).not.toHaveBeenCalled();
      // El segundo no autoriza ARCA: solo el cobro ganador lo hace
      expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    });
  });

  describe("rollback total", () => {
    it("si falla una escritura, responde error, no autoriza en ARCA ni arma el ticket", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      const tx = armarTx(1);
      tx.movimiento.create.mockRejectedValue(new Error("fallo de base"));
      usarTx(tx);

      const res = await cobrar();

      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(autorizarComprobante).not.toHaveBeenCalled();
      expect(datosImpresionDeComprobanteONulo).not.toHaveBeenCalled();
    });

    it("si el lock de sucursal vence (409), no queda nada escrito ni se llama a ARCA", async () => {
      const tx = armarTx(1);
      usarTx(tx);
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("La caja está ocupada, reintentá"),
      );

      const res = await cobrar();

      expect(res.status).toBe(409);
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T02 (caracterización), ajustada por T10B: el cobro de una factura
// diferida (PuestoCajaSeparado) se decide por Comprobante_Factura.Estado
// (comercial), nunca por FacturaElectronica.Estado (fiscal); el crédito en
// cuenta corriente se distingue por FormaPago_CtaCte pero ya no suma a la caja.
// ---------------------------------------------------------------------------
describe("POST /api/cobros/[id]: estado comercial vs fiscal, cuenta corriente, sucursal y locks (T02 + T10B)", () => {
  /** Factura pendiente de un cliente con cuenta corriente habilitada. */
  const facturaConCtaCte = (limite?: number) =>
    facturaPendiente({
      Comprobante_Factura: {
        Id: BigInt(55),
        ClienteId: BigInt(1),
        Estado: ESTADO_FACTURA.PENDIENTE,
        Persona_Cliente: {
          ActivarCtaCte: true,
          TieneLimiteCompra: limite !== undefined,
          MontoMaximoCtaCte: limite ?? 0,
          Persona: { Id: BigInt(1), Nombre: "Ana", Apellido: "Pérez", Dni: "30111222" },
        },
      },
    });

  beforeEach(() => {
    estadoBase();
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
  });

  describe("estado comercial (Comprobante_Factura.Estado) vs estado fiscal (FacturaElectronica.Estado)", () => {
    it.each([
      ["CONFIRMADO", ESTADO_FACTURA.CONFIRMADO],
      ["ANULADO", ESTADO_FACTURA.ANULADO],
    ])(
      "una factura %s no se cobra: 400 'El comprobante no está en estado pendiente' y no abre la transacción",
      async (_nombre, estado) => {
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
          facturaPendiente({
            Comprobante_Factura: { ...facturaPendiente().Comprobante_Factura, Estado: estado },
          }) as any,
        );

        const res = await cobrar();

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "El comprobante no está en estado pendiente" });
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it("un comprobante sin Comprobante_Factura (no es una factura de venta) recibe el mismo 400", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        facturaPendiente({ Comprobante_Factura: null }) as any,
      );

      const res = await cobrar();

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("El comprobante no está en estado pendiente");
    });

    it("la lectura y el reclamo no consultan FacturaElectronica: el estado fiscal no bloquea ni habilita el cobro", async () => {
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar();

      expect(res.status).toBe(200);
      const consulta = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as any;
      expect(Object.keys(consulta.include).sort()).toEqual(["Comprobante_Factura", "DetalleComprobante"]);
      expect(consulta.include).not.toHaveProperty("FacturaElectronica");
      const aTexto = (v: unknown) =>
        JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
      expect(aTexto(consulta.where)).not.toContain("FacturaElectronica");
      expect(aTexto(tx.comprobante_Factura.updateMany.mock.calls[0][0])).not.toContain(
        "FacturaElectronica",
      );
      // Sin ARCA habilitado, ni siquiera se lee la factura electrónica
      expect(prisma.facturaElectronica.findUnique).not.toHaveBeenCalled();
    });

    it("la FacturaElectronica solo se lee DESPUÉS de la transacción, para armar la respuesta de ARCA", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" });
      vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({ PuntoVenta: 2 } as any);
      usarTx(armarTx());

      const res = await cobrar();

      expect(res.status).toBe(200);
      const orden = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
      expect(orden(vi.mocked(prisma.$transaction))).toBeLessThan(orden(vi.mocked(autorizarComprobante)));
      expect(orden(vi.mocked(autorizarComprobante))).toBeLessThan(orden(vi.mocked(prisma.facturaElectronica.findUnique)));
    });

    it("un rechazo de ARCA no revierte el cobro ni vuelve a tocar Comprobante_Factura: el estado comercial queda CONFIRMADO", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        errores: "CUIT inválido",
        estadoVisible: "Rechazada",
      });
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.cobro.arcaStatus).toBe("RECHAZADO");
      expect(tx.comprobante_Factura.updateMany).toHaveBeenCalledTimes(1);
      expect((tx.comprobante_Factura.updateMany.mock.calls[0][0] as any).data).toEqual({
        Estado: ESTADO_FACTURA.CONFIRMADO,
      });
      expect(tx.comprobante_Factura.update).not.toHaveBeenCalled();
    });
  });

  describe("sucursal y reclamo", () => {
    it("la factura se busca por Id, comercio, no eliminada y tipo A/B/C; la sucursal se compara aparte", async () => {
      await cobrar();

      const where = (vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as any).where;
      expect(where).toEqual({
        Id: BigInt(55),
        TenantId: BigInt(1),
        EstaEliminado: false,
        TipoComprobante: {
          in: [
            TIPO_COMPROBANTE_VENTA.FACTURA_A,
            TIPO_COMPROBANTE_VENTA.FACTURA_B,
            TIPO_COMPROBANTE_VENTA.FACTURA_C,
          ],
        },
      });
    });

    it("404 'Comprobante no encontrado' cuando no es una factura A/B/C del comercio, sin transacción ni ARCA", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);

      const res = await cobrar();

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Comprobante no encontrado" });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("una factura histórica sin sucursal se cobra en la sucursal del contexto y el reclamo filtra SucursalId null", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        facturaPendiente({ SucursalId: null }) as any,
      );
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar();

      expect(res.status).toBe(200);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toMatchObject({
        sucursalId: SUCURSAL,
      });
      expect((tx.comprobante_Factura.updateMany.mock.calls[0][0] as any).where.Comprobante).toEqual({
        TenantId: BigInt(1),
        SucursalId: null,
      });
      expect((tx.movimiento.create.mock.calls[0][0] as any).data.SucursalId).toBe(SUCURSAL);
    });

    it("el reclamo condicional filtra por Id, Estado y el comprobante del comercio y sucursal", async () => {
      const tx = armarTx();
      usarTx(tx);

      await cobrar();

      const where = (tx.comprobante_Factura.updateMany.mock.calls[0][0] as any).where;
      expect(Object.keys(where).sort()).toEqual(["Comprobante", "Estado", "Id"]);
    });

    it("la caja se resuelve DENTRO de la transacción: no se lee con prisma antes de abrirla", async () => {
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar();

      expect(res.status).toBe(200);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
      expect(vi.mocked(prisma.$transaction).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(exigirCajaParaEscritura).mock.invocationCallOrder[0],
      );
    });
  });

  describe("cuenta corriente dentro del cobro diferido", () => {
    it("cliente sin cuenta corriente habilitada: 400 y nada se escribe", async () => {
      const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "El cliente no tiene habilitada la cuenta corriente" });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("con límite de compra, un monto mayor al máximo configurado: 400 con el margen; el control no resta la deuda actual", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte(500) as any);

      const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] });

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("El monto excede el margen disponible del cliente ($500.00)");
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("pago mixto efectivo + cuenta corriente: FormaPago_CtaCte solo para la parte a crédito, y el crédito NO suma a la caja ni a DetalleCaja", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte() as any);
      const tx = armarTx();
      tx.formaPago.create
        .mockResolvedValueOnce({ Id: BigInt(901) })
        .mockResolvedValueOnce({ Id: BigInt(902) });
      usarTx(tx);

      const res = await cobrar({
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 600 },
        ],
      });

      expect(res.status).toBe(200);
      // Las dos líneas quedan como FormaPago (la fuente de los importes)
      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledTimes(1);
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
        data: { Id: BigInt(902), ClienteId: BigInt(1) },
      });
      // Un solo Movimiento por el total de la factura (no por medio)
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect((tx.movimiento.create.mock.calls[0][0] as any).data).toMatchObject({
        Monto: 1000,
        TipoMovimiento: 1,
        Descripcion: "Cobro diferido - Comp #12",
      });
      // Solo el efectivo (dinero recibido) suma a la caja; el crédito no
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect((tx.caja.updateMany.mock.calls[0][0] as any).data).toEqual({
        TotalEntradaEfectivo: { increment: 400 },
      });
      expect((tx.caja.updateMany.mock.calls[0][0] as any).data).not.toHaveProperty("TotalEntradaCtaCte");
      expect(tx.detalleCaja.create).toHaveBeenCalledTimes(1);
      expect(tx.detalleCaja.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 400 }),
      });
    });

    it("todo a cuenta corriente: no suma nada a la caja, pero igual valida que siga abierta y deja el movimiento", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte() as any);
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] });

      expect(res.status).toBe(200);
      expect(tx.caja.updateMany).not.toHaveBeenCalled();
      expect(tx.caja.count).toHaveBeenCalledWith({
        where: {
          Id: BigInt(10),
          TenantId: BigInt(1),
          SucursalId: SUCURSAL,
          FechaCierre: null,
        },
      });
      expect(tx.detalleCaja.findFirst).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledTimes(1);
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
    });

    it("todo a cuenta corriente con la caja cerrada (count 0): 409 sin escribir", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte() as any);
      const tx = armarTx();
      tx.caja.count.mockResolvedValue(0);
      usarTx(tx);

      const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] });

      expect(res.status).toBe(409);
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
    });

    it("un cobro en efectivo no crea FormaPago_CtaCte ni toca los totales de cuenta corriente", async () => {
      const tx = armarTx();
      usarTx(tx);

      await cobrar();

      expect(tx.formaPago_CtaCte.create).not.toHaveBeenCalled();
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect((tx.caja.updateMany.mock.calls[0][0] as any).data).toEqual({
        TotalEntradaEfectivo: { increment: 1000 },
      });
    });

    // Hallazgo 12: el crédito y la factura siempre del mismo cliente
    it("cambiar el cliente de una factura que NO es de Consumidor Final con crédito: 400 y nada se escribe", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte() as any);

      const res = await cobrar({
        formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }],
        clienteId: 9,
      });

      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/Consumidor Final/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    });

    it("pedir otro cliente en una factura que no es de Consumidor Final y sin crédito: el cliente de la factura no cambia", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte() as any);
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar({
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
        clienteId: 9,
      });

      expect(res.status).toBe(200);
      expect(tx.comprobante_Factura.update).not.toHaveBeenCalled();
      expect(prisma.persona_Cliente.findFirst).not.toHaveBeenCalled();
    });

    it("sin cambio de cliente, el crédito queda a nombre del cliente de la factura", async () => {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaConCtaCte() as any);
      const tx = armarTx();
      usarTx(tx);

      await cobrar({
        formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }],
        clienteId: 1,
      });

      expect(tx.formaPago_CtaCte.create).toHaveBeenCalledWith({
        data: { Id: BigInt(900), ClienteId: BigInt(1) },
      });
      expect(tx.comprobante_Factura.update).not.toHaveBeenCalled();
    });

    describe("vencimiento de pago (SPEC-CTA-001 PQ1, R13, R8)", () => {
      const aCuentaCorriente = { formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1000 }] };

      /** Factura con cuenta corriente activa, el plazo dado y, si se pide, un vencimiento ya puesto. */
      function conPlazo(dias: number | null, vencimiento: Date | null = null) {
        const f = facturaConCtaCte() as any;
        f.Comprobante_Factura.Persona_Cliente.DiasPlazoPago = dias;
        f.FechaVencimientoPago = vencimiento;
        vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(f);
      }

      async function cobrarEn(iso: string, body: unknown) {
        vi.useFakeTimers({ toFake: ["Date"] });
        try {
          vi.setSystemTime(new Date(iso));
          return await cobrar(body);
        } finally {
          vi.useRealTimers();
        }
      }

      it("con plazo: vence el día del cobro + el plazo, en la misma transacción y filtrando por comercio", async () => {
        conPlazo(30);
        const tx = armarTx();
        usarTx(tx);

        const res = await cobrarEn("2026-12-10T15:00:00.000Z", aCuentaCorriente);

        expect(res.status).toBe(200);
        expect(tx.comprobante.updateMany).toHaveBeenCalledTimes(1);
        expect(tx.comprobante.updateMany).toHaveBeenCalledWith({
          where: { Id: BigInt(55), TenantId: BigInt(1), FechaVencimientoPago: null },
          data: { FechaVencimientoPago: new Date("2027-01-09T00:00:00.000Z") },
        });
        // Dentro de la transacción: después del reclamo de la factura
        expect(tx.comprobante_Factura.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
          tx.comprobante.updateMany.mock.invocationCallOrder[0],
        );
      });

      it("cuenta el día del cobro en hora Argentina: a las 22:30 (01:30 UTC del día siguiente)", async () => {
        conPlazo(15);
        const tx = armarTx();
        usarTx(tx);

        await cobrarEn("2026-12-15T01:30:00.000Z", aCuentaCorriente);

        expect((tx.comprobante.updateMany.mock.calls[0][0] as any).data).toEqual({
          FechaVencimientoPago: new Date("2026-12-29T00:00:00.000Z"),
        });
      });

      it("plazo 0: vence el mismo día del cobro", async () => {
        conPlazo(0);
        const tx = armarTx();
        usarTx(tx);

        await cobrarEn("2026-12-10T15:00:00.000Z", aCuentaCorriente);

        expect((tx.comprobante.updateMany.mock.calls[0][0] as any).data).toEqual({
          FechaVencimientoPago: new Date("2026-12-10T00:00:00.000Z"),
        });
      });

      it("pago mixto con una parte en cuenta corriente también lleva vencimiento", async () => {
        conPlazo(10);
        const tx = armarTx();
        usarTx(tx);

        await cobrarEn("2026-12-10T15:00:00.000Z", {
          formasPago: [
            { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
            { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 600 },
          ],
        });

        expect(tx.comprobante.updateMany).toHaveBeenCalledTimes(1);
      });

      it("cliente sin plazo: no se guarda vencimiento", async () => {
        conPlazo(null);
        const tx = armarTx();
        usarTx(tx);

        const res = await cobrar(aCuentaCorriente);

        expect(res.status).toBe(200);
        expect(tx.comprobante.updateMany).not.toHaveBeenCalled();
      });

      it("R13: si el comprobante ya tiene vencimiento, no se toca", async () => {
        conPlazo(30, new Date("2026-12-05T00:00:00.000Z"));
        const tx = armarTx();
        usarTx(tx);

        const res = await cobrar(aCuentaCorriente);

        expect(res.status).toBe(200);
        expect(tx.comprobante.updateMany).not.toHaveBeenCalled();
      });

      it("R5: cobrado todo en efectivo no guarda vencimiento aunque el cliente tenga plazo", async () => {
        conPlazo(30);
        const tx = armarTx();
        usarTx(tx);

        await cobrar();

        expect(tx.comprobante.updateMany).not.toHaveBeenCalled();
      });

      it("cambia el cliente desde Consumidor Final: usa el plazo del cliente nuevo", async () => {
        vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({
          ActivarCtaCte: true,
          DiasPlazoPago: 20,
          TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0,
        } as any);
        const tx = armarTx();
        usarTx(tx);

        await cobrarEn("2026-12-10T15:00:00.000Z", { ...aCuentaCorriente, clienteId: 9 });

        expect(vi.mocked(prisma.persona_Cliente.findFirst).mock.calls[0][0]).toMatchObject({
          select: expect.objectContaining({ DiasPlazoPago: true }),
        });
        expect((tx.comprobante.updateMany.mock.calls[0][0] as any).data).toEqual({
          FechaVencimientoPago: new Date("2026-12-30T00:00:00.000Z"),
        });
      });
    });

    it("el cliente nuevo se busca por Id y comercio de la sesión; si no existe: 404 'Cliente no encontrado' sin escribir", async () => {
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue(null);

      const res = await cobrar({
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
        clienteId: 9,
      });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Cliente no encontrado" });
      expect(vi.mocked(prisma.persona_Cliente.findFirst).mock.calls[0][0]).toMatchObject({
        where: { Id: BigInt(9), Persona: { TenantId: BigInt(1) } },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("cambio de tipo y validaciones", () => {
    it("cobrar con tipoComprobante CUENTA_CORRIENTE_CLIENTE convierte la factura en un comprobante tipo 7 sin tocar Comprobante_Factura", async () => {
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar({
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
        tipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
      });

      expect(res.status).toBe(200);
      expect(tx.comprobante.update).toHaveBeenCalledWith({
        where: { Id: BigInt(55) },
        data: { TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE },
      });
      expect(tx.comprobante_Factura.update).not.toHaveBeenCalled();
    });

    it("mensajes del schema: tipo inválido, sin formas de pago y total que no coincide", async () => {
      const tipo = await cobrar({
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
        tipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
      });
      expect(tipo.status).toBe(400);
      expect((await tipo.json()).error).toBe("Tipo de comprobante inválido");

      const sinFormas = await cobrar({ formasPago: [] });
      expect(sinFormas.status).toBe(400);
      expect((await sinFormas.json()).error).toBe("Debe ingresar al menos una forma de pago");

      const total = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }] });
      expect(total.status).toBe(400);
      expect((await total.json()).error).toBe(
        "El total pagado ($500.00) no coincide con el total del comprobante ($1000.00)",
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([0, 6, 99, -1, 2.5])(
      "TipoPago %s fuera de 1..5: 400 antes de abrir la transacción",
      async (tipoPago) => {
        const res = await cobrar({ formasPago: [{ tipoPago, monto: 1000 }] });

        expect(res.status).toBe(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
        expect(autorizarComprobante).not.toHaveBeenCalled();
      },
    );

    it.each([
      TIPO_PAGO.EFECTIVO,
      TIPO_PAGO.TARJETA,
      TIPO_PAGO.CHEQUE,
      TIPO_PAGO.TRANSFERENCIA,
    ])("TipoPago %s válido: suma a su acumulador de entrada", async (tipoPago) => {
      const tx = armarTx();
      usarTx(tx);

      const res = await cobrar({ formasPago: [{ tipoPago, monto: 1000, ...(tipoPago === TIPO_PAGO.TARJETA ? { tipoTarjeta: "CREDITO" as const } : {}) }] });

      expect(res.status).toBe(200);
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect(Object.keys((tx.caja.updateMany.mock.calls[0][0] as any).data)).toHaveLength(1);
    });
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T10B): body, tenant y orden de escrituras del cobro diferido.
// ---------------------------------------------------------------------------
describe("POST /api/cobros/[id]: matriz transversal de caja (CAJA-001 T10B)", () => {
  beforeEach(() => {
    estadoBase();
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
  });

  it("el tenant, el actor, la sucursal y la caja nunca salen del body", async () => {
    const tx = armarTx();
    usarTx(tx);

    const res = await cobrar({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
      tenantId: 999,
      usuarioId: 999,
      sucursalId: 999,
      cajaId: 999,
      responsableId: 999,
    });

    expect(res.status).toBe(200);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(1),
      usuarioId: BigInt(1),
      sucursalId: SUCURSAL,
    });
    expect((tx.movimiento.create.mock.calls[0][0] as any).data).toMatchObject({
      CajaId: BigInt(10),
      TenantId: BigInt(1),
      UsuarioId: BigInt(1),
      SucursalId: SUCURSAL,
    });
    expect((tx.caja.updateMany.mock.calls[0][0] as any).where).toEqual({
      Id: BigInt(10),
      TenantId: BigInt(1),
      SucursalId: SUCURSAL,
      FechaCierre: null,
    });
  });

  it("todo lo que escribe el cobro lleva el TenantId de la sesión (pagos, Movimiento y DetalleCaja)", async () => {
    const tx = armarTx();
    usarTx(tx);

    await cobrar({
      formasPago: [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 600 },
        { tipoPago: TIPO_PAGO.TARJETA, monto: 400, tipoTarjeta: "CREDITO" },
      ],
    });

    for (const escrita of [tx.formaPago.create, tx.movimiento.create, tx.detalleCaja.create]) {
      expect(escrita.mock.calls.length).toBeGreaterThan(0);
      for (const [llamada] of escrita.mock.calls as any[]) {
        expect(llamada.data.TenantId).toBe(BigInt(1));
      }
    }
  });

  it("el reclamo de la caja y las escrituras ocurren antes de cualquier llamada a ARCA o a los datos de impresión", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" });
    const tx = armarTx();
    usarTx(tx);

    await cobrar();

    const orden = (m: unknown) => (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
    expect(orden(tx.caja.updateMany)).toBeLessThan(orden(tx.formaPago.create));
    expect(orden(tx.movimiento.create)).toBeLessThan(orden(autorizarComprobante));
    expect(orden(tx.movimiento.create)).toBeLessThan(orden(datosImpresionDeComprobanteONulo));
  });

  it("409 del resolver (sin caja o lock vencido): no reclama la factura ni toca la caja", async () => {
    const tx = armarTx();
    usarTx(tx);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const res = await cobrar();

    expect(res.status).toBe(409);
    expect(tx.comprobante_Factura.updateMany).not.toHaveBeenCalled();
    for (const escritura of otrasEscrituras(tx)) expect(escritura).not.toHaveBeenCalled();
  });
});
