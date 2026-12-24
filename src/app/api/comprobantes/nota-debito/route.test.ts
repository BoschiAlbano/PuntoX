/**
 * POST /api/comprobantes/nota-debito: validaciones antes de emitir, datos con
 * los que se crea la nota y, desde SPEC-CAJA-001 T10, la caja resuelta dentro
 * de la transacción (timeout → auth/caja → contador → escrituras), sin
 * `buscarCajaAbierta` previo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import {
  autorizarComprobante,
  isFacturacionElectronicaHabilitada,
} from "@/lib/services/facturacion.service";
import { createNotaDebito } from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { PermisoError } from "@/lib/requirePermiso";
import { SET_PERMISSIONS, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

const tx = vi.hoisted(() => ({
  // Lo siguiente lo usa solo el servicio real en los tests de acumuladores
  comprobante: { create: vi.fn(), update: vi.fn() },
  caja: { updateMany: vi.fn(), count: vi.fn() },
  articulo: { findMany: vi.fn() },
  detalleComprobante: { create: vi.fn() },
  configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
  formaPago: { create: vi.fn() },
  formaPago_CtaCte: { create: vi.fn() },
  persona_Cliente: { findFirst: vi.fn() },
  movimiento: { create: vi.fn() },
  detalleCaja: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  comprobante_NotaDebito: { create: vi.fn() },
}));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    facturaElectronica: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
// CAJA-001 T10: timeout de locks y resolución de la caja (auth + lock + caja
// abierta, 403/409) mockeados; se verifica orden y argumentos.
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/comprobantes", () => ({ createNotaDebito: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn(),
}));

const pedido = (body: Record<string, unknown>) =>
  new NextRequest("http://localhost:3000/api/comprobantes/nota-debito", {
    method: "POST",
    body: JSON.stringify({
      facturaId: 3,
      concepto: "Intereses por mora",
      importe: 1210,
      alicuotaIva: 21,
      tipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
      ...body,
    }),
  });

const factura = (over: Record<string, unknown> = {}) => ({
  Id: 3n,
  TipoComprobante: 2, // FACTURA_B
  Comprobante_Factura: {
    ClienteId: 55n,
    Estado: 2, // CONFIRMADO
    Persona_Cliente: { ActivarCtaCte: true },
  },
  FacturaElectronica: { Estado: "AUTORIZADO" },
  ...over,
});

async function mensaje(res: Response) {
  const data = await res.json();
  return data.error?.message ?? data.error;
}

const ordenDe = (m: unknown) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];

/** `true` mientras corre el callback de la transacción (para ubicar las llamadas externas). */
let txAbierta = false;

/** Estado común de los tres describe: sesión, usuario, factura, transacción y caja resuelta. */
function prepararBase(sucursalesUsuario = [4n]) {
  vi.clearAllMocks();
  txAbierta = false;
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: 2,
    sucursalId: 4,
  } as any);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: 2n,
    EmpleadoId: 3n,
    Sucursales: sucursalesUsuario.map((SucursalId) => ({ SucursalId })),
  } as any);
  vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) => {
    txAbierta = true;
    try {
      return await fn(tx);
    } finally {
      txAbierta = false;
    }
  }) as any);
  vi.mocked(exigirCajaParaEscritura).mockReset();
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 10n } } as any);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(7 as any);
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
  vi.mocked(createNotaDebito).mockReset();
  vi.mocked(createNotaDebito).mockResolvedValue({
    Id: 8n,
    Numero: 7,
    Total: 1210,
    Fecha: new Date("2026-11-30T12:00:00Z"),
  } as any);
}

describe("POST /api/comprobantes/nota-debito", () => {
  beforeEach(() => prepararBase());

  it("emite la nota sobre la factura, a nombre de su cliente", async () => {
    const res = await POST(pedido({}));
    expect(res.status).toBe(201);
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        facturaAsociadaId: 3n,
        clienteId: 55,
        cajaId: 10n,
        sucursalId: 4n,
        numero: 7,
        importe: 1210,
        alicuotaIva: 21,
        tipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
      }),
    );
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("en una factura C ignora la alícuota (no se discrimina IVA)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ TipoComprobante: 3 }) as any,
    );
    await POST(pedido({ alicuotaIva: 10.5 }));
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ alicuotaIva: 0 }),
    );
  });

  it("con ARCA habilitado envía la nota a ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "123",
      cbteNumero: 9,
      estadoVisible: "Sí",
      intentoId: 31n,
    });
    const res = await POST(pedido({}));
    const data = await res.json();
    expect(autorizarComprobante).toHaveBeenCalledWith(8n, 1n, 4n, {
      procesoOrigen: "NOTA_DEBITO",
      usuarioId: 2n,
    });
    expect(data.comprobante).toMatchObject({ arcaStatus: "AUTORIZADO", cae: "123" });
    expect(data.comprobante.fiscal).toEqual({
      estadoVisible: "Sí",
      mensaje: "La nota de débito quedó registrada y la nota de débito fue autorizada por ARCA.",
      cae: "123",
      cbteNumero: 9,
      intentoId: 31,
    });
  });

  it("sin ARCA habilitada la nota queda registrada y el estado fiscal es `No aplica`", async () => {
    const res = await POST(pedido({}));
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(data.comprobante.arcaStatus).toBeNull();
    expect(data.comprobante.fiscal.estadoVisible).toBe("No aplica");
  });

  it("404 si la factura no existe o no es Factura A/B/C", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);
    const res = await POST(pedido({}));
    expect(res.status).toBe(404);
  });

  it("400 si la factura está pendiente de cobro", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 55n,
          Estado: 1,
          Persona_Cliente: { ActivarCtaCte: true },
        },
      }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("pendiente de cobro");
    expect(createNotaDebito).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("400 si la factura está anulada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 55n,
          Estado: 3,
          Persona_Cliente: { ActivarCtaCte: true },
        },
      }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("anulada");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("400 si ARCA está habilitado y la factura no está autorizada", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "RECHAZADO" } }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("no está autorizada por ARCA");
  });

  it("400 si se cobra en cuenta corriente y el cliente no la tiene habilitada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 55n,
          Estado: 2,
          Persona_Cliente: { ActivarCtaCte: false },
        },
      }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("cuenta corriente");
  });

  it("400 con datos inválidos (concepto corto, alícuota o forma de cobro no permitidas)", async () => {
    for (const body of [
      { concepto: "x" },
      { importe: 0 },
      { alicuotaIva: 5 },
      { tipoPago: TIPO_PAGO.CHEQUE },
    ]) {
      const res = await POST(pedido(body));
      expect(res.status).toBe(400);
    }
    expect(createNotaDebito).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T10: caja resuelta dentro de la transacción
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-debito: caja en la transacción (CAJA-001 T10)", () => {
  beforeEach(() => prepararBase([9n]));

  it("pide ventas:set a getAuthContext y lo pasa como permiso de dominio (caja:set lo exige el resolver)", async () => {
    const res = await POST(pedido({}));

    expect(res.status).toBe(201);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: SET_PERMISSIONS.VENTAS,
    });
    expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
      tx,
      { tenantId: 1n, usuarioId: 2n, sucursalId: 4n },
      { permisoDominio: SET_PERMISSIONS.VENTAS },
    );
  });

  it("no busca la caja fuera de la transacción: ya no usa buscarCajaAbierta ni caja.findFirst", async () => {
    await POST(pedido({}));

    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
  });

  it("transacción con timeout de 30 s", async () => {
    await POST(pedido({}));

    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
  });

  it("orden: timeout de locks → auth/caja → contador → escrituras", async () => {
    await POST(pedido({}));

    const timeout = ordenDe(configurarTimeoutLocks);
    const caja = ordenDe(exigirCajaParaEscritura);
    const contador = ordenDe(getNextNumeroComprobante);
    const crear = ordenDe(createNotaDebito);
    expect(timeout).toBeGreaterThan(ordenDe(prisma.$transaction));
    expect(timeout).toBeLessThan(caja);
    expect(caja).toBeLessThan(contador);
    expect(contador).toBeLessThan(crear);
    expect(configurarTimeoutLocks).toHaveBeenCalledWith(tx);
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(1n, TIPO_COMPROBANTE_VENTA.NOTA_DEBITO, null, tx);
  });

  it("la caja que recibe el creador es la resuelta en la transacción, con la sucursal de la nota", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 77n } } as any);

    await POST(pedido({}));

    expect(createNotaDebito).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ sucursalId: 4n, cajaId: 77n }),
    );
  });

  it("sin header usa la sucursal EsDefault del usuario para resolver la caja", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: undefined,
    } as any);

    const res = await POST(pedido({}));

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: 1n,
      usuarioId: 2n,
      sucursalId: 9n,
    });
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sucursalId: 9n, cajaId: 10n }),
    );
  });

  it("409 sin caja abierta: no toma contador, no escribe ni llama a ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const res = await POST(pedido({}));

    expect(res.status).toBe(409);
    expect(await mensaje(res)).toContain("caja abierta");
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaDebito).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("409 si la caja se cierra entre medio (el reclamo condicional del creador no afecta filas): sin ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(createNotaDebito).mockRejectedValue(
      createError.conflict("La caja se cerró mientras se registraba la operación: recargá y volvé a intentar"),
    );

    const res = await POST(pedido({}));

    expect(res.status).toBe(409);
    expect(await mensaje(res)).toContain("La caja se cerró");
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("403 si el resolver niega el permiso (sin caja:set, sin ventas:set o no es el responsable): no escribe", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
    );

    const res = await POST(pedido({}));

    expect(res.status).toBe(403);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaDebito).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("403 si getAuthContext niega ventas:set: no se abre la transacción", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(pedido({}));

    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });

  it("400 con TipoPago fuera de 1..5 o no permitido en una ND: no se abre la transacción", async () => {
    for (const tipoPago of [0, 6, -1, TIPO_PAGO.CHEQUE, TIPO_PAGO.TARJETA, "1"]) {
      const res = await POST(pedido({ tipoPago }));
      expect(res.status, String(tipoPago)).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaDebito).not.toHaveBeenCalled();
  });

  it("ARCA se llama después del commit: nunca con la transacción abierta", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    let abiertaAlLlamar: boolean | undefined;
    vi.mocked(autorizarComprobante).mockImplementation((async () => {
      abiertaAlLlamar = txAbierta;
      return { success: true, cae: "123", estadoVisible: "Sí" };
    }) as any);

    const res = await POST(pedido({}));

    expect(res.status).toBe(201);
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(abiertaAlLlamar).toBe(false);
    expect(ordenDe(autorizarComprobante)).toBeGreaterThan(ordenDe(createNotaDebito));
  });

  describe("si ARCA lanza una excepción, la nota queda registrada: 201 igual con el estado real", () => {
    let log: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockRejectedValue(new Error("ARCA caído"));
      log = vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => log.mockRestore());

    it("sin factura electrónica (no se envió nada): `No` con detalle, ya no `null`", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);

      const res = await POST(pedido({}));
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.comprobante.arcaStatus).toBe("PENDIENTE");
      expect(data.comprobante.fiscal.estadoVisible).toBe("No");
      expect(data.comprobante.fiscal.mensaje).toContain("antes de enviarla a ARCA");
    });

    it("con la factura electrónica ya reservada: `Por verificar`", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue({
        Estado: "PENDIENTE",
        EstadoTecnico: "RESULTADO_INCIERTO",
        CAE: null,
        CAEFchVto: null,
        CbteNumero: 12,
        IntentoVigenteId: 5n,
      } as any);

      const data = await (await POST(pedido({}))).json();

      expect(data.comprobante.arcaStatus).toBe("PENDIENTE");
      expect(data.comprobante.fiscal).toMatchObject({ estadoVisible: "Por verificar", intentoId: 5 });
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
      intentoId: 6n,
    } as any);

    const res = await POST(pedido({}));
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.comprobante.arcaStatus).toBe("PENDIENTE");
    expect(data.comprobante.fiscal).toEqual({
      estadoVisible: "Por verificar",
      mensaje:
        "La nota de débito quedó registrada; la nota de débito quedó por verificar en ARCA. No la vuelvas a emitir: verificala desde Caja.",
      intentoId: 6,
      motivo: "RESULTADO_INCIERTO",
    });
  });

  it("un rechazo confirmado de ARCA se informa `Rechazada` con el detalle", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "10016: fecha anterior",
      estadoVisible: "Rechazada",
      motivo: "RECHAZO_ARCA",
    } as any);

    const data = await (await POST(pedido({}))).json();

    expect(data.comprobante.arcaStatus).toBe("RECHAZADO");
    expect(data.comprobante.arcaErrores).toBe("10016: fecha anterior");
    expect(data.comprobante.fiscal.estadoVisible).toBe("Rechazada");
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T10: solo la forma de pago real mueve la caja
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-debito: forma de pago y flujo (CAJA-001 T10)", () => {
  beforeEach(() => {
    prepararBase();
    // Servicio real contra una tx falsa: se ve qué toca de la caja
    tx.comprobante.create.mockResolvedValue({
      Id: 8n,
      Numero: 7,
      Total: 1210,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    });
    tx.comprobante.update.mockResolvedValue({});
    tx.comprobante_NotaDebito.create.mockResolvedValue({});
    tx.caja.updateMany.mockResolvedValue({ count: 1 });
    tx.caja.count.mockResolvedValue(1);
    tx.articulo.findMany.mockResolvedValue([]);
    tx.detalleComprobante.create.mockResolvedValue({});
    tx.formaPago.create.mockResolvedValue({ Id: 1n });
    tx.formaPago_CtaCte.create.mockResolvedValue({});
    tx.persona_Cliente.findFirst.mockResolvedValue({ DiasPlazoPago: null });
    tx.movimiento.create.mockResolvedValue({ Id: 1n });
    tx.detalleCaja.findFirst.mockResolvedValue(null);
    tx.detalleCaja.create.mockResolvedValue({});
  });

  async function conServicioReal() {
    const real = await vi.importActual<typeof import("@/lib/services/comprobantes")>(
      "@/lib/services/comprobantes",
    );
    vi.mocked(createNotaDebito).mockImplementation(real.createNotaDebito);
  }

  it("ND cobrada en efectivo: una forma de pago real, entrada de efectivo por esa línea", async () => {
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.EFECTIVO }));

    expect(res.status).toBe(201);
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 1n, SucursalId: 4n, FechaCierre: null },
      data: { TotalEntradaEfectivo: { increment: 1210 } },
    });
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: 10n,
      SucursalId: 4n,
      UsuarioId: 2n,
      TipoMovimiento: 1,
    });
  });

  it("ND a cuenta corriente sin cobro: la forma es deuda (tipo 4) y no suma a efectivo, tarjeta, cheque ni transferencia", async () => {
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(res.status).toBe(201);
    const campos = tx.caja.updateMany.mock.calls.flatMap((c) =>
      Object.keys(c[0].data as Record<string, unknown>),
    );
    expect(campos).toEqual(["TotalEntradaCtaCte"]);
    expect(campos.some((c) => /Efectivo|Tarjeta|Cheque|Transf/.test(c))).toBe(false);
    expect(tx.formaPago_CtaCte.create).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T10): actor, body y caja cerrada con el servicio real.
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-debito: matriz transversal de caja (CAJA-001 T10)", () => {
  beforeEach(() => {
    prepararBase();
    tx.comprobante.create.mockResolvedValue({
      Id: 8n,
      Numero: 7,
      Total: 1210,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    });
    tx.comprobante.update.mockResolvedValue({});
    tx.comprobante_NotaDebito.create.mockResolvedValue({});
    tx.caja.updateMany.mockResolvedValue({ count: 1 });
    tx.caja.count.mockResolvedValue(1);
    tx.articulo.findMany.mockResolvedValue([]);
    tx.detalleComprobante.create.mockResolvedValue({});
    tx.formaPago.create.mockResolvedValue({ Id: 1n });
    tx.formaPago_CtaCte.create.mockResolvedValue({});
    tx.persona_Cliente.findFirst.mockResolvedValue({ DiasPlazoPago: null });
    tx.movimiento.create.mockResolvedValue({ Id: 1n });
    tx.detalleCaja.findFirst.mockResolvedValue(null);
    tx.detalleCaja.create.mockResolvedValue({});
  });

  async function conServicioReal() {
    const real = await vi.importActual<typeof import("@/lib/services/comprobantes")>(
      "@/lib/services/comprobantes",
    );
    vi.mocked(createNotaDebito).mockImplementation(real.createNotaDebito);
  }

  it("el tenant, el actor, el empleado, la sucursal y la caja nunca salen del body", async () => {
    const res = await POST(
      pedido({ tenantId: 999, usuarioId: 999, empleadoId: 999, sucursalId: 999, cajaId: 999 }),
    );

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: 1n,
      usuarioId: 2n,
      sucursalId: 4n,
    });
    expect(vi.mocked(createNotaDebito).mock.calls[0][1]).toMatchObject({
      tenantId: 1n,
      usuarioId: 2n,
      empleadoId: 3n,
      sucursalId: 4n,
      cajaId: 10n,
    });
  });

  it("COMPARTIDA: la ND queda a nombre de quien opera, no del responsable que abrió la caja", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: 10n, UsuarioAperturaId: 99n },
      modalidad: "COMPARTIDA",
    } as any);
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.EFECTIVO }));

    expect(res.status).toBe(201);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({ UsuarioId: 2n, SucursalId: 4n });
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: 10n,
      UsuarioId: 2n,
      SucursalId: 4n,
    });
  });

  it("caja cerrada entre medio con el servicio real (0 filas): 409, no se crea el comprobante ni el Movimiento y no se llama a ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    tx.caja.updateMany.mockResolvedValue({ count: 0 });
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.EFECTIVO }));

    expect(res.status).toBe(409);
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.comprobante_NotaDebito.create).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("ND a cuenta corriente con la caja cerrada: 409 igual (el reclamo condicional también cubre la deuda)", async () => {
    tx.caja.updateMany.mockResolvedValue({ count: 0 });
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(res.status).toBe(409);
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.formaPago_CtaCte.create).not.toHaveBeenCalled();
  });

  it("sin permiso en el resolver (403): ni contador ni escrituras ni ARCA, con la ND sin llamar al servicio", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("La caja compartida está suspendida: el responsable ya no puede operarla"),
    );

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.EFECTIVO }));

    expect(res.status).toBe(403);
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaDebito).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });
});
