import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  assertReferenciasDelTenant,
  assertReferenciasFinancieras,
  assertSucursalActivaDelTenant,
} from "./pertenencia";
import { AppErrorClass } from "@/lib/errors/types";

vi.mock("@/DB/prisma", () => ({
  default: {
    marca: { count: vi.fn() },
    rubro: { count: vi.fn() },
    unidadMedida: { count: vi.fn() },
    listaPrecio: { count: vi.fn() },
    articulo: { count: vi.fn() },
    tarjeta: { count: vi.fn() },
    cheque: { count: vi.fn() },
    sucursal: { count: vi.fn() },
  },
}));

describe("assertReferenciasDelTenant", () => {
  beforeEach(() => vi.clearAllMocks());

  it("acepta referencias del comercio (filtrando por TenantId)", async () => {
    vi.mocked(prisma.marca.count).mockResolvedValue(1);
    vi.mocked(prisma.listaPrecio.count).mockResolvedValue(2);
    await expect(
      assertReferenciasDelTenant(3, { marcaId: 10, listaPrecioIds: [1, 2, 2] }),
    ).resolves.toBeUndefined();
    expect(prisma.marca.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: 3n } });
    // Ids repetidos cuentan una sola vez
    expect(prisma.listaPrecio.count).toHaveBeenCalledWith({
      where: { Id: { in: [1n, 2n] }, TenantId: 3n },
    });
  });

  it("rechaza una marca de otro comercio", async () => {
    vi.mocked(prisma.marca.count).mockResolvedValue(0);
    await expect(assertReferenciasDelTenant(3, { marcaId: 99 })).rejects.toThrow(
      "Marca no válida para este comercio",
    );
  });

  it("rechaza si alguna lista de precios no es del comercio", async () => {
    vi.mocked(prisma.listaPrecio.count).mockResolvedValue(1);
    await expect(assertReferenciasDelTenant(3, { listaPrecioIds: [1, 50] })).rejects.toThrow(
      "Lista de precios no válida",
    );
  });

  it("rechaza un componente de combo de otro comercio", async () => {
    vi.mocked(prisma.articulo.count).mockResolvedValue(0);
    await expect(assertReferenciasDelTenant(3, { articuloIds: [77] })).rejects.toThrow(
      "Artículo del combo no válido para este comercio",
    );
  });

  it("no consulta nada si no hay referencias (edición parcial)", async () => {
    await assertReferenciasDelTenant(3, { marcaId: undefined, listaPrecioIds: [] });
    expect(prisma.marca.count).not.toHaveBeenCalled();
    expect(prisma.listaPrecio.count).not.toHaveBeenCalled();
  });
});

/**
 * SPEC-COR-001 (A9, R1, R2): las tarjetas y los cheques de las formas de pago
 * tienen que ser del comercio de la sesión.
 */
describe("assertReferenciasFinancieras", () => {
  beforeEach(() => vi.clearAllMocks());

  /** Cliente de transacción de prueba, distinto del prisma global. */
  function crearTx(tarjetas = 0, cheques = 0) {
    return {
      tarjeta: { count: vi.fn().mockResolvedValue(tarjetas) },
      cheque: { count: vi.fn().mockResolvedValue(cheques) },
    };
  }

  it("acepta tarjetas y cheques del comercio, filtrando por Id y TenantId", async () => {
    vi.mocked(prisma.tarjeta.count).mockResolvedValue(1);
    vi.mocked(prisma.cheque.count).mockResolvedValue(1);
    await expect(
      assertReferenciasFinancieras(3, { tarjetaIds: [10], chequeIds: [20] }),
    ).resolves.toBeUndefined();
    expect(prisma.tarjeta.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: 3n } });
    expect(prisma.cheque.count).toHaveBeenCalledWith({ where: { Id: { in: [20n] }, TenantId: 3n } });
  });

  it("rechaza una tarjeta de otro comercio con 400 y el mensaje de la spec", async () => {
    vi.mocked(prisma.tarjeta.count).mockResolvedValue(0);
    const error = await assertReferenciasFinancieras(3, { tarjetaIds: [99] }).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Tarjeta no válida para este comercio");
  });

  it("rechaza un cheque de otro comercio con 400 y el mensaje de la spec", async () => {
    vi.mocked(prisma.cheque.count).mockResolvedValue(0);
    const error = await assertReferenciasFinancieras(3, { chequeIds: [88] }).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Cheque no válido para este comercio");
  });

  it("rechaza si una sola de varias tarjetas no es del comercio", async () => {
    vi.mocked(prisma.tarjeta.count).mockResolvedValue(1);
    await expect(assertReferenciasFinancieras(3, { tarjetaIds: [1, 50] })).rejects.toThrow(
      "Tarjeta no válida para este comercio",
    );
  });

  it("rechaza si una sola de varios cheques no es del comercio", async () => {
    vi.mocked(prisma.cheque.count).mockResolvedValue(2);
    await expect(assertReferenciasFinancieras(3, { chequeIds: [1, 2, 3] })).rejects.toThrow(
      "Cheque no válido para este comercio",
    );
  });

  it("ignora ids null o undefined y no consulta nada si no queda ninguno", async () => {
    await expect(
      assertReferenciasFinancieras(3, { tarjetaIds: [null, undefined], chequeIds: [undefined] }),
    ).resolves.toBeUndefined();
    expect(prisma.tarjeta.count).not.toHaveBeenCalled();
    expect(prisma.cheque.count).not.toHaveBeenCalled();
  });

  it("sin ids (objeto vacío o listas vacías) no consulta nada", async () => {
    await assertReferenciasFinancieras(3, {});
    await assertReferenciasFinancieras(3, { tarjetaIds: [], chequeIds: [] });
    expect(prisma.tarjeta.count).not.toHaveBeenCalled();
    expect(prisma.cheque.count).not.toHaveBeenCalled();
  });

  it("solo consulta lo que viene: con solo tarjetas no toca cheque", async () => {
    vi.mocked(prisma.tarjeta.count).mockResolvedValue(1);
    await assertReferenciasFinancieras(3, { tarjetaIds: [5] });
    expect(prisma.tarjeta.count).toHaveBeenCalledTimes(1);
    expect(prisma.cheque.count).not.toHaveBeenCalled();
  });

  it("los ids repetidos cuentan una sola vez (misma tarjeta en dos cuotas o formas de pago)", async () => {
    vi.mocked(prisma.tarjeta.count).mockResolvedValue(2);
    await expect(
      assertReferenciasFinancieras(3, { tarjetaIds: [1, 2, 2, 1, null] }),
    ).resolves.toBeUndefined();
    expect(prisma.tarjeta.count).toHaveBeenCalledWith({
      where: { Id: { in: [1n, 2n] }, TenantId: 3n },
    });
  });

  it("acepta ids como string o bigint", async () => {
    vi.mocked(prisma.tarjeta.count).mockResolvedValue(2);
    await assertReferenciasFinancieras("3", { tarjetaIds: ["7", 8n] });
    expect(prisma.tarjeta.count).toHaveBeenCalledWith({
      where: { Id: { in: [7n, 8n] }, TenantId: 3n },
    });
  });

  it("con un cliente de transacción consulta por el tx y no por el prisma global", async () => {
    const tx = crearTx(1, 1);
    await assertReferenciasFinancieras(4, { tarjetaIds: [10], chequeIds: [20] }, tx as never);
    expect(tx.tarjeta.count).toHaveBeenCalledWith({ where: { Id: { in: [10n] }, TenantId: 4n } });
    expect(tx.cheque.count).toHaveBeenCalledWith({ where: { Id: { in: [20n] }, TenantId: 4n } });
    expect(prisma.tarjeta.count).not.toHaveBeenCalled();
    expect(prisma.cheque.count).not.toHaveBeenCalled();
  });

  it("con un cliente de transacción también rechaza lo ajeno", async () => {
    const tx = crearTx(0, 0);
    await expect(
      assertReferenciasFinancieras(4, { chequeIds: [20] }, tx as never),
    ).rejects.toThrow("Cheque no válido para este comercio");
  });
});

/**
 * SPEC-PROV-002 (R6): el depósito de pedidos tiene que ser una sucursal activa
 * del comercio.
 */
describe("assertSucursalActivaDelTenant", () => {
  beforeEach(() => vi.clearAllMocks());

  it("acepta una sucursal activa del comercio, filtrando por Id, TenantId y estado", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
    await expect(assertSucursalActivaDelTenant(3, 10)).resolves.toBeUndefined();
    expect(prisma.sucursal.count).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 3n, EstaEliminado: false, EstaActiva: true },
    });
  });

  it("rechaza con 400 una sucursal inexistente, ajena, desactivada o eliminada (no coincide ninguna)", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(0);
    const error = await assertSucursalActivaDelTenant(3, 99).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("La sucursal elegida no existe o no está activa en este comercio");
  });

  it("acepta ids como string o bigint", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
    await assertSucursalActivaDelTenant("3", 7n);
    expect(prisma.sucursal.count).toHaveBeenCalledWith({
      where: { Id: 7n, TenantId: 3n, EstaEliminado: false, EstaActiva: true },
    });
  });

  it("con un cliente de transacción consulta por el tx y no por el prisma global", async () => {
    const tx = { sucursal: { count: vi.fn().mockResolvedValue(1) } };
    await assertSucursalActivaDelTenant(4, 20, tx as never);
    expect(tx.sucursal.count).toHaveBeenCalledTimes(1);
    expect(prisma.sucursal.count).not.toHaveBeenCalled();
  });
});
