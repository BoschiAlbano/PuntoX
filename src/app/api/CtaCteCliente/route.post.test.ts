/**
 * Tests del POST /api/CtaCteCliente (pago de cuenta corriente de un cliente).
 * SPEC-COR-001: A7 (cliente de otro comercio -> 404 sin escrituras), R1 y R2.
 * Va en un archivo aparte de route.test.ts porque acá se usa el schema real de formas de pago.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { getSupabaseServerClient } from "@/lib/supabase/serverClient";
import { registrarPagoCuentaCorriente } from "@/lib/services/comprobantes";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/supabase/serverClient", () => ({ getSupabaseServerClient: vi.fn() }));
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

describe("POST /api/CtaCteCliente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId: 3,
    } as any);
    vi.mocked(getSupabaseServerClient).mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "auth-1" } } }) },
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ EsDefault: true, SucursalId: 3n }],
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: 40n } as any);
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

      await pagar({ ...bodyValido, tenantId: 999, TenantId: 999 });

      expect(prisma.persona_Cliente.findFirst).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(prisma.persona_Cliente.findFirst).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: 21n, Persona: { TenantId: BigInt(TENANT_ID) } });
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
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as any);
      const tx = crearTx();
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
      vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 1 } as any);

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
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as any);
      const tx = crearTx();
      tx.contador.findFirst.mockResolvedValue({ Id: 5n, Valor: 41 });
      tx.contador.update.mockResolvedValue({ Id: 5n, Valor: 42 });
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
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
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as any);
      const tx = crearTx();
      tx.contador.findFirst.mockResolvedValue({ Id: 5n, Valor: 41 });
      tx.contador.update.mockResolvedValue({ Id: 5n, Valor: 42 });
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
      vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 42 } as any);

      await pagar(bodyValido);

      // Sucursal por defecto del usuario (3n): filtra el contador por ella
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
      vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as any);
      const tx = crearTx(); // findFirst -> null, update -> Valor 1
      vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
      vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 1 } as any);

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

    it("400 si no hay caja abierta", async () => {
      vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
      const res = await pagar(bodyValido);
      expect(res.status).toBe(400);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001, Tarea 7: D8 / R9 / R10. La sucursal sale del header (getAuthContext)
// o de la EsDefault del usuario, y la caja la busca buscarCajaAbierta con esa sucursal.
// ---------------------------------------------------------------------------
describe("POST /api/CtaCteCliente - sucursal y caja (D8, R9, R10)", () => {
  const SUCURSAL_DEFAULT = 8n;
  const MSG_OTRA = "Tu caja está abierta en Sucursal Norte: cambiá a esa sucursal";

  function authConSucursal(sucursalId: number | null | undefined) {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      sucursalId,
    } as any);
  }

  /** Cajas del usuario: `enSucursal` según SucursalId igual; `enOtra` si pregunta por `not`. */
  function cajas(opts: { enSucursal?: bigint; enOtra?: { Nombre: string } | null }) {
    vi.mocked(prisma.caja.findFirst).mockImplementation((async ({ where }: any) => {
      if (where.SucursalId && typeof where.SucursalId === "bigint") {
        return opts.enSucursal ? { Id: opts.enSucursal } : null;
      }
      if (where.SucursalId?.not !== undefined && opts.enOtra !== undefined) {
        return { Id: 50n, Sucursal: opts.enOtra };
      }
      return null;
    }) as any);
  }

  function exito() {
    vi.mocked(prisma.persona_Cliente.findFirst).mockResolvedValue({ Id: 21n } as any);
    const tx = crearTx();
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
    vi.mocked(registrarPagoCuentaCorriente).mockResolvedValue({ Id: 300n, Numero: 1 } as any);
    return tx;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(getSupabaseServerClient).mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "auth-1" } } }) },
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [{ EsDefault: true, SucursalId: SUCURSAL_DEFAULT }],
    } as any);
  });

  it("con header usa esa sucursal: busca la caja del usuario con ese SucursalId", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 40n });
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where.SucursalId).toBe(5n);
    expect(where.UsuarioAperturaId).toBe(1n);
    expect(where.TenantId).toBe(BigInt(TENANT_ID));
    expect(where.FechaCierre).toBeNull();
    expect(where.EstaEliminado).toBe(false);
  });

  it("con header, el recibo y el contador quedan en esa sucursal y con la caja encontrada", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 41n });
    const tx = exito();

    await pagar(bodyValido);

    const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
    expect(args[4]).toBe(5n); // sucursal
    expect(args[5]).toBe(41n); // caja
    expect(tx.contador.findFirst.mock.calls[0][0].where.SucursalId).toBe(5n);
  });

  it("sin header usa la sucursal EsDefault del usuario", async () => {
    authConSucursal(undefined);
    cajas({ enSucursal: 42n });
    const tx = exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(201);
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where.SucursalId).toBe(SUCURSAL_DEFAULT);
    const args = vi.mocked(registrarPagoCuentaCorriente).mock.calls[0];
    expect(args[4]).toBe(SUCURSAL_DEFAULT);
    expect(args[5]).toBe(42n);
    expect(tx.contador.findFirst.mock.calls[0][0].where.SucursalId).toBe(SUCURSAL_DEFAULT);
  });

  it("el header gana sobre la EsDefault (no se consulta la caja de la default)", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 40n });
    exito();

    await pagar(bodyValido);

    for (const call of vi.mocked(prisma.caja.findFirst).mock.calls) {
      expect((call[0] as any).where.SucursalId).not.toBe(SUCURSAL_DEFAULT);
    }
  });

  it("caja abierta en otra sucursal: 400 con el nombre de esa sucursal y sin guardar nada", async () => {
    authConSucursal(5);
    cajas({ enOtra: { Nombre: "Sucursal Norte" } });
    exito();

    const res = await pagar(bodyValido);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe(MSG_OTRA);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
    expect(prisma.persona_Cliente.findFirst).not.toHaveBeenCalled();
  });

  it("caja en otra sucursal sin nombre: el mensaje dice 'otra sucursal'", async () => {
    authConSucursal(5);
    cajas({ enOtra: null });
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(
      "Tu caja está abierta en otra sucursal: cambiá a esa sucursal",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin caja en ninguna sucursal: su mensaje de hoy, sin transacción", async () => {
    authConSucursal(5);
    cajas({});
    exito();

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("No tienes una caja abierta para registrar el pago");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(registrarPagoCuentaCorriente).not.toHaveBeenCalled();
  });

  it("sin header y sin sucursal por defecto: su mensaje de hoy y no busca caja", async () => {
    authConSucursal(null);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1n,
      EmpleadoId: 9n,
      Sucursales: [],
    } as any);
    cajas({ enSucursal: 40n });

    const res = await pagar(bodyValido);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "El usuario no tiene una sucursal por defecto asignada",
    );
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("caja en la sucursal: responde 201 como hoy", async () => {
    authConSucursal(5);
    cajas({ enSucursal: 40n });
    exito();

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
