/**
 * Tests del POST /api/CtaCteCliente (pago de cuenta corriente de un cliente).
 * SPEC-COR-001: A7 (cliente de otro comercio -> 404 sin escrituras), R1 y R2.
 * SPEC-CAJA-001 T09: contrato de caja (timeout -> auth/caja -> contador -> escrituras),
 * medios 1..5, la cuenta corriente no es plata (medio 4 -> 400) y rollback total.
 * Va en un archivo aparte de route.test.ts porque acá se usa el schema real de formas de pago.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { registrarPagoCuentaCorriente } from "@/lib/services/comprobantes";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { crearComprobanteSimulado } from "@/lib/cuentaCorriente/dbSimulada.testutil";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
// La foto de impresión tiene su propio test: acá solo hace falta que no toque la base (T02, servicio real)
vi.mock("@/lib/comprobantes/datosImpresion", () => ({
  tomarFotoComprobante: vi.fn().mockResolvedValue(undefined),
}));
// CAJA-001 T09: el timeout de locks se mockea (el resto del módulo, con el bloqueo del contador, es real)
// y la resolución de la caja (auth + lock + caja abierta, 403/409) también; se verifica el orden.
vi.mock("@/lib/db/lock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/lock")>()),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));
vi.mock("@/lib/services/comprobantes", async () => {
  const { z } = await import("zod");
  return {
    registrarPagoCuentaCorriente: vi.fn(),
    formaPagoSchema: z.object({
      tipoPago: z.number().int().min(1).max(5),
      monto: z.number().positive(),
    }),
  };
});
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    persona_Cliente: { findFirst: vi.fn() },
    comprobante: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const TENANT_ID = 7;

function crearTx() {
  return {
    // Lock advisory que toma getNextNumeroComprobante
    $executeRaw: vi.fn().mockResolvedValue(0),
    contador: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({ Id: 1n, Valor: 1 }),
      create: vi.fn().mockResolvedValue({ Id: 1n, Valor: 0 }),
    },
  };
}

function pagar(body: unknown) {
  return POST(
    new NextRequest("http://localhost:3000/api/CtaCteCliente", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
}

const bodyValido = {
  clienteId: 21,
  monto: 800,
  formasPago: [{ tipoPago: 1, monto: 800 }],
};

const ordenDe = (m: unknown, i = 0) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[i];

/** Deja todo listo para un cobro exitoso y devuelve la tx simulada. */
function prepararExito(sucursalId: number | null | undefined = 3, cajaId = 40n) {
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT_ID,
    usuarioId: 1,
    sucursalId,
  } as any);
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    Id: 1n,
    EmpleadoId: 9n,
    Sucursales: [{ EsDefault: true, SucursalId: 3n }],
  } as any);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: cajaId } } as any);
  vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as any);
  const tx = crearTx();
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
  vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 1 } as any);
  return tx;
}

describe("POST /api/CtaCteCliente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId: 3,
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ EsDefault: true, SucursalId: 3n }],
    } as any);
  });

  it("retorna 403 si no tiene permiso de escritura sobre clientes", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pagar(bodyValido);
    expect(res.status).toBe(403);
    expect(prisma.persona_Cliente.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  describe("A7 / R1 / R2: cliente de otro comercio", () => {
    it("responde 404 'Cliente no encontrado' y no abre la transacción ni registra el pago", async () => {
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue(null);

      const res = await pagar(bodyValido);
      const data = await res.json();

      expect(res.status).toBe(404);
      expect(data).toEqual({ error: "Cliente no encontrado" });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    });

    it("busca el cliente filtrando por el TenantId de la sesión a través de Persona (no del body)", async () => {
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue(null);

      await pagar(bodyValido);

      expect(prisma.persona_Cliente.findFirst).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(prisma.persona_Cliente.findFirst).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: 21n, Persona: { TenantId: BigInt(TENANT_ID) } });
    });

    it("un tenantId en el body no se acepta: 400 (schema estricto) y no se consulta nada", async () => {
      const res = await pagar({ ...bodyValido, tenantId: 999, TenantId: 999 });

      expect(res.status).toBe(400);
      expect(prisma.persona_Cliente.findFirst).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("la validación del cliente ocurre antes que cualquier escritura", async () => {
      const orden: string[] = [];
      vi.mocked(prisma.persona_Cliente.findFirst).mockImplementation((async () => {
        orden.push("persona_Cliente.findFirst");
        return null;
      }) as any);
      vi.mocked(prisma.$transaction).mockImplementation((async () => {
        orden.push("$transaction");
        return { Id: 1n, Numero: 1 };
      }) as any);

      await pagar(bodyValido);

      expect(orden).toEqual(["persona_Cliente.findFirst"]);
    });
  });

  describe("cliente propio (comportamiento sin cambios)", () => {
    it("registra el pago y responde 201 con comprobanteId y numero", async () => {
      prepararExito();

      const res = await pagar(bodyValido);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data).toEqual({
        success: true,
        message: "Pago registrado exitosamente",
        comprobanteId: 300,
        numero: 1,
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(registrarPagoCuentaCorriente).toHaveBeenCalledTimes(1);
      const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
      expect(args[1]).toBe(BigInt(TENANT_ID)); // tenantId de la sesión
      expect(args[6]).toBe(21); // clienteId
      expect(args[7]).toBe(800); // monto
    });
  });

  describe("A20: el número del recibo sale de getNextNumeroComprobante", () => {
    it("usa el contador existente (41 -> 42) y se lo pasa a registrarPagoCuentaCorriente", async () => {
      const tx = prepararExito();
      tx.contador.findFirst.mockResolvedValue({ Id: 5n, Valor: 41 });
      tx.contador.update.mockResolvedValue({ Id: 5n, Valor: 42 });
      vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 42 } as any);

      const res = await pagar(bodyValido);

      expect(res.status).toBe(201);
      expect((await res.json()).numero).toBe(42);
      expect(registrarPagoCuentaCorriente).toHaveBeenCalledTimes(1);
      const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
      expect(args[0]).toBe(tx); // misma transacción que el contador
      expect(args[9]).toBe(42); // número del contador
      expect(tx.contador.update).toHaveBeenCalledWith({
        where: { Id: 5n },
        data: { Valor: { increment: 1 } },
      });
    });

    it("pide el contador con la sucursal del usuario y toma el lock de contador:{tenant}:{tipo} dentro de la transacción", async () => {
      const tx = prepararExito();
      tx.contador.findFirst.mockResolvedValue({ Id: 5n, Valor: 41 });
      tx.contador.update.mockResolvedValue({ Id: 5n, Valor: 42 });
      vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 42 } as any);

      await pagar(bodyValido);

      // Sucursal activa (3n): filtra el contador por ella
      const where = tx.contador.findFirst.mock.calls[0][0].where;
      expect(where.SucursalId).toBe(3n);
      expect(where.TenantId).toBe(BigInt(TENANT_ID));
      // Lock con la clave sin sucursal, tomado antes de buscar el contador y de registrar el pago
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      const tipoRecibo = where.TipoComprobante;
      expect(tx.$executeRaw.mock.calls[0][1]).toBe(`contador:${TENANT_ID}:${tipoRecibo}`);
      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.contador.findFirst.mock.invocationCallOrder[0],
      );
      expect(tx.contador.update.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(registrarPagoCuentaCorriente).mock.invocationCallOrder[0],
      );
    });

    it("sin contador previo, el primer recibo es el número 1", async () => {
      const tx = prepararExito(); // findFirst -> null, update -> Valor 1

      await pagar(bodyValido);

      expect(tx.contador.create).toHaveBeenCalledTimes(1);
      expect(vi.mocked(registrarPagoCuentaCorriente).mock.calls[0][9]).toBe(1);
    });
  });

  describe("validaciones previas (sin cambios)", () => {
    it("400 'Datos inválidos' con clienteId no positivo, sin consultar cliente", async () => {
      const res = await pagar({ ...bodyValido, clienteId: -1 });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
      expect(prisma.persona_Cliente.findFirst).not.toHaveBeenCalled();
    });

    it("400 si el total de formas de pago no coincide con el monto", async () => {
      const res = await pagar({ ...bodyValido, monto: 100 });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("no coincide con el monto");
      expect(prisma.persona_Cliente.findFirst).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001, Tarea 7: D8 / R9 / R10. La sucursal sale del header (getAuthContext)
// o de la EsDefault del usuario. Desde CAJA-001 T09 la caja la resuelve, dentro de la
// transacción, exigirCajaParaEscritura con esa sucursal (el 400 por caja en otra
// sucursal pasó a ser el 409 "no hay una caja abierta en esta sucursal").
// ---------------------------------------------------------------------------
describe("POST /api/CtaCteCliente - sucursal y caja (D8, R9, R10)", () => {
  const SUCURSAL_DEFAULT = 8n;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
  });

  it("con header usa esa sucursal: la sesión de caja se resuelve con el tenant, el usuario y ese SucursalId", async () => {
    prepararExito(5);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(TENANT_ID),
      usuarioId: 1n,
      sucursalId: 5n,
    });
  });

  it("con header, el recibo y el contador quedan en esa sucursal y con la caja encontrada", async () => {
    const tx = prepararExito(5, 41n);

    await pagar(bodyValido);

    const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
    expect(args[4]).toBe(5n); // sucursal
    expect(args[5]).toBe(41n); // caja de la sesión
    expect(tx.contador.findFirst.mock.calls[0][0].where.SucursalId).toBe(5n);
  });

  it("sin header usa la sucursal EsDefault del usuario", async () => {
    const tx = prepararExito(null, 42n);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ EsDefault: true, SucursalId: SUCURSAL_DEFAULT }],
    } as any);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toMatchObject({
      sucursalId: SUCURSAL_DEFAULT,
    });
    const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
    expect(args[4]).toBe(SUCURSAL_DEFAULT);
    expect(args[5]).toBe(42n);
    expect(tx.contador.findFirst.mock.calls[0][0].where.SucursalId).toBe(SUCURSAL_DEFAULT);
  });

  it("el header gana sobre la EsDefault", async () => {
    prepararExito(5);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ EsDefault: true, SucursalId: SUCURSAL_DEFAULT }],
    } as any);

    await pagar(bodyValido);

    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toMatchObject({ sucursalId: 5n });
  });

  it("no hay caja abierta en la sucursal: 409, no se pide número ni se registra el pago", async () => {
    const tx = prepararExito(5);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const res = await pagar(bodyValido);

    expect(res.status).toBe(409);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.contador.findFirst).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("sin header y sin sucursal por defecto: su mensaje de hoy y no abre la transacción", async () => {
    prepararExito(null);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [],
    } as any);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "El usuario no tiene una sucursal por defecto asignada",
    );
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("caja en la sucursal: responde 201 como hoy", async () => {
    prepararExito(5);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      success: true,
      message: "Pago registrado exitosamente",
      comprobanteId: 300,
      numero: 1,
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T09: contrato de caja del cobro de cuenta corriente de un cliente.
// Orden de locks, permisos (caja:set + clientes:set), conflictos, medio 4 rechazado
// y rollback total. El recibo (tipo 7) entra a caja solo por los medios reales.
// ---------------------------------------------------------------------------
describe("CtaCteCliente: contrato de caja CAJA-001 T09 (cobro de cuenta corriente)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
  });

  describe("ruta POST", () => {
    it("pide clientes:set a getAuthContext y clientes:set como permiso de dominio (caja:set lo exige el resolver)", async () => {
      const tx = prepararExito();

      const res = await pagar(bodyValido);

      expect(res.status).toBe(201);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "clientes:set" });
      expect(exigirCajaParaEscritura).toHaveBeenCalledWith(
        tx,
        { tenantId: BigInt(TENANT_ID), usuarioId: 1n, sucursalId: 3n },
        { permisoDominio: "clientes:set" },
      );
    });

    it("orden: timeout de locks, autorización + caja, contador y recién después el registro del pago, todo en la transacción", async () => {
      const tx = prepararExito();

      await pagar(bodyValido);

      const timeout = ordenDe(configurarTimeoutLocks);
      const caja = ordenDe(exigirCajaParaEscritura);
      const contador = ordenDe(tx.$executeRaw); // lock del contador
      expect(timeout).toBeGreaterThan(ordenDe(prisma.$transaction));
      expect(timeout).toBeLessThan(caja);
      expect(caja).toBeLessThan(contador);
      expect(contador).toBeLessThan(ordenDe(registrarPagoCuentaCorriente));
      expect(configurarTimeoutLocks).toHaveBeenCalledWith(tx);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
      // La caja ya no se resuelve fuera de la transacción con el prisma global
      expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    });

    it("la transacción lleva el timeout de 30 s", async () => {
      prepararExito();

      await pagar(bodyValido);

      expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
    });

    it("403 sin caja:set o sin clientes:set: no hay contador ni se registra el pago", async () => {
      const tx = prepararExito();
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
      );

      const res = await pagar(bodyValido);

      expect(res.status).toBe(403);
      expect(tx.$executeRaw).not.toHaveBeenCalled();
      expect(tx.contador.findFirst).not.toHaveBeenCalled();
      expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    });

    it("403 sin clientes:set en getAuthContext: no abre la transacción", async () => {
      prepararExito();
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

      const res = await pagar(bodyValido);

      expect(res.status).toBe(403);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    });

    it("409 sin caja abierta: no se pide número ni se registra el pago", async () => {
      const tx = prepararExito();
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("No hay una caja abierta en esta sucursal"),
      );

      const res = await pagar(bodyValido);

      expect(res.status).toBe(409);
      expect(tx.$executeRaw).not.toHaveBeenCalled();
      expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    });

    it("409 si la caja se cerró entre medio: el servicio rechaza y no se confirma nada", async () => {
      prepararExito();
      vi.mocked(registrarPagoCuentaCorriente).mockRejectedValue(
        createError.conflict("La caja se cerró mientras se registraba la operación"),
      );
      const confirmadas: string[] = [];
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => {
        const r = await cb(crearTx());
        confirmadas.push("commit");
        return r;
      }) as any);

      const res = await pagar(bodyValido);

      expect(res.status).toBe(409);
      expect(confirmadas).toEqual([]);
    });

    it("rollback total: si el servicio falla la transacción rechaza y no responde 201", async () => {
      prepararExito();
      vi.mocked(registrarPagoCuentaCorriente).mockRejectedValue(new Error("falla de base"));
      const confirmadas: string[] = [];
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => {
        const r = await cb(crearTx());
        confirmadas.push("commit");
        return r;
      }) as any);

      const res = await pagar(bodyValido);

      expect(res.status).toBe(500);
      expect(confirmadas).toEqual([]);
    });

    it("medio 4 (cuenta corriente) en un recibo: 400 antes de abrir la transacción, sin escrituras", async () => {
      const tx = prepararExito();

      const res = await pagar({
        clienteId: 21,
        monto: 500,
        formasPago: [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 500 }],
      });

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("No se puede cobrar una deuda con cuenta corriente");
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
      expect(tx.$executeRaw).not.toHaveBeenCalled();
      expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    });

    it("medio 4 mezclado con efectivo en un pago mixto también se rechaza (400)", async () => {
      prepararExito();

      const res = await pagar({
        clienteId: 21,
        monto: 500,
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 200 },
        ],
      });

      expect(res.status).toBe(400);
      expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    });

    it.each([0, 6, 99, 1.5])("TipoPago %s inválido: 400 'Datos inválidos' sin abrir la transacción", async (tipoPago) => {
      prepararExito();

      const res = await pagar({ clienteId: 21, monto: 100, formasPago: [{ tipoPago, monto: 100 }] });

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("varias líneas del mismo medio llegan al servicio tal cual (cada una es un pago legítimo)", async () => {
      prepararExito();

      const res = await pagar({
        clienteId: 21,
        monto: 500,
        formasPago: [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 },
        ],
      });

      expect(res.status).toBe(201);
      expect(vi.mocked(registrarPagoCuentaCorriente).mock.calls[0][8]).toEqual([
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 },
      ]);
    });

    it("no compara el monto con la deuda del cliente: no consulta comprobantes y acepta cualquier monto", async () => {
      prepararExito();

      const res = await pagar({
        clienteId: 21,
        monto: 999_999,
        formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 999_999 }],
      });

      expect(res.status).toBe(201);
      expect(prisma.comprobante.findMany).not.toHaveBeenCalled();
    });

    it("los mensajes y códigos actuales: usuario inexistente 401, usuario sin empleado 400, cliente de otro comercio 404", async () => {
      prepararExito();
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
      const sinUsuario = await pagar(bodyValido);
      expect(sinUsuario.status).toBe(401);
      expect(await sinUsuario.json()).toEqual({ error: "Usuario no encontrado" });

      prepararExito();
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
        Id: 1n,
        EmpleadoId: null,
        Sucursales: [{ EsDefault: true, SucursalId: 3n }],
      } as any);
      const sinEmpleado = await pagar(bodyValido);
      expect(sinEmpleado.status).toBe(400);
      expect((await sinEmpleado.json()).error).toBe(
        "El usuario no tiene un empleado asociado para registrar pagos.",
      );

      prepararExito();
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue(null);
      const otroComercio = await pagar(bodyValido);
      expect(otroComercio.status).toBe(404);
      expect(await otroComercio.json()).toEqual({ error: "Cliente no encontrado" });
      expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    });

    it("el usuario se busca por el Id de la sesión y el TenantId (no por Supabase)", async () => {
      prepararExito();

      await pagar(bodyValido);

      const arg = vi.mocked(prisma.usuario.findFirst).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: 1n, TenantId: BigInt(TENANT_ID), EstaEliminado: false });
    });
  });

  describe("registrarPagoCuentaCorriente real (escritor del recibo, con tx simulada)", () => {
    /** tx con todo lo que toca el servicio; los modelos que no deberían usarse son espías. */
    function crearTxServicio() {
      return {
        comprobante: { create: vi.fn().mockResolvedValue({ Id: 300n }) },
        configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
        formaPago: { create: vi.fn().mockResolvedValue({ Id: 901n }) },
        formaPago_CtaCte: { create: vi.fn() },
        formaPago_Tarjeta: { create: vi.fn() },
        formaPago_Cheque: { create: vi.fn() },
        movimiento: { create: vi.fn().mockResolvedValue({ Id: 700n }) },
        movimiento_CuentaCorriente: { create: vi.fn().mockResolvedValue({ Id: 700n }) },
        comprobante_CuentaCorriente: { create: vi.fn() },
        caja: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          count: vi.fn().mockResolvedValue(1),
          update: vi.fn(),
        },
        detalleCaja: {
          findFirst: vi.fn().mockResolvedValue(null),
          update: vi.fn(),
          create: vi.fn(),
        },
        $executeRaw: vi.fn(),
      };
    }

    /** Condición de toda escritura sobre la caja: la resuelta, de la sucursal y todavía abierta. */
    const dondeCaja = { Id: 40n, TenantId: 7n, SucursalId: 3n, FechaCierre: null };

    async function pagarReal(
      tx: ReturnType<typeof crearTxServicio>,
      formasPago: { tipoPago: number; monto: number }[],
    ) {
      const real = await vi.importActual<typeof import("@/lib/services/comprobantes")>(
        "@/lib/services/comprobantes",
      );
      const monto = formasPago.reduce((s, f) => s + f.monto, 0);
      return real.registrarPagoCuentaCorriente(tx as any, 7n, 1n, 9n, 3n, 40n, 21, monto, formasPago, 5);
    }

    it("efectivo: comprobante tipo 7 en la sucursal, FormaPago por ComprobanteId, Movimiento ENTRADA con SucursalId y actor, entrada de caja y DetalleCaja", async () => {
      const tx = crearTxServicio();

      await pagarReal(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 800 }]);

      expect((tx.comprobante.create.mock.calls[0][0] as any).data).toMatchObject({
        TenantId: 7n,
        UsuarioId: 1n,
        EmpleadoId: 9n,
        SucursalId: 3n,
        Numero: 5,
        Total: 800,
        TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
      });
      expect((tx.formaPago.create.mock.calls[0][0] as any).data).toEqual({
        TenantId: 7n,
        ComprobanteId: 300n,
        TipoPago: TIPO_PAGO.EFECTIVO,
        Monto: 800,
        EstaEliminado: false,
      });
      const mov = (tx.movimiento.create.mock.calls[0][0] as any).data;
      expect(mov).toMatchObject({
        CajaId: 40n,
        TenantId: 7n,
        SucursalId: 3n,
        UsuarioId: 1n,
        ComprobanteId: 300n,
        Monto: 800,
        TipoMovimiento: 1,
      });
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: dondeCaja,
        data: { TotalEntradaEfectivo: { increment: 800 } },
      });
      expect(tx.detalleCaja.create).toHaveBeenCalledWith({
        data: { CajaId: 40n, TipoPago: TIPO_PAGO.EFECTIVO, TenantId: 7n, Monto: 800, EstaEliminado: false },
      });
      expect(tx.comprobante_CuentaCorriente.create).toHaveBeenCalledWith({
        data: { Id: 300n, ClienteId: 21n, MovimientoCuentaCorrienteId: 700n },
      });
    });

    it("la caja se reclama (condicionada a abierta) antes de escribir el comprobante", async () => {
      const tx = crearTxServicio();

      await pagarReal(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }]);

      expect(ordenDe(tx.caja.updateMany)).toBeLessThan(ordenDe(tx.comprobante.create));
      expect(tx.caja.update).not.toHaveBeenCalled();
    });

    it("una forma CUENTA_CORRIENTE dentro del recibo se rechaza (400) y no escribe nada: la deuda no es dinero", async () => {
      const tx = crearTxServicio();

      await expect(pagarReal(tx, [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 500 }])).rejects.toMatchObject({
        statusCode: 400,
      });

      expect(tx.caja.updateMany).not.toHaveBeenCalled();
      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.formaPago_CtaCte.create).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
    });

    it.each([0, 6, 99, 1.5])("TipoPago %s inválido: 400 antes de escribir", async (tipoPago) => {
      const tx = crearTxServicio();

      await expect(pagarReal(tx, [{ tipoPago, monto: 100 }])).rejects.toMatchObject({ statusCode: 400 });

      expect(tx.caja.updateMany).not.toHaveBeenCalled();
      expect(tx.comprobante.create).not.toHaveBeenCalled();
    });

    it("pago mixto: una FormaPago por medio y una sola actualización de Caja con los dos acumuladores", async () => {
      const tx = crearTxServicio();
      tx.formaPago.create.mockResolvedValueOnce({ Id: 901n }).mockResolvedValueOnce({ Id: 902n });

      await pagarReal(tx, [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
        { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 200 },
      ]);

      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect((tx.movimiento.create.mock.calls[0][0] as any).data.Monto).toBe(500);
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: dondeCaja,
        data: {
          TotalEntradaEfectivo: { increment: 300 },
          TotalEntradaTransf: { increment: 200 },
        },
      });
    });

    it("varias líneas del mismo medio: una FormaPago por línea y el acumulador suma cada una una sola vez", async () => {
      const tx = crearTxServicio();
      tx.formaPago.create.mockResolvedValueOnce({ Id: 901n }).mockResolvedValueOnce({ Id: 902n });

      await pagarReal(tx, [
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 },
        { tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 },
      ]);

      expect(tx.formaPago.create).toHaveBeenCalledTimes(2);
      expect(tx.movimiento.create).toHaveBeenCalledTimes(1);
      expect(tx.caja.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.caja.updateMany).toHaveBeenCalledWith({
        where: dondeCaja,
        data: { TotalEntradaEfectivo: { increment: 500 } },
      });
      // Nada de cuenta corriente: no es plata
      const data = (tx.caja.updateMany.mock.calls[0][0] as any).data;
      expect(Object.keys(data)).toEqual(["TotalEntradaEfectivo"]);
    });

    it("si la caja se cerró (0 filas): 409 y no se escribe comprobante, pagos, movimiento ni vínculo de cuenta corriente", async () => {
      const tx = crearTxServicio();
      tx.caja.updateMany.mockResolvedValue({ count: 0 });

      await expect(pagarReal(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 800 }])).rejects.toMatchObject({
        statusCode: 409,
      });

      expect(tx.comprobante.create).not.toHaveBeenCalled();
      expect(tx.formaPago.create).not.toHaveBeenCalled();
      expect(tx.movimiento.create).not.toHaveBeenCalled();
      expect(tx.detalleCaja.create).not.toHaveBeenCalled();
      expect(tx.comprobante_CuentaCorriente.create).not.toHaveBeenCalled();
    });

    it("rollback total: si falla el Movimiento el servicio rechaza y no llega al vínculo de cuenta corriente", async () => {
      const tx = crearTxServicio();
      tx.movimiento.create.mockRejectedValue(new Error("falla de base"));

      await expect(pagarReal(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 800 }])).rejects.toThrow("falla de base");

      expect(tx.movimiento_CuentaCorriente.create).not.toHaveBeenCalled();
      expect(tx.comprobante_CuentaCorriente.create).not.toHaveBeenCalled();
    });

    it("no toma lock ni resuelve la caja: usa la que le pasa la ruta", async () => {
      const tx = crearTxServicio();

      await pagarReal(tx, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }]);

      expect(tx.$executeRaw).not.toHaveBeenCalled();
      expect(tx.movimiento.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ CajaId: 40n }),
      });
    });
  });

  describe("GET: la cuenta corriente del cliente nace de FormaPago CUENTA_CORRIENTE, no de la factura diferida", () => {
    const fecha = (dia: number) => new Date(`2026-12-0${dia}T12:00:00Z`);

    beforeEach(() => {
      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: TENANT_ID, usuarioId: 1 } as any);
    });

    function verCuenta() {
      return GET(new NextRequest("http://localhost:3000/api/CtaCteCliente?clienteId=21"));
    }

    // Caracterización CAJA-001 T02, adaptada a SPEC-CTA-001: la lectura única (src/lib/cuentaCorriente)
    it("la deuda sale de la parte en cuenta corriente del cliente y de los recibos tipo 7, del comercio de la sesión y sin filtrar por sucursal", async () => {
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);

      const res = await verCuenta();

      expect(res.status).toBe(200);
      const [facturas, pagos] = vi.mocked(prisma.comprobante.findMany).mock.calls.map((c) => (c[0] as any).where);
      expect(facturas.TenantId).toBe(BigInt(TENANT_ID));
      expect(facturas.EstaEliminado).toBe(false);
      expect(facturas.FormaPago).toEqual({
        some: { TipoPago: TIPO_PAGO.CUENTA_CORRIENTE, FormaPago_CtaCte: { ClienteId: { in: [21n] } } },
      });
      expect(pagos).toEqual({
        TenantId: BigInt(TENANT_ID),
        EstaEliminado: false,
        TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
        Comprobante_CuentaCorriente: { ClienteId: { in: [21n] } },
      });
      expect(facturas).not.toHaveProperty("SucursalId");
      expect(pagos).not.toHaveProperty("SucursalId");
    });

    // Caracterización CAJA-001 T02: el saldo acumulado de hoy no cambia
    it("suma como deuda solo la parte CUENTA_CORRIENTE de la factura, la nota de crédito y el recibo restan, y el saldo es el acumulado", async () => {
      const cc = (monto: number) => ({ TipoPago: TIPO_PAGO.CUENTA_CORRIENTE, Monto: monto, ClienteId: 21n });
      const T = BigInt(TENANT_ID);
      const sim = crearComprobanteSimulado([
        { Id: 1n, TenantId: T, TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B, Fecha: fecha(1), Numero: 10, FormaPago: [{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 400 }, cc(600)] },
        { Id: 2n, TenantId: T, TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, Fecha: fecha(3), Numero: 11, FormaPago: [cc(100)] },
        { Id: 3n, TenantId: T, TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE, Fecha: fecha(2), Numero: 12, Total: 200, cobro: { ClienteId: 21n } },
      ]);
      vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);

      const res = await verCuenta();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.items.map((i: any) => [i.tipo, i.debe, i.haber, i.saldo])).toEqual([
        ["Factura B", 600, 0, 600],
        ["Pago", 0, 200, 400],
        ["Nota de Crédito", 0, 100, 300],
      ]);
      expect(data.saldoTotal).toBe(300);
    });

    it("403 sin clientes:get y 400 'Cliente ID es requerido'", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
      expect((await verCuenta()).status).toBe(403);

      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: TENANT_ID, usuarioId: 1 } as any);
      const sinCliente = await GET(new NextRequest("http://localhost:3000/api/CtaCteCliente"));
      expect(sinCliente.status).toBe(400);
      expect(await sinCliente.json()).toEqual({ error: "Cliente ID es requerido" });
    });
  });
});

// ---------------------------------------------------------------------------
// Matriz transversal de caja (CAJA-001 T09): actor, body y tenant del cobro de cuenta corriente.
// ---------------------------------------------------------------------------

describe("POST /api/CtaCteCliente — matriz transversal de caja (CAJA-001 T09)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(registrarPagoCuentaCorriente).mockReset();
  });

  it("el tenant, el actor, el empleado, la sucursal y la caja nunca salen del body", async () => {
    const tx = prepararExito(3, 40n);

    // El schema es estricto: lo que el body trae de más se rechaza (400) sin tocar nada
    const conExtras = await pagar({
      ...bodyValido,
      tenantId: 999,
      usuarioId: 999,
      empleadoId: 999,
      sucursalId: 999,
      cajaId: 999,
    });
    expect(conExtras.status).toBe(400);
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
      tenantId: BigInt(TENANT_ID),
      usuarioId: 1n,
      sucursalId: 3n,
    });
    expect(vi.mocked(registrarPagoCuentaCorriente).mock.calls[0].slice(0, 7)).toEqual([
      tx,
      BigInt(TENANT_ID),
      1n, // actor
      9n, // empleado del usuario de la sesión
      3n, // sucursal activa
      40n, // caja resuelta en la tx
      bodyValido.clienteId,
    ]);
  });

  it("COMPARTIDA: el recibo se registra a nombre de quien cobra, aunque la caja la haya abierto otro usuario", async () => {
    prepararExito(3, 40n);
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
      caja: { Id: 40n, UsuarioAperturaId: 99n },
      modalidad: "COMPARTIDA",
    } as any);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    const a = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
    expect(a[2]).toBe(1n);
    expect(a[5]).toBe(40n);
  });

  it("403 del resolver (caja suspendida, no es el responsable en TURNO_UNICO): no hay contador ni se registra el pago", async () => {
    prepararExito(3, 40n);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.forbidden("La caja está a cargo de Laura: solo el responsable puede operarla"),
    );

    const res = await pagar(bodyValido);

    expect(res.status).toBe(403);
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    expect(vi.mocked(configurarTimeoutLocks)).toHaveBeenCalledTimes(1);
  });

  it("el medio 4 y los medios fuera de 1..5 no abren la transacción ni toman ningún lock", async () => {
    prepararExito(3, 40n);

    for (const tipoPago of [TIPO_PAGO.CUENTA_CORRIENTE, 0, 6]) {
      const res = await pagar({ ...bodyValido, formasPago: [{ tipoPago, monto: 800 }] });
      expect(res.status, String(tipoPago)).toBe(400);
    }

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(configurarTimeoutLocks).not.toHaveBeenCalled();
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CTA-001 T06: cobro aplicado a una factura (D8, PD4, PD8)
// ---------------------------------------------------------------------------
describe("POST /api/CtaCteCliente — cobro aplicado a una factura (SPEC-CTA-001, D8)", () => {
  const T = BigInt(TENANT_ID);
  const f = (d: string) => new Date(`${d}T15:00:00Z`);
  const cc = (monto: number, clienteId = 21n) => ({
    TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
    Monto: monto,
    ClienteId: clienteId,
  });

  /** Prepara el éxito y le da a la tx la lectura de comprobantes (simulada) y la factura elegida. */
  function prepararConFactura(
    comprobantes: Parameters<typeof crearComprobanteSimulado>[0],
    facturaEncontrada: { Id: bigint; TipoComprobante: number } | null,
  ) {
    const tx = prepararExito();
    const sim = crearComprobanteSimulado(comprobantes);
    (tx as any).comprobante = {
      findFirst: vi.fn().mockResolvedValue(facturaEncontrada),
      findMany: vi.fn(sim.findMany),
    };
    return tx as typeof tx & { comprobante: { findFirst: ReturnType<typeof vi.fn> } };
  }

  const FACTURA_PROPIA = {
    Id: 100n,
    TenantId: T,
    TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    Fecha: f("2026-11-01"),
    FormaPago: [cc(500)],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirCajaParaEscritura).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
  });

  it("factura propia con deuda: 201 y el servicio recibe la factura elegida", async () => {
    const tx = prepararConFactura([FACTURA_PROPIA], { Id: 100n, TipoComprobante: FACTURA_PROPIA.TipoComprobante });

    const res = await pagar({ ...bodyValido, facturaImputadaId: 100 });

    expect(res.status).toBe(201);
    // La factura se busca por el comercio de la sesión
    expect(tx.comprobante.findFirst.mock.calls[0][0].where).toEqual({
      Id: 100n,
      TenantId: T,
      EstaEliminado: false,
    });
    const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
    expect(args[10]).toEqual({ facturaImputadaId: 100n });
  });

  it("sin factura elegida no lee nada de la cuenta corriente y el servicio recibe opciones indefinidas (R9)", async () => {
    const tx = prepararConFactura([FACTURA_PROPIA], null);

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    expect(tx.comprobante.findFirst).not.toHaveBeenCalled();
    expect((tx as any).comprobante.findMany).not.toHaveBeenCalled();
    expect(vi.mocked(registrarPagoCuentaCorriente).mock.calls[0][10]).toBeUndefined();
  });

  it("la validación va antes del número de recibo y de cualquier escritura", async () => {
    const tx = prepararConFactura([], null);

    const res = await pagar({ ...bodyValido, facturaImputadaId: 100 });

    expect(res.status).toBe(400);
    expect(tx.contador.findFirst).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("factura de otro cliente: 400 y no se registra el cobro", async () => {
    prepararConFactura(
      [{ ...FACTURA_PROPIA, FormaPago: [cc(500, 22n)] }],
      { Id: 100n, TipoComprobante: FACTURA_PROPIA.TipoComprobante },
    );

    const res = await pagar({ ...bodyValido, facturaImputadaId: 100 });

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("no tiene deuda");
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("factura de otro comercio (no se encuentra con el TenantId de la sesión): 400", async () => {
    prepararConFactura([{ ...FACTURA_PROPIA, TenantId: 99n }], null);

    const res = await pagar({ ...bodyValido, facturaImputadaId: 100 });

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe("La factura elegida no existe");
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("factura sin pendiente (ya pagada por cobros anteriores): 400", async () => {
    prepararConFactura(
      [
        FACTURA_PROPIA,
        {
          Id: 200n,
          TenantId: T,
          TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
          Fecha: f("2026-11-10"),
          Total: 500,
          cobro: { ClienteId: 21n, FacturaImputadaId: 100n },
        },
      ],
      { Id: 100n, TipoComprobante: FACTURA_PROPIA.TipoComprobante },
    );

    const res = await pagar({ ...bodyValido, facturaImputadaId: 100 });

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe("La factura elegida ya está pagada");
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("comprobante de un tipo que no suma al debe (un cobro): 400", async () => {
    prepararConFactura([], {
      Id: 200n,
      TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
    });

    const res = await pagar({ ...bodyValido, facturaImputadaId: 200 });

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("no es una factura");
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("esperaFactura en el body: 400 (PD8), sin abrir la transacción", async () => {
    prepararConFactura([], null);

    const res = await pagar({ ...bodyValido, esperaFactura: true });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Datos inválidos");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("un campo cualquiera de más en el body: 400", async () => {
    prepararConFactura([], null);

    const res = await pagar({ ...bodyValido, cualquierCosa: 1 });

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([0, -3, 1.5, "7"])("facturaImputadaId %s inválido: 400 'Datos inválidos'", async (facturaImputadaId) => {
    prepararConFactura([], null);

    const res = await pagar({ ...bodyValido, facturaImputadaId });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Datos inválidos");
  });
});

describe("registrarPagoCuentaCorriente real — factura elegida y espera (SPEC-CTA-001, D8 y D10)", () => {
  function crearTxServicio() {
    return {
      comprobante: { create: vi.fn().mockResolvedValue({ Id: 300n }) },
      configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
      formaPago: { create: vi.fn().mockResolvedValue({ Id: 901n }) },
      movimiento: { create: vi.fn().mockResolvedValue({ Id: 700n }) },
      movimiento_CuentaCorriente: { create: vi.fn().mockResolvedValue({ Id: 700n }) },
      comprobante_CuentaCorriente: { create: vi.fn() },
      caja: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      detalleCaja: { findFirst: vi.fn().mockResolvedValue(null), update: vi.fn(), create: vi.fn() },
    };
  }

  async function pagarReal(tx: ReturnType<typeof crearTxServicio>, opciones?: any) {
    const real = await vi.importActual<typeof import("@/lib/services/comprobantes")>(
      "@/lib/services/comprobantes",
    );
    return real.registrarPagoCuentaCorriente(
      tx as any, 7n, 1n, 9n, 3n, 40n, 21, 100, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], 5, opciones,
    );
  }

  it("guarda FacturaImputadaId en el vínculo del cobro", async () => {
    const tx = crearTxServicio();

    await pagarReal(tx, { facturaImputadaId: 100n });

    expect(tx.comprobante_CuentaCorriente.create).toHaveBeenCalledWith({
      data: { Id: 300n, ClienteId: 21n, MovimientoCuentaCorrienteId: 700n, FacturaImputadaId: 100n },
    });
  });

  it("guarda EsperaFactura cuando el cobro espera la factura de un pedido", async () => {
    const tx = crearTxServicio();

    await pagarReal(tx, { esperaFactura: true });

    expect(tx.comprobante_CuentaCorriente.create).toHaveBeenCalledWith({
      data: { Id: 300n, ClienteId: 21n, MovimientoCuentaCorrienteId: 700n, EsperaFactura: true },
    });
  });

  it("factura y espera juntas: 400 antes de escribir cualquier cosa", async () => {
    const tx = crearTxServicio();

    await expect(pagarReal(tx, { facturaImputadaId: 100n, esperaFactura: true })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(tx.comprobante_CuentaCorriente.create).not.toHaveBeenCalled();
  });

  it("esperaFactura en false con factura elegida es válido (no se guarda la espera)", async () => {
    const tx = crearTxServicio();

    await pagarReal(tx, { facturaImputadaId: 100n, esperaFactura: false });

    expect(tx.comprobante_CuentaCorriente.create).toHaveBeenCalledWith({
      data: { Id: 300n, ClienteId: 21n, MovimientoCuentaCorrienteId: 700n, FacturaImputadaId: 100n },
    });
  });
});
