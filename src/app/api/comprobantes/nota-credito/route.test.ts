/**
 * POST /api/comprobantes/nota-credito: validaciones, datos con los que se crea
 * la nota (salen de la factura, no del pedido) y, desde SPEC-CAJA-001 T10, la
 * caja resuelta dentro de la transacción (timeout → auth/caja → FOR UPDATE →
 * contador → escrituras), sin `buscarCajaAbierta` previo.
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
import { createNotaCredito } from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { PermisoError } from "@/lib/requirePermiso";
import { SET_PERMISSIONS, TIPO_PAGO } from "@/lib/constants/comprobantes";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  comprobante_NotaCredito: { findMany: vi.fn(), create: vi.fn() },
  // STOCK-5: solo se lee con facturas anteriores, sin DescontoStock
  configuracion: { findFirst: vi.fn() },
  // Lo siguiente lo usa solo el servicio real en los tests de acumuladores
  comprobante: { create: vi.fn(), update: vi.fn() },
  caja: { updateMany: vi.fn(), count: vi.fn() },
  articulo: { findMany: vi.fn() },
  articuloStock: { upsert: vi.fn(), updateMany: vi.fn() },
  detalleComprobante: { create: vi.fn() },
  formaPago: { create: vi.fn() },
  formaPago_CtaCte: { create: vi.fn() },
  movimiento: { create: vi.fn() },
  detalleCaja: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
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
vi.mock("@/lib/services/comprobantes", () => ({ createNotaCredito: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn(),
}));

const pedido = (body: Record<string, unknown> = {}) =>
  new NextRequest("http://localhost:3000/api/comprobantes/nota-credito", {
    method: "POST",
    body: JSON.stringify({
      facturaId: 3,
      items: [{ detalleId: 1, cantidad: 1 }],
      tipoPago: TIPO_PAGO.EFECTIVO,
      ...body,
    }),
  });

const factura = (over: Record<string, unknown> = {}) => ({
  Id: 3n,
  TipoComprobante: 2,
  DescontoStock: true,
  SubTotal: 3000,
  Descuento: 300,
  Comprobante_Factura: {
    ClienteId: 55n,
    Estado: 2,
    Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
  },
  FacturaElectronica: null,
  DetalleComprobante: [
    { Id: 1n, ArticuloId: 10n, Codigo: "1", Descripcion: "Yerba", Cantidad: 2, Precio: 1500, SubTotal: 3000, Iva: 21, Costo: 1000 },
  ],
  ...over,
});

const mensaje = async (res: Response) => {
  const data = await res.json();
  return data.error?.message ?? data.error;
};

const ordenDe = (m: unknown) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];

/** `true` mientras corre el callback de la transacción (para ubicar las llamadas externas). */
let txAbierta = false;

describe("POST /api/comprobantes/nota-credito", () => {
  beforeEach(() => {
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
      Sucursales: [{ SucursalId: 4n }],
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    tx.configuracion.findFirst.mockResolvedValue({ FacturaDescuentaStock: true });
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) => {
      txAbierta = true;
      try {
        return await fn(tx);
      } finally {
        txAbierta = false;
      }
    }) as any);
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(4 as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
    vi.mocked(createNotaCredito).mockReset();
    vi.mocked(createNotaCredito).mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
  });

  it("emite con precios y descuento de la factura, asociada por su Id", async () => {
    const res = await POST(pedido());
    expect(res.status).toBe(201);
    const args = vi.mocked(createNotaCredito).mock.calls[0];
    expect(args[1]).toMatchObject({
      tipoComprobante: 6,
      clienteId: 55,
      descuento: 150,
      detalles: [expect.objectContaining({ articuloId: 10, cantidad: 1, precio: 1500, subtotal: 1500 })],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1350 }],
    });
    expect(args[9]).toBe(true); // vuelve al stock
    expect(args[12]).toBe(3n); // factura asociada
    expect(tx.$queryRaw).toHaveBeenCalled(); // bloqueo de la factura
  });

  it("400 si pide más de lo que queda por acreditar", async () => {
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([
      {
        Comprobante_Comprobante_NotaCredito_IdToComprobante: {
          DetalleComprobante: [{ ArticuloId: 10n, Cantidad: 2 }],
        },
      },
    ]);
    const res = await POST(pedido());
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("como máximo 0");
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("404 si la factura no es de este comercio", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);
    expect((await POST(pedido())).status).toBe(404);
  });

  it("400 con ARCA habilitado y factura sin autorizar", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    const res = await POST(pedido());
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("no está autorizada por ARCA");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("con ARCA envía la nota", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "1",
      cbteNumero: 7,
      estadoVisible: "Sí",
      intentoId: 21n,
    });
    const res = await POST(pedido());
    expect(autorizarComprobante).toHaveBeenCalledWith(9n, 1n, 4n, {
      procesoOrigen: "NOTA_CREDITO",
      usuarioId: 2n,
    });
    const data = await res.json();
    expect(data.comprobante).toMatchObject({ arcaStatus: "AUTORIZADO", cae: "1" });
    expect(data.comprobante.fiscal).toEqual({
      estadoVisible: "Sí",
      mensaje: "La nota de crédito quedó registrada y la nota de crédito fue autorizada por ARCA.",
      cae: "1",
      cbteNumero: 7,
      intentoId: 21,
    });
  });

  it("sin ARCA habilitada la nota queda registrada y el estado fiscal es `No aplica`", async () => {
    const res = await POST(pedido());
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(data.comprobante.arcaStatus).toBeNull();
    expect(data.comprobante.fiscal.estadoVisible).toBe("No aplica");
  });

  it("CTA-2: cuenta corriente sin ActivarCtaCte permitida para un cliente identificado", async () => {
    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));
    expect(res.status).toBe(201);
    expect(createNotaCredito).toHaveBeenCalledTimes(1);
  });

  it("CTA-2: 400 en cuenta corriente si el cliente es el Consumidor Final", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 1n,
          Estado: 2,
          Persona_Cliente: { Persona: { Nombre: "Consumidor", Apellido: "Final" } },
        },
      }) as any,
    );
    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("Consumidor Final no tiene cuenta corriente");
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("400 si la factura está pendiente de cobro o anulada, sin abrir la transacción", async () => {
    for (const [estado, texto] of [
      [1, "pendiente de cobro"],
      [3, "anulada"],
    ] as const) {
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({
          Comprobante_Factura: {
            ClienteId: 55n,
            Estado: estado,
            Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
          },
        }) as any,
      );
      const res = await POST(pedido());
      expect(res.status).toBe(400);
      expect(await mensaje(res)).toContain(texto);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T10: caja resuelta dentro de la transacción
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-credito: caja en la transacción (CAJA-001 T10)", () => {
  beforeEach(() => {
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
      Sucursales: [{ SucursalId: 9n }],
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    tx.configuracion.findFirst.mockResolvedValue({ FacturaDescuentaStock: true });
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) => {
      txAbierta = true;
      try {
        return await fn(tx);
      } finally {
        txAbierta = false;
      }
    }) as any);
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(4 as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
    vi.mocked(createNotaCredito).mockReset();
    vi.mocked(createNotaCredito).mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
  });

  it("pide ventas:set a getAuthContext y lo pasa como permiso de dominio (caja:set lo exige el resolver)", async () => {
    const res = await POST(pedido());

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
    await POST(pedido());

    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
  });

  it("transacción con timeout de 30 s", async () => {
    await POST(pedido());

    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
  });

  it("orden: timeout de locks → auth/caja → FOR UPDATE de la factura → contador → escrituras", async () => {
    await POST(pedido());

    const timeout = ordenDe(configurarTimeoutLocks);
    const caja = ordenDe(exigirCajaParaEscritura);
    const forUpdate = ordenDe(tx.$queryRaw);
    const anteriores = ordenDe(tx.comprobante_NotaCredito.findMany);
    const contador = ordenDe(getNextNumeroComprobante);
    const crear = ordenDe(createNotaCredito);
    expect(timeout).toBeGreaterThan(ordenDe(prisma.$transaction));
    expect(timeout).toBeLessThan(caja);
    expect(caja).toBeLessThan(forUpdate);
    expect(forUpdate).toBeLessThan(anteriores);
    expect(anteriores).toBeLessThan(contador);
    expect(contador).toBeLessThan(crear);
    expect(configurarTimeoutLocks).toHaveBeenCalledWith(tx);
  });

  it("conserva el FOR UPDATE de la factura de origen (SPEC-COR-001), con su Id", async () => {
    await POST(pedido());

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const [fragmentos, ...valores] = tx.$queryRaw.mock.calls[0] as [string[], ...unknown[]];
    expect(fragmentos.join("?")).toMatch(/FROM "Comprobante" WHERE "Id" = \? FOR UPDATE/);
    expect(valores).toEqual([3n]);
  });

  it("la caja que recibe el creador es la resuelta en la transacción, con la sucursal de la nota", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 77n } } as any);

    await POST(pedido());

    const args = vi.mocked(createNotaCredito).mock.calls[0];
    expect(args[0]).toBe(tx);
    expect(args[10]).toBe(4n); // sucursal
    expect(args[11]).toBe(77n); // caja
  });

  it("sin header usa la sucursal EsDefault del usuario para resolver la caja", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: undefined,
    } as any);

    const res = await POST(pedido());

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: 1n,
      usuarioId: 2n,
      sucursalId: 9n,
    });
    expect(vi.mocked(createNotaCredito).mock.calls[0][10]).toBe(9n);
  });

  it("409 sin caja abierta: no bloquea la factura, no toma contador, no escribe ni llama a ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const res = await POST(pedido());

    expect(res.status).toBe(409);
    expect(await mensaje(res)).toContain("caja abierta");
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("409 si la caja se cierra entre medio (el reclamo condicional del creador no afecta filas): sin ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    vi.mocked(createNotaCredito).mockRejectedValue(
      createError.conflict("La caja se cerró mientras se registraba la operación: recargá y volvé a intentar"),
    );

    const res = await POST(pedido());

    expect(res.status).toBe(409);
    expect(await mensaje(res)).toContain("La caja se cerró");
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("403 si el resolver niega el permiso (sin caja:set, sin ventas:set o no es el responsable): no escribe", async () => {
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
    );

    const res = await POST(pedido());

    expect(res.status).toBe(403);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("403 si getAuthContext niega ventas:set: no se abre la transacción", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(pedido());

    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
  });

  it("400 con TipoPago fuera de 1..5 o no permitido en una devolución: no se abre la transacción", async () => {
    for (const tipoPago of [0, 6, -1, TIPO_PAGO.CHEQUE, "1"]) {
      const res = await POST(pedido({ tipoPago }));
      expect(res.status, String(tipoPago)).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("ARCA se llama después del commit: nunca con la transacción abierta", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    let abiertaAlLlamar: boolean | undefined;
    vi.mocked(autorizarComprobante).mockImplementation((async () => {
      abiertaAlLlamar = txAbierta;
      return { success: true, cae: "1", estadoVisible: "Sí" };
    }) as any);

    const res = await POST(pedido());

    expect(res.status).toBe(201);
    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    expect(abiertaAlLlamar).toBe(false);
    expect(ordenDe(autorizarComprobante)).toBeGreaterThan(ordenDe(createNotaCredito));
  });

  describe("si ARCA lanza una excepción, la nota queda registrada: 201 igual con el estado real", () => {
    let log: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
      );
      vi.mocked(autorizarComprobante).mockRejectedValue(new Error("ARCA caído"));
      log = vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => log.mockRestore());

    it("sin factura electrónica (no se envió nada): `No` con detalle, ya no `null`", async () => {
      vi.mocked(prisma.facturaElectronica.findFirst).mockResolvedValue(null);

      const res = await POST(pedido());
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

      const data = await (await POST(pedido())).json();

      expect(data.comprobante.arcaStatus).toBe("PENDIENTE");
      expect(data.comprobante.fiscal).toMatchObject({ estadoVisible: "Por verificar", intentoId: 5 });
    });
  });

  it("un corte de red (resultado incierto) se informa `Por verificar`, no como un rechazo", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores:
        "Error de conexión con ARCA/AFIP: ETIMEDOUT. El comprobante quedó PENDIENTE de verificación en ARCA.",
      facturaElectronicaId: 40n,
      estadoVisible: "Por verificar",
      motivo: "RESULTADO_INCIERTO",
      intentoId: 6n,
    } as any);

    const res = await POST(pedido());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.comprobante.arcaStatus).toBe("PENDIENTE");
    expect(data.comprobante.fiscal).toEqual({
      estadoVisible: "Por verificar",
      mensaje:
        "La nota de crédito quedó registrada; la nota de crédito quedó por verificar en ARCA. No la vuelvas a emitir: verificala desde Caja.",
      intentoId: 6,
      motivo: "RESULTADO_INCIERTO",
    });
  });

  it("un rechazo confirmado de ARCA se informa `Rechazada` con el detalle", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "10016: fecha anterior",
      estadoVisible: "Rechazada",
      motivo: "RECHAZO_ARCA",
    } as any);

    const data = await (await POST(pedido())).json();

    expect(data.comprobante.arcaStatus).toBe("RECHAZADO");
    expect(data.comprobante.arcaErrores).toBe("10016: fecha anterior");
    expect(data.comprobante.fiscal.estadoVisible).toBe("Rechazada");
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T10: solo las formas de pago reales mueven la caja
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-credito: formas de pago y flujo (CAJA-001 T10)", () => {
  beforeEach(() => {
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
      Sucursales: [{ SucursalId: 4n }],
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        DescontoStock: false,
        Comprobante_Factura: {
          ClienteId: 55n,
          Estado: 2,
          Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
        },
      }) as any,
    );
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) =>
      fn(tx)) as any);
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(4 as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
    vi.mocked(createNotaCredito).mockReset();
    // Servicio real contra una tx falsa: se ve qué toca de la caja
    tx.comprobante.create.mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    });
    tx.comprobante.update.mockResolvedValue({});
    tx.comprobante_NotaCredito.create.mockResolvedValue({});
    tx.caja.updateMany.mockResolvedValue({ count: 1 });
    tx.caja.count.mockResolvedValue(1);
    tx.articulo.findMany.mockResolvedValue([]);
    tx.detalleComprobante.create.mockResolvedValue({});
    tx.formaPago.create.mockResolvedValue({ Id: 1n });
    tx.formaPago_CtaCte.create.mockResolvedValue({});
    tx.movimiento.create.mockResolvedValue({ Id: 1n });
    tx.detalleCaja.findFirst.mockResolvedValue(null);
    tx.detalleCaja.create.mockResolvedValue({});
  });

  async function conServicioReal() {
    const real = await vi.importActual<typeof import("@/lib/services/comprobantes")>(
      "@/lib/services/comprobantes",
    );
    vi.mocked(createNotaCredito).mockImplementation(real.createNotaCredito);
    return real;
  }

  it("devolución en efectivo: una sola forma de pago real, salida de efectivo por esa línea", async () => {
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.EFECTIVO }));

    expect(res.status).toBe(201);
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany).toHaveBeenCalledWith({
      where: { Id: 40n, TenantId: 1n, SucursalId: 4n, FechaCierre: null },
      data: { TotalSalidaEfectivo: { increment: 1350 } },
    });
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: 40n,
      SucursalId: 4n,
      UsuarioId: 2n,
      TipoMovimiento: 2,
    });
  });

  it("devolución a cuenta corriente: la forma es crédito (tipo 4 con el cliente) y no suma a efectivo, tarjeta, cheque ni transferencia", async () => {
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));

    expect(res.status).toBe(201);
    expect(vi.mocked(createNotaCredito).mock.calls[0][1].formasPago).toEqual([
      { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 1350, clienteId: 55 },
    ]);
    const campos = tx.caja.updateMany.mock.calls.flatMap((c) =>
      Object.keys(c[0].data as Record<string, unknown>),
    );
    expect(campos).toEqual(["TotalSalidaCtaCte"]);
    expect(campos.some((c) => /Efectivo|Tarjeta|Cheque|Transf/.test(c))).toBe(false);
    expect(tx.formaPago_CtaCte.create).toHaveBeenCalledTimes(1);
  });

  it("una NC sin formas de pago no suma a la caja por el total (el Movimiento queda como evento)", async () => {
    const real = await conServicioReal();

    await real.createNotaCredito(
      tx as never,
      {
        tipoComprobante: 6,
        clienteId: 55,
        descuento: 0,
        detalles: [
          { articuloId: null, codigo: "", descripcion: "Ajuste", cantidad: 1, precio: 1000, iva: 21, subtotal: 1000, costo: 0 },
        ],
        formasPago: [],
      },
      1n,
      2n,
      3n,
      4,
      55,
      0,
      0,
      false,
      4n,
      40n,
      3n,
    );

    // Sin líneas de pago no hay acumuladores ni DetalleCaja: solo se confirma que la caja sigue abierta
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.count).toHaveBeenCalledWith({
      where: { Id: 40n, TenantId: 1n, SucursalId: 4n, FechaCierre: null },
    });
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T10): actor, body y caja cerrada con el servicio real.
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-credito: matriz transversal de caja (CAJA-001 T10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txAbierta = false;
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 2, sucursalId: 4 } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 2n,
      EmpleadoId: 3n,
      Sucursales: [{ SucursalId: 4n }],
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        DescontoStock: false,
        Comprobante_Factura: { ClienteId: 55n, Estado: 2, Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } } },
      }) as any,
    );
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: (t: unknown) => unknown) => fn(tx)) as any);
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 40n } } as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(4 as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
    vi.mocked(createNotaCredito).mockReset();
    vi.mocked(createNotaCredito).mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
    tx.comprobante.create.mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    });
    tx.comprobante.update.mockResolvedValue({});
    tx.comprobante_NotaCredito.create.mockResolvedValue({});
    tx.caja.updateMany.mockResolvedValue({ count: 1 });
    tx.caja.count.mockResolvedValue(1);
    tx.articulo.findMany.mockResolvedValue([]);
    tx.detalleComprobante.create.mockResolvedValue({});
    tx.formaPago.create.mockResolvedValue({ Id: 1n });
    tx.formaPago_CtaCte.create.mockResolvedValue({});
    tx.movimiento.create.mockResolvedValue({ Id: 1n });
    tx.detalleCaja.findFirst.mockResolvedValue(null);
    tx.detalleCaja.create.mockResolvedValue({});
  });

  async function conServicioReal() {
    const real = await vi.importActual<typeof import("@/lib/services/comprobantes")>(
      "@/lib/services/comprobantes",
    );
    vi.mocked(createNotaCredito).mockImplementation(real.createNotaCredito);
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
    const a = vi.mocked(createNotaCredito).mock.calls[0];
    expect(a[2]).toBe(1n);
    expect(a[3]).toBe(2n);
    expect(a[4]).toBe(3n);
    expect(a[10]).toBe(4n);
    expect(a[11]).toBe(40n);
  });

  it("COMPARTIDA: la NC queda a nombre de quien opera, no del responsable que abrió la caja", async () => {
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: 40n, UsuarioAperturaId: 99n },
      modalidad: "COMPARTIDA",
    } as any);
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.EFECTIVO }));

    expect(res.status).toBe(201);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({ UsuarioId: 2n, SucursalId: 4n });
    expect(tx.movimiento.create.mock.calls[0][0].data).toMatchObject({
      CajaId: 40n,
      UsuarioId: 2n,
      SucursalId: 4n,
      TipoMovimiento: 2,
    });
  });

  it.each([
    ["efectivo", TIPO_PAGO.EFECTIVO],
    ["cuenta corriente", TIPO_PAGO.CUENTA_CORRIENTE],
  ])(
    "caja cerrada entre medio con el servicio real (%s, 0 filas): 409, sin comprobante ni Movimiento ni ARCA, y la factura sigue bloqueada FOR UPDATE antes",
    async (_n, tipoPago) => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
        factura({
          FacturaElectronica: { Estado: "AUTORIZADO" },
          Comprobante_Factura: { ClienteId: 55n, Estado: 2, Persona_Cliente: { Persona: { Nombre: "Ana", Apellido: "Pérez" } } },
        }) as any,
      );
      tx.caja.updateMany.mockResolvedValue({ count: 0 });
      await conServicioReal();

      const res = await POST(pedido({ tipoPago }));

      expect(res.status).toBe(409);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
      expect(tx.comprobante_NotaCredito.create).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    },
  );

  it("devolución con tarjeta: una sola FormaPago y una salida de tarjeta (no de efectivo)", async () => {
    await conServicioReal();

    const res = await POST(pedido({ tipoPago: TIPO_PAGO.TARJETA, tipoTarjeta: "DEBITO" }));

    expect(res.status).toBe(201);
    expect(tx.formaPago.create).toHaveBeenCalledTimes(1);
    expect(tx.caja.updateMany.mock.calls.map((c) => c[0].data)).toEqual([
      { TotalSalidaTarjeta: { increment: 1350 } },
    ]);
  });
});
