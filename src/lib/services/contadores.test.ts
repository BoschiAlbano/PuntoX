/**
 * Tests para el servicio de contadores (getNextNumeroComprobante).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { getNextNumeroComprobante } from "./contadores";
import prisma from "@/DB/prisma";

vi.mock("@/DB/prisma", () => ({
  default: {
    contador: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    // Sin `tx`, el servicio abre su propia transacción (para que el lock tenga efecto).
    $transaction: vi.fn(async (cb: (t: unknown) => unknown) =>
      cb((await import("@/DB/prisma")).default),
    ),
    $executeRaw: vi.fn().mockResolvedValue(0),
  },
}));

describe("getNextNumeroComprobante", () => {
  beforeEach(() => vi.clearAllMocks());

  it("incrementa y retorna el siguiente número cuando existe contador", async () => {
    vi.mocked(prisma.contador.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Valor: 5,
      TenantId: BigInt(1),
      TipoComprobante: 1,
      EstaEliminado: false,
    } as any);
    vi.mocked(prisma.contador.update).mockResolvedValue({
      Id: BigInt(1),
      Valor: 6,
    } as any);

    const result = await getNextNumeroComprobante(BigInt(1), 1);
    expect(result).toBe(6);
    expect(prisma.contador.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { Id: BigInt(1) },
        data: { Valor: { increment: 1 } },
      }),
    );
  });

  it("crea contador nuevo cuando no existe", async () => {
    vi.mocked(prisma.contador.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.contador.create).mockResolvedValue({
      Id: BigInt(1),
      Valor: 0,
      TenantId: BigInt(1),
      TipoComprobante: 1,
    } as any);
    vi.mocked(prisma.contador.update).mockResolvedValue({
      Id: BigInt(1),
      Valor: 1,
    } as any);

    const result = await getNextNumeroComprobante(BigInt(1), 1);
    expect(result).toBe(1);
    expect(prisma.contador.create).toHaveBeenCalled();
    expect(prisma.contador.update).toHaveBeenCalled();
  });

  describe("A20 / D5 / R4: lock advisory del contador", () => {
    function crearTx() {
      return {
        $executeRaw: vi.fn().mockResolvedValue(0),
        contador: {
          findFirst: vi.fn().mockResolvedValue({ Id: 1n, Valor: 41 }),
          create: vi.fn().mockResolvedValue({ Id: 1n, Valor: 0 }),
          update: vi.fn().mockResolvedValue({ Id: 1n, Valor: 42 }),
        },
      };
    }

    /** La clave es el primer valor interpolado del template tag de $executeRaw. */
    function claveDelLock(tx: ReturnType<typeof crearTx>, llamada = 0) {
      return tx.$executeRaw.mock.calls[llamada][1] as string;
    }

    it("con tx, toma el lock ANTES de buscar el contador", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, null, tx as any);

      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      expect(tx.contador.findFirst).toHaveBeenCalledTimes(1);
      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.contador.findFirst.mock.invocationCallOrder[0],
      );
    });

    it("el lock se toma con pg_advisory_xact_lock(hashtextextended(clave, 0)) vía $executeRaw", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, null, tx as any);

      const sql = (tx.$executeRaw.mock.calls[0][0] as string[]).join("?");
      expect(sql).toContain("pg_advisory_xact_lock");
      expect(sql).toContain("hashtextextended");
    });

    it("la clave es contador:{tenantId}:{tipo} sin sucursal", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, null, tx as any);

      expect(claveDelLock(tx)).toBe("contador:7:3");
    });

    it("la clave NO lleva la sucursal aunque se pase sucursalId", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, 5n, tx as any);

      expect(claveDelLock(tx)).toBe("contador:7:3");
    });

    it("distintos tipos o comercios usan claves distintas", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, null, tx as any);
      await getNextNumeroComprobante(7n, 4, null, tx as any);
      await getNextNumeroComprobante(8n, 3, null, tx as any);

      expect(tx.$executeRaw.mock.calls.map((c) => c[1])).toEqual([
        "contador:7:3",
        "contador:7:4",
        "contador:8:3",
      ]);
    });

    it("sin tx, abre su propia transacción y hace todo adentro (lock incluido)", async () => {
      vi.mocked(prisma.contador.findFirst).mockResolvedValue({ Id: 1n, Valor: 41 } as any);
      vi.mocked(prisma.contador.update).mockResolvedValue({ Id: 1n, Valor: 42 } as any);

      const result = await getNextNumeroComprobante(7n, 3);

      expect(result).toBe(42);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      expect(vi.mocked(prisma.$executeRaw).mock.calls[0][1]).toBe("contador:7:3");
    });

    it("con tx NO abre otra transacción", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, null, tx as any);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("el where de la búsqueda no cambia: sin sucursal no filtra SucursalId", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, null, tx as any);

      expect(tx.contador.findFirst).toHaveBeenCalledWith({
        where: { TenantId: 7n, TipoComprobante: 3, EstaEliminado: false },
      });
    });

    it("el where de la búsqueda con sucursal sí filtra SucursalId", async () => {
      const tx = crearTx();

      await getNextNumeroComprobante(7n, 3, 5n, tx as any);

      expect(tx.contador.findFirst).toHaveBeenCalledWith({
        where: { TenantId: 7n, TipoComprobante: 3, EstaEliminado: false, SucursalId: 5n },
      });
    });

    it("contador inexistente: crea con Valor 0 e incrementa a 1", async () => {
      const tx = crearTx();
      tx.contador.findFirst.mockResolvedValue(null);
      tx.contador.create.mockResolvedValue({ Id: 9n, Valor: 0 });
      tx.contador.update.mockResolvedValue({ Id: 9n, Valor: 1 });

      const result = await getNextNumeroComprobante(7n, 3, 5n, tx as any);

      expect(result).toBe(1);
      expect(tx.contador.create).toHaveBeenCalledWith({
        data: {
          TenantId: 7n,
          TipoComprobante: 3,
          SucursalId: 5n,
          Valor: 0,
          EstaEliminado: false,
        },
      });
      expect(tx.contador.update).toHaveBeenCalledWith({
        where: { Id: 9n },
        data: { Valor: { increment: 1 } },
      });
      // El lock también precede a la creación
      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.contador.create.mock.invocationCallOrder[0],
      );
    });

    it("contador existente: no crea otro e incrementa el encontrado", async () => {
      const tx = crearTx();

      const result = await getNextNumeroComprobante(7n, 3, null, tx as any);

      expect(result).toBe(42);
      expect(tx.contador.create).not.toHaveBeenCalled();
      expect(tx.contador.update).toHaveBeenCalledWith({
        where: { Id: 1n },
        data: { Valor: { increment: 1 } },
      });
    });
  });
});
