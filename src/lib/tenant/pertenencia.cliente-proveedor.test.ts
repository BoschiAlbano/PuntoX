/**
 * SPEC-PROV-003 (R8): el cliente y el proveedor que llegan en el body tienen
 * que ser del comercio de la sesión.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import {
  assertClienteDelTenant,
  assertProveedorDelTenant,
  assertReferenciasDelTenant,
} from "./pertenencia";

vi.mock("@/DB/prisma", () => ({ default: {} }));

describe("assertClienteDelTenant", () => {
  beforeEach(() => vi.clearAllMocks());

  it("acepta un cliente activo del comercio, filtrando por Id, TenantId y Persona_Cliente", async () => {
    const db = { persona: { count: vi.fn().mockResolvedValue(1) } };
    await expect(assertClienteDelTenant(3, 10, db as never)).resolves.toBeUndefined();
    expect(db.persona.count).toHaveBeenCalledWith({
      where: {
        Id: 10n,
        TenantId: 3n,
        EstaEliminado: false,
        Persona_Cliente: { isNot: null },
      },
    });
  });

  it("rechaza con 400 un cliente de otro comercio, inexistente o inactivo", async () => {
    const db = { persona: { count: vi.fn().mockResolvedValue(0) } };
    const error = await assertClienteDelTenant(3, 99, db as never).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(/cliente elegido/);
  });
});

describe("assertProveedorDelTenant", () => {
  beforeEach(() => vi.clearAllMocks());

  it("acepta un proveedor activo del comercio, filtrando por Id y TenantId", async () => {
    const db = { proveedor: { count: vi.fn().mockResolvedValue(1) } };
    await expect(assertProveedorDelTenant("3", "7", db as never)).resolves.toBeUndefined();
    expect(db.proveedor.count).toHaveBeenCalledWith({
      where: { Id: 7n, TenantId: 3n, EstaEliminado: false },
    });
  });

  it("rechaza con 400 un proveedor de otro comercio, inexistente o inactivo", async () => {
    const db = { proveedor: { count: vi.fn().mockResolvedValue(0) } };
    const error = await assertProveedorDelTenant(3, 99, db as never).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(/proveedor elegido/);
  });
});

describe("assertReferenciasDelTenant con un cliente de transacción", () => {
  it("consulta con el db recibido y no con el global", async () => {
    const db = { listaPrecio: { count: vi.fn().mockResolvedValue(1) } };
    await assertReferenciasDelTenant(3, { listaPrecioIds: [5] }, db as never);
    expect(db.listaPrecio.count).toHaveBeenCalledWith({
      where: { Id: { in: [5n] }, TenantId: 3n },
    });
  });
});
