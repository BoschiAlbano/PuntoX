/**
 * Proveedor local de la tienda (SPEC-PROV-003, D7, D13, PD5, R2).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import { resolverProveedorLocal, sugerirProveedoresLocales } from "./proveedorLocal";

type Tx = Parameters<typeof resolverProveedorLocal>[0];

const TIENDA = 3n;
const PROVEEDOR = 7n;
const CUIT = "30-71234567-1";

const configProveedor = (extra: object = {}) => ({
  RazonSocial: " Distribuidora Norte SRL ",
  Cuit: CUIT,
  Direccion: " Av. Siempre Viva 1 ",
  Telefono: "341555",
  Celular: null,
  Email: "Ventas@Norte.com",
  LocalidadId: 11n,
  CondicionIvaId: 2n,
  ...extra,
});

function crearTx(config: object | null = configProveedor()) {
  return {
    proveedor: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({ Id: 99n }),
    },
    configuracion: { findFirst: vi.fn().mockResolvedValue(config) },
    localidad: { findFirst: vi.fn().mockResolvedValue({ Id: 11n }) },
    condicionIva: { findFirst: vi.fn().mockResolvedValue({ Id: 2n }) },
  };
}

const resolver = (tx: ReturnType<typeof crearTx>, eleccion: Parameters<typeof resolverProveedorLocal>[1]["eleccion"]) =>
  resolverProveedorLocal(tx as unknown as Tx, {
    tiendaTenantId: TIENDA,
    proveedorTenantId: PROVEEDOR,
    eleccion,
  });

describe("resolverProveedorLocal: ya asociado", () => {
  it("reutiliza el proveedor ya asociado sin importar la elección y no escribe", async () => {
    const tx = crearTx();
    tx.proveedor.findFirst.mockResolvedValue({ Id: 40n, EstaEliminado: false });
    for (const eleccion of [{ proveedorId: 5 }, { crear: {} }] as const) {
      expect(await resolver(tx, eleccion)).toEqual({ proveedorId: 40, origen: "EXISTENTE" });
    }
    expect(tx.proveedor.findFirst).toHaveBeenCalledWith({
      where: { TenantId: TIENDA, ProveedorTenantId: PROVEEDOR },
      select: { Id: true, EstaEliminado: true },
    });
    expect(tx.proveedor.create).not.toHaveBeenCalled();
    expect(tx.proveedor.updateMany).not.toHaveBeenCalled();
  });

  it("si estaba dado de baja lo reactiva, en el tenant de la tienda", async () => {
    const tx = crearTx();
    tx.proveedor.findFirst.mockResolvedValue({ Id: 40n, EstaEliminado: true });
    await resolver(tx, { crear: {} });
    expect(tx.proveedor.updateMany).toHaveBeenCalledWith({
      where: { Id: 40n, TenantId: TIENDA },
      data: { EstaEliminado: false },
    });
  });
});

describe("resolverProveedorLocal: { proveedorId }", () => {
  let tx: ReturnType<typeof crearTx>;
  beforeEach(() => {
    tx = crearTx();
  });
  /** Primera consulta: no hay asociado; segunda: el proveedor elegido. */
  const elegido = (valor: object | null) =>
    tx.proveedor.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(valor);

  it("asocia un proveedor propio sin asociar", async () => {
    elegido({ Id: 5n, ProveedorTenantId: null });
    expect(await resolver(tx, { proveedorId: "5" })).toEqual({ proveedorId: 5, origen: "ASOCIADO" });
    expect(tx.proveedor.findFirst.mock.calls[1][0].where).toEqual({
      Id: 5n,
      TenantId: TIENDA,
      EstaEliminado: false,
    });
    expect(tx.proveedor.updateMany).toHaveBeenCalledWith({
      where: { Id: 5n, TenantId: TIENDA, ProveedorTenantId: null },
      data: { ProveedorTenantId: PROVEEDOR },
    });
  });

  it("400 si el proveedor no es de la tienda, no existe o está eliminado", async () => {
    elegido(null);
    const error = await resolver(tx, { proveedorId: 5 }).catch((e) => e);
    expect(error).toBeInstanceOf(AppErrorClass);
    expect(error.statusCode).toBe(400);
    expect(tx.proveedor.updateMany).not.toHaveBeenCalled();
  });

  it("409 si ya está asociado a otro comercio", async () => {
    elegido({ Id: 5n, ProveedorTenantId: 8n });
    const error = await resolver(tx, { proveedorId: 5 }).catch((e) => e);
    expect(error.statusCode).toBe(409);
    expect(error.message).toMatch(/otro comercio/);
    expect(tx.proveedor.updateMany).not.toHaveBeenCalled();
  });

  it("409 si otra acción lo asoció en el medio (actualización condicional)", async () => {
    elegido({ Id: 5n, ProveedorTenantId: null });
    tx.proveedor.updateMany.mockResolvedValue({ count: 0 });
    const error = await resolver(tx, { proveedorId: 5 }).catch((e) => e);
    expect(error.statusCode).toBe(409);
  });
});

describe("resolverProveedorLocal: { crear }", () => {
  let tx: ReturnType<typeof crearTx>;
  beforeEach(() => {
    tx = crearTx();
  });

  it("crea el Proveedor en la tienda con los datos de la Configuracion del proveedor", async () => {
    expect(await resolver(tx, { crear: {} })).toEqual({ proveedorId: 99, origen: "CREADO" });
    expect(tx.proveedor.create).toHaveBeenCalledWith({
      data: {
        TenantId: TIENDA,
        ProveedorTenantId: PROVEEDOR,
        RazonSocial: "Distribuidora Norte SRL",
        CUIT: "30712345671",
        Direccion: "Av. Siempre Viva 1",
        Telefono: "341555",
        Mail: "ventas@norte.com",
        LocalidadId: 11n,
        CondicionIvaId: 2n,
        EstaEliminado: false,
      },
      select: { Id: true },
    });
  });

  it("lee la última Configuracion de un proveedor activo (no escribe en su tenant)", async () => {
    await resolver(tx, { crear: {} });
    const args = tx.configuracion.findFirst.mock.calls[0][0];
    expect(args.where).toEqual({
      TenantId: PROVEEDOR,
      EstaEliminado: false,
      Tenant: { Tipo: "PROVEEDOR", EstaActivo: true, EstaEliminado: false },
    });
    expect(args.orderBy).toEqual({ Id: "desc" });
    // Toda escritura es en la tienda
    for (const llamada of [...tx.proveedor.create.mock.calls, ...tx.proveedor.updateMany.mock.calls]) {
      const arg = llamada[0];
      expect(arg.data?.TenantId ?? arg.where?.TenantId).toBe(TIENDA);
    }
  });

  it("lo que completa la tienda pisa lo que falta del proveedor (D13)", async () => {
    tx = crearTx(configProveedor({ Email: null, LocalidadId: null, CondicionIvaId: null }));
    await resolver(tx, {
      crear: { mail: " Compras@Tienda.com ", localidadId: "21", condicionIvaId: 3 },
    });
    const data = tx.proveedor.create.mock.calls[0][0].data;
    expect(data.Mail).toBe("compras@tienda.com");
    expect(data.LocalidadId).toBe(21n);
    expect(data.CondicionIvaId).toBe(3n);
    expect(tx.localidad.findFirst).toHaveBeenCalledWith({
      where: { Id: 21n, EstaEliminado: false },
      select: { Id: true },
    });
  });

  it("400 con el detalle de qué falta si el proveedor no tiene mail, localidad ni condición IVA", async () => {
    tx = crearTx(configProveedor({ Email: null, LocalidadId: null, CondicionIvaId: null }));
    const error = await resolver(tx, { crear: {} }).catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(error.details).toEqual({ faltan: ["mail", "localidadId", "condicionIvaId"] });
    expect(tx.proveedor.create).not.toHaveBeenCalled();
  });

  it("400 si el mail no es un mail", async () => {
    const error = await resolver(tx, { crear: { mail: "no-es-mail" } }).catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Email inválido");
  });

  it("400 si el proveedor no tiene un CUIT válido (placeholder)", async () => {
    tx = crearTx(configProveedor({ Cuit: "00000000000" }));
    const error = await resolver(tx, { crear: {} }).catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(error.message).toMatch(/CUIT válido/);
  });

  it("400 si la localidad o la condición IVA no existen", async () => {
    tx.localidad.findFirst.mockResolvedValue(null);
    expect((await resolver(tx, { crear: {} }).catch((e) => e)).message).toBe("Localidad no válida");
    tx = crearTx();
    tx.condicionIva.findFirst.mockResolvedValue(null);
    expect((await resolver(tx, { crear: {} }).catch((e) => e)).message).toBe("Condición IVA no válida");
  });

  it("400 si el id de la localidad no es un entero", async () => {
    const error = await resolver(tx, { crear: { localidadId: "abc" } }).catch((e) => e);
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Localidad inválida");
  });

  it("409 si el mail ya lo usa otro proveedor de la tienda", async () => {
    // 1ª: no hay asociado; 2ª: mail repetido
    tx.proveedor.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ Id: 3n });
    const error = await resolver(tx, { crear: {} }).catch((e) => e);
    expect(error.statusCode).toBe(409);
    expect(error.message).toMatch(/proveedor con ese mail/);
    expect(tx.proveedor.findFirst.mock.calls[1][0].where).toEqual({
      Mail: "ventas@norte.com",
      TenantId: TIENDA,
      EstaEliminado: false,
    });
    expect(tx.proveedor.create).not.toHaveBeenCalled();
  });

  it("404 si el comercio proveedor no existe o no es un proveedor activo", async () => {
    tx = crearTx(null);
    const error = await resolver(tx, { crear: {} }).catch((e) => e);
    expect(error.statusCode).toBe(404);
  });
});

describe("sugerirProveedoresLocales", () => {
  type Db = Parameters<typeof sugerirProveedoresLocales>[0];
  const fila = (extra: object) => ({
    Id: 1n,
    RazonSocial: "Norte",
    CUIT: "30712345671",
    Mail: "a@b.com",
    ProveedorTenantId: null,
    ...extra,
  });

  it("sugiere los proveedores de la tienda con el mismo CUIT normalizado", async () => {
    const db = {
      proveedor: {
        findMany: vi.fn().mockResolvedValue([
          fila({ Id: 1n, CUIT: "30-71234567-1" }),
          fila({ Id: 2n, RazonSocial: "Otro", CUIT: "20-11111111-2" }),
        ]),
      },
    };
    const r = await sugerirProveedoresLocales(db as unknown as Db, 3, "30712345671");
    expect(r).toEqual([
      { id: 1, razonSocial: "Norte", cuit: "30712345671", mail: "a@b.com", proveedorTenantId: null },
    ]);
  });

  it("busca solo en la tienda, sin eliminados, y sin asociar a otro comercio", async () => {
    const db = { proveedor: { findMany: vi.fn().mockResolvedValue([]) } };
    await sugerirProveedoresLocales(db as unknown as Db, 3n, CUIT);
    expect(db.proveedor.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 3n,
      EstaEliminado: false,
      CUIT: { contains: "71234567" },
      OR: [{ ProveedorTenantId: null }],
    });
  });

  it("con proveedorTenantId también incluye el ya asociado a ese comercio", async () => {
    const db = { proveedor: { findMany: vi.fn().mockResolvedValue([fila({ ProveedorTenantId: 7n })]) } };
    const r = await sugerirProveedoresLocales(db as unknown as Db, 3, CUIT, 7);
    expect(db.proveedor.findMany.mock.calls[0][0].where.OR).toEqual([
      { ProveedorTenantId: null },
      { ProveedorTenantId: 7n },
    ]);
    expect(r[0].proveedorTenantId).toBe(7);
  });

  it("un CUIT inválido o el placeholder no sugiere nada ni consulta", async () => {
    const db = { proveedor: { findMany: vi.fn() } };
    expect(await sugerirProveedoresLocales(db as unknown as Db, 3, "00000000000")).toEqual([]);
    expect(await sugerirProveedoresLocales(db as unknown as Db, 3, "123")).toEqual([]);
    expect(db.proveedor.findMany).not.toHaveBeenCalled();
  });
});
