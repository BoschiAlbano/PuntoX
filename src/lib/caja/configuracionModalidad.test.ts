/**
 * Tests de la modalidad de caja por comercio (SPEC-CAJA-001 T05):
 * resolución efectiva, lectura de la fila canónica y cambio serializado por locks.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import {
  cambiarModalidadPredeterminada,
  modalidadCajaSchema,
  obtenerConfiguracionCanonica,
  obtenerModalidadPredeterminada,
  resolverModalidadEfectiva,
  resolverModalidadSucursal,
} from "./configuracionModalidad";

const orden: string[] = [];

vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(async (_tx: unknown, clave: string) => {
    orden.push(`lock:${clave}`);
  }),
}));

type Sucursal = { Id: bigint; Nombre: string };

/** tx falso: registra en `orden` cada consulta para verificar la secuencia. */
function crearTx(opts: {
  config?: { Id: bigint; ModalidadCajaPredeterminada: string } | null;
  herederas?: Sucursal[];
  abiertas?: bigint[];
  sucursal?: { ModalidadCaja: string | null } | null;
}) {
  const config =
    opts.config === undefined
      ? { Id: 10n, ModalidadCajaPredeterminada: "TURNO_UNICO" }
      : opts.config;
  return {
    configuracion: {
      findFirst: vi.fn(async () => {
        orden.push("leer-config");
        return config;
      }),
      update: vi.fn(async () => {
        orden.push("update-config");
        return { Id: config?.Id };
      }),
    },
    sucursal: {
      findMany: vi.fn(async () => {
        orden.push("leer-sucursales");
        return [...(opts.herederas ?? [])];
      }),
      findFirst: vi.fn(async () => opts.sucursal ?? null),
    },
    caja: {
      findMany: vi.fn(async () => {
        orden.push("leer-cajas");
        return (opts.abiertas ?? []).map((SucursalId) => ({ SucursalId }));
      }),
    },
  };
}

const suc = (id: number, nombre = `Suc ${id}`): Sucursal => ({
  Id: BigInt(id),
  Nombre: nombre,
});

async function fallo(p: Promise<unknown>): Promise<AppErrorClass> {
  try {
    await p;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("Se esperaba un error y no hubo");
}

beforeEach(() => {
  orden.length = 0;
  vi.clearAllMocks();
});

describe("resolverModalidadEfectiva", () => {
  it("sin override hereda la del comercio", () => {
    expect(resolverModalidadEfectiva(null, "COMPARTIDA")).toEqual({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
  });

  it("con override propio gana sobre el del comercio", () => {
    expect(resolverModalidadEfectiva("TURNO_UNICO", "COMPARTIDA")).toEqual({
      modalidadCajaPropia: "TURNO_UNICO",
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: false,
    });
  });

  it("sin override ni configuración rige TURNO_UNICO", () => {
    const r = resolverModalidadEfectiva(undefined, undefined);
    expect(r.modalidadCajaEfectiva).toBe("TURNO_UNICO");
    expect(r.modalidadHeredada).toBe(true);
  });

  it("POR_USUARIO almacenado se informa como la efectiva", () => {
    const r = resolverModalidadEfectiva(null, "POR_USUARIO");
    expect(r.modalidadCajaEfectiva).toBe("POR_USUARIO");
  });
});

describe("modalidadCajaSchema", () => {
  it("acepta los tres valores del enum y rechaza cualquier otro", () => {
    expect(modalidadCajaSchema.safeParse("TURNO_UNICO").success).toBe(true);
    expect(modalidadCajaSchema.safeParse("COMPARTIDA").success).toBe(true);
    expect(modalidadCajaSchema.safeParse("POR_USUARIO").success).toBe(true);
    expect(modalidadCajaSchema.safeParse("OTRA").success).toBe(false);
    expect(modalidadCajaSchema.safeParse(null).success).toBe(false);
  });
});

describe("lectura de la configuración canónica", () => {
  it("usa TenantId, no eliminada y la última Id (como /api/configuracion)", async () => {
    const tx = crearTx({});
    await obtenerConfiguracionCanonica(tx as any, 7);
    expect(tx.configuracion.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 7n, EstaEliminado: false },
      select: { Id: true, ModalidadCajaPredeterminada: true },
      orderBy: { Id: "desc" },
    });
  });

  it("sin fila de configuración la predeterminada es TURNO_UNICO", async () => {
    const tx = crearTx({ config: null });
    expect(await obtenerModalidadPredeterminada(tx as any, 1)).toBe("TURNO_UNICO");
  });

  it("resolverModalidadSucursal combina sucursal del tenant y predeterminada", async () => {
    const tx = crearTx({
      config: { Id: 1n, ModalidadCajaPredeterminada: "COMPARTIDA" },
      sucursal: { ModalidadCaja: null },
    });
    const r = await resolverModalidadSucursal(tx as any, 1, 5);
    expect(r).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
    expect(tx.sucursal.findFirst).toHaveBeenCalledWith({
      where: { Id: 5n, TenantId: 1n },
      select: { ModalidadCaja: true },
    });
  });

  it("resolverModalidadSucursal devuelve null si la sucursal no es del tenant", async () => {
    const tx = crearTx({ sucursal: null });
    expect(await resolverModalidadSucursal(tx as any, 1, 99)).toBeNull();
  });
});

describe("cambiarModalidadPredeterminada", () => {
  it("acepta POR_USUARIO: toma los locks en orden y guarda", async () => {
    const tx = crearTx({ herederas: [suc(4), suc(1)] });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "POR_USUARIO",
    });
    expect(r).toMatchObject({
      cambio: true,
      modalidadAnterior: "TURNO_UNICO",
      modalidadNueva: "POR_USUARIO",
    });
    expect(orden).toEqual([
      "lock:caja-config:1",
      "leer-config",
      "leer-sucursales",
      "lock:caja:1:1",
      "lock:caja:1:4",
      "leer-cajas",
      "update-config",
    ]);
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 1n },
      data: { ModalidadCajaPredeterminada: "POR_USUARIO" },
      select: { Id: true },
    });
  });

  it("rechaza un valor fuera del enum con 400", async () => {
    const tx = crearTx({});
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "XX" as any }),
    );
    expect(err.statusCode).toBe(400);
    expect(orden).toEqual([]);
  });

  it("sin cambio de valor: toma solo caja-config, no bloquea sucursales ni escribe", async () => {
    const tx = crearTx({
      config: { Id: 10n, ModalidadCajaPredeterminada: "COMPARTIDA" },
      herederas: [suc(1), suc(2)],
    });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "COMPARTIDA",
    });
    expect(r.cambio).toBe(false);
    expect(orden).toEqual(["lock:caja-config:1", "leer-config"]);
    expect(tx.sucursal.findMany).not.toHaveBeenCalled();
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("orden de locks: caja-config antes que las cajas, sucursales en Id ascendente, y recién después escribe", async () => {
    // Las devuelve desordenadas a propósito: el servicio garantiza el orden.
    const tx = crearTx({ herederas: [suc(9), suc(2), suc(5)] });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "COMPARTIDA",
    });
    expect(r).toMatchObject({
      cambio: true,
      modalidadAnterior: "TURNO_UNICO",
      modalidadNueva: "COMPARTIDA",
      configuracionId: 10n,
    });
    expect(orden).toEqual([
      "lock:caja-config:1",
      "leer-config",
      "leer-sucursales",
      "lock:caja:1:2",
      "lock:caja:1:5",
      "lock:caja:1:9",
      "leer-cajas",
      "update-config",
    ]);
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: 10n, TenantId: 1n },
      data: { ModalidadCajaPredeterminada: "COMPARTIDA" },
      select: { Id: true },
    });
  });

  it("solo bloquea las sucursales que heredan (consulta ModalidadCaja null del tenant)", async () => {
    const tx = crearTx({ herederas: [suc(3)] });
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 4, modalidad: "COMPARTIDA" });
    expect(tx.sucursal.findMany).toHaveBeenCalledWith({
      where: { TenantId: 4n, ModalidadCaja: null },
      select: { Id: true, Nombre: true },
      orderBy: { Id: "asc" },
    });
    // La sucursal con override propio no aparece en la lista: no hay lock para ella.
    expect(orden.filter((o) => o.startsWith("lock:caja:"))).toEqual(["lock:caja:4:3"]);
  });

  it("caja abierta en sucursal heredera: 409 con la lista de sucursales y sin escribir", async () => {
    const tx = crearTx({
      herederas: [suc(1, "Centro"), suc(2, "Norte"), suc(3, "Sur")],
      abiertas: [3n, 1n],
    });
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" }),
    );
    expect(err.statusCode).toBe(409);
    expect(err.message).toContain("Centro, Sur");
    expect(err.message).not.toContain("Norte");
    expect(err.details).toEqual({
      sucursales: [
        { id: 1, nombre: "Centro" },
        { id: 3, nombre: "Sur" },
      ],
    });
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("filtra cajas abiertas por tenant, sucursales herederas y sin cierre ni baja", async () => {
    const tx = crearTx({ herederas: [suc(1), suc(2)] });
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 8, modalidad: "COMPARTIDA" });
    expect(tx.caja.findMany).toHaveBeenCalledWith({
      where: {
        TenantId: 8n,
        SucursalId: { in: [1n, 2n] },
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
      },
      select: { SucursalId: true },
    });
  });

  it("sin sucursales herederas no consulta cajas y cambia el valor", async () => {
    const tx = crearTx({ herederas: [] });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "COMPARTIDA",
    });
    expect(r.cambio).toBe(true);
    expect(tx.caja.findMany).not.toHaveBeenCalled();
  });

  it("sin fila de Configuracion no escribe: la ruta la crea con el valor", async () => {
    const tx = crearTx({ config: null, herederas: [] });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "COMPARTIDA",
    });
    expect(r).toMatchObject({ configuracionId: null, cambio: true });
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("el tenant del lock y de las consultas es el recibido (aislamiento entre comercios)", async () => {
    const tx = crearTx({ herederas: [suc(1)] });
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 42, modalidad: "COMPARTIDA" });
    expect(orden.filter((o) => o.startsWith("lock:"))).toEqual([
      "lock:caja-config:42",
      "lock:caja:42:1",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Revisión desde la aceptación de T05 (spec §13.3 "Configurar modalidad
// predeterminada", "Sobrescribir y volver a heredar", "Cambio bloqueado por cajas
// abiertas"; plan "Locks, transacciones y conflictos").
// ---------------------------------------------------------------------------

describe("resolverModalidadSucursal — herencia y override", () => {
  it("sin override y sin fila de Configuracion hereda el valor de fábrica (TURNO_UNICO)", async () => {
    const tx = crearTx({ config: null, sucursal: { ModalidadCaja: null } });
    expect(await resolverModalidadSucursal(tx as any, 1, 5)).toEqual({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: true,
    });
  });

  it("con override propio la sucursal ignora lo que cambie en el comercio", async () => {
    const tx = crearTx({
      config: { Id: 1n, ModalidadCajaPredeterminada: "COMPARTIDA" },
      sucursal: { ModalidadCaja: "TURNO_UNICO" },
    });
    expect(await resolverModalidadSucursal(tx as any, 1, 5)).toEqual({
      modalidadCajaPropia: "TURNO_UNICO",
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: false,
    });
  });

  it("volver a heredar (override null) refleja el valor vigente del comercio", async () => {
    const config = { Id: 1n, ModalidadCajaPredeterminada: "COMPARTIDA" };
    const conOverride = await resolverModalidadSucursal(
      crearTx({ config, sucursal: { ModalidadCaja: "TURNO_UNICO" } }) as any,
      1,
      5,
    );
    const heredando = await resolverModalidadSucursal(
      crearTx({ config, sucursal: { ModalidadCaja: null } }) as any,
      1,
      5,
    );
    expect(conOverride?.modalidadCajaEfectiva).toBe("TURNO_UNICO");
    expect(heredando).toMatchObject({
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
  });

  it("un override POR_USUARIO ya guardado se respeta y no cae a otra modalidad", async () => {
    const tx = crearTx({
      config: { Id: 1n, ModalidadCajaPredeterminada: "TURNO_UNICO" },
      sucursal: { ModalidadCaja: "POR_USUARIO" },
    });
    const r = await resolverModalidadSucursal(tx as any, 1, 5);
    expect(r).toMatchObject({
      modalidadCajaEfectiva: "POR_USUARIO",
      modalidadHeredada: false,
    });
  });

  it("busca la sucursal por Id y tenant (una sucursal de otro comercio no se resuelve)", async () => {
    const tx = crearTx({ sucursal: null });
    await resolverModalidadSucursal(tx as any, 7, 5);
    expect(tx.sucursal.findFirst).toHaveBeenCalledWith({
      where: { Id: 5n, TenantId: 7n },
      select: { ModalidadCaja: true },
    });
    // Sin sucursal no hace falta leer la configuración.
    expect(tx.configuracion.findFirst).not.toHaveBeenCalled();
  });

  it("la configuración canónica se lee con el mismo tenant que la sucursal", async () => {
    const tx = crearTx({ sucursal: { ModalidadCaja: null } });
    await resolverModalidadSucursal(tx as any, 7, 5);
    expect(tx.configuracion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 7n, EstaEliminado: false } }),
    );
  });
});

describe("resolverModalidadEfectiva — casos borde", () => {
  it("POR_USUARIO como override de la sucursal gana sobre un comercio en COMPARTIDA", () => {
    const r = resolverModalidadEfectiva("POR_USUARIO", "COMPARTIDA");
    expect(r.modalidadCajaEfectiva).toBe("POR_USUARIO");
  });

  it("el comercio con null en la predeterminada cae a TURNO_UNICO", () => {
    expect(resolverModalidadEfectiva(null, null).modalidadCajaEfectiva).toBe("TURNO_UNICO");
  });

  it("las tres modalidades están disponibles", () => {
    for (const m of ["TURNO_UNICO", "COMPARTIDA", "POR_USUARIO"] as const) {
      expect(modalidadCajaSchema.safeParse(m).success).toBe(true);
      expect(resolverModalidadEfectiva(m, null).modalidadCajaEfectiva).toBe(m);
    }
  });
});

describe("cambiarModalidadPredeterminada — conflictos y serialización", () => {
  it("el 409 identifica el código y no escribe, pero antes tomó los locks de TODAS las herederas en orden", async () => {
    const tx = crearTx({
      herederas: [suc(8, "Sur"), suc(2, "Centro"), suc(5, "Norte")],
      abiertas: [5n],
    });
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" }),
    );
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe("CONFLICT");
    expect(orden).toEqual([
      "lock:caja-config:1",
      "leer-config",
      "leer-sucursales",
      "lock:caja:1:2",
      "lock:caja:1:5",
      "lock:caja:1:8",
      "leer-cajas",
    ]);
    expect(orden).not.toContain("update-config");
  });

  it("la lista del 409 sale en orden de Id aunque la base devuelva las cajas en otro", async () => {
    const tx = crearTx({
      herederas: [suc(9, "I"), suc(1, "A"), suc(4, "D")],
      abiertas: [9n, 4n, 1n],
    });
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" }),
    );
    expect((err.details as any).sucursales.map((s: any) => s.id)).toEqual([1, 4, 9]);
  });

  it("la consulta de herederas no filtra por activa ni por baja: una sucursal inactiva con caja abierta también frena", async () => {
    const tx = crearTx({ herederas: [suc(3, "Cerrada pero con caja")], abiertas: [3n] });
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" }),
    );
    expect(err.statusCode).toBe(409);
    const where = (tx.sucursal.findMany.mock.calls[0] as any[])[0].where;
    expect(where).not.toHaveProperty("EstaActiva");
    expect(where).not.toHaveProperty("EstaEliminado");
  });

  it("una caja abierta en una sucursal con override propio no frena el cambio (no hereda)", async () => {
    // La base devuelve una caja abierta de la sucursal 99 (con override): no está entre las herederas.
    const tx = crearTx({ herederas: [suc(1)], abiertas: [99n] });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "COMPARTIDA",
    });
    expect(r.cambio).toBe(true);
    expect(tx.configuracion.update).toHaveBeenCalledTimes(1);
  });

  it("solo hay overrides (ninguna hereda): cambia sin consultar cajas ni tomar locks de sucursal", async () => {
    const tx = crearTx({ herederas: [] });
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" });
    expect(orden).toEqual(["lock:caja-config:1", "leer-config", "leer-sucursales", "update-config"]);
  });

  it("la caja que cuenta como abierta no tiene fecha ni usuario de cierre ni baja lógica", async () => {
    const tx = crearTx({ herederas: [suc(1)] });
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" });
    const where = (tx.caja.findMany.mock.calls[0] as any[])[0].where;
    expect(where).toMatchObject({ FechaCierre: null, UsuarioCierreId: null, EstaEliminado: false });
  });

  it("volver de COMPARTIDA a TURNO_UNICO también exige que no haya cajas abiertas", async () => {
    const tx = crearTx({
      config: { Id: 10n, ModalidadCajaPredeterminada: "COMPARTIDA" },
      herederas: [suc(1, "Centro")],
      abiertas: [1n],
    });
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "TURNO_UNICO" }),
    );
    expect(err.statusCode).toBe(409);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("de COMPARTIDA a TURNO_UNICO sin cajas abiertas guarda y informa anterior y nueva", async () => {
    const tx = crearTx({
      config: { Id: 10n, ModalidadCajaPredeterminada: "COMPARTIDA" },
      herederas: [suc(1)],
    });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "TURNO_UNICO",
    });
    expect(r).toEqual({
      configuracionId: 10n,
      modalidadAnterior: "COMPARTIDA",
      modalidadNueva: "TURNO_UNICO",
      cambio: true,
    });
  });

  it("sin fila de Configuracion y pidiendo el valor de fábrica: no hay cambio ni locks de sucursal", async () => {
    const tx = crearTx({ config: null, herederas: [suc(1)] });
    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "TURNO_UNICO",
    });
    expect(r).toEqual({
      configuracionId: null,
      modalidadAnterior: "TURNO_UNICO",
      modalidadNueva: "TURNO_UNICO",
      cambio: false,
    });
    expect(orden).toEqual(["lock:caja-config:1", "leer-config"]);
  });

  it("lee la configuración DESPUÉS del lock caja-config (nunca antes)", async () => {
    const tx = crearTx({});
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" });
    expect(orden.indexOf("lock:caja-config:1")).toBeLessThan(orden.indexOf("leer-config"));
  });

  it("si un lock falla (timeout/deadlock) el error sube y no se escribe nada", async () => {
    const { bloquearClave } = await import("@/lib/db/lock");
    const falla = Object.assign(new Error("lock timeout"), { code: "55P03" });
    vi.mocked(bloquearClave).mockImplementationOnce(async (_tx, clave) => {
      orden.push(`lock:${clave}`);
    });
    vi.mocked(bloquearClave).mockImplementationOnce(async () => {
      throw falla;
    });
    const tx = crearTx({ herederas: [suc(1), suc(2)] });
    await expect(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" }),
    ).rejects.toBe(falla);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
    expect(tx.caja.findMany).not.toHaveBeenCalled();
  });

  it("un valor fuera del enum: 400 con el mensaje de las tres modalidades y sin leer ni escribir", async () => {
    const tx = crearTx({ herederas: [suc(1)] });
    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "XX" as any }),
    );
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe(
      "Modalidad de caja inválida: usá TURNO_UNICO, COMPARTIDA o POR_USUARIO",
    );
    expect(tx.configuracion.update).not.toHaveBeenCalled();
    expect(tx.configuracion.findFirst).not.toHaveBeenCalled();
  });
});

describe("cambiarModalidadPredeterminada — aislamiento entre comercios", () => {
  it("la actualización se limita a la fila canónica del tenant (Id + TenantId)", async () => {
    const tx = crearTx({ config: { Id: 77n, ModalidadCajaPredeterminada: "TURNO_UNICO" } });
    await cambiarModalidadPredeterminada(tx as any, { tenantId: 3, modalidad: "COMPARTIDA" });
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: 77n, TenantId: 3n },
      data: { ModalidadCajaPredeterminada: "COMPARTIDA" },
      select: { Id: true },
    });
  });

  it("acepta el tenant como bigint o number con el mismo resultado", async () => {
    const a = crearTx({ herederas: [suc(1)] });
    await cambiarModalidadPredeterminada(a as any, { tenantId: 6n, modalidad: "COMPARTIDA" });
    const ordenBigint = [...orden];
    orden.length = 0;
    const b = crearTx({ herederas: [suc(1)] });
    await cambiarModalidadPredeterminada(b as any, { tenantId: 6, modalidad: "COMPARTIDA" });
    expect(orden).toEqual(ordenBigint);
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-002 T02: POR_USUARIO se puede guardar. T04 retiró
// `MODALIDADES_ETAPA_1` / `modalidadDisponibleEtapa1`: la validez la fija el schema.
// ---------------------------------------------------------------------------
describe("POR_USUARIO habilitado (CAJA-002 T02)", () => {
  it("el schema acepta las tres modalidades", () => {
    expect(
      (["TURNO_UNICO", "COMPARTIDA", "POR_USUARIO"] as const).map(
        (m) => modalidadCajaSchema.safeParse(m).success,
      ),
    ).toEqual([true, true, true]);
  });

  it("el schema rechaza un valor inválido con un mensaje que nombra las tres modalidades", () => {
    const r = modalidadCajaSchema.safeParse("OTRA");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe(
      "Modalidad de caja inválida: usá TURNO_UNICO, COMPARTIDA o POR_USUARIO",
    );
  });

  it("POR_USUARIO con una heredera con caja abierta: 409 con la lista y sin escribir", async () => {
    const tx = crearTx({ herederas: [suc(1, "Centro")], abiertas: [1n] });

    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "POR_USUARIO" }),
    );

    expect(err.statusCode).toBe(409);
    expect(err.details).toEqual({ sucursales: [{ id: 1, nombre: "Centro" }] });
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("pedir POR_USUARIO cuando ya es la vigente no cambia nada ni bloquea sucursales", async () => {
    const tx = crearTx({
      config: { Id: 10n, ModalidadCajaPredeterminada: "POR_USUARIO" },
      herederas: [suc(1)],
    });

    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "POR_USUARIO",
    });

    expect(r.cambio).toBe(false);
    expect(orden).toEqual(["lock:caja-config:1", "leer-config"]);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("salir de POR_USUARIO hacia otra modalidad sin cajas abiertas guarda", async () => {
    const tx = crearTx({
      config: { Id: 10n, ModalidadCajaPredeterminada: "POR_USUARIO" },
      herederas: [suc(1, "Centro")],
    });

    const r = await cambiarModalidadPredeterminada(tx as any, {
      tenantId: 1,
      modalidad: "TURNO_UNICO",
    });

    expect(r).toMatchObject({ modalidadAnterior: "POR_USUARIO", modalidadNueva: "TURNO_UNICO", cambio: true });
  });

  it("salir de POR_USUARIO con caja abierta en una heredera: 409", async () => {
    const tx = crearTx({
      config: { Id: 10n, ModalidadCajaPredeterminada: "POR_USUARIO" },
      herederas: [suc(1, "Centro")],
      abiertas: [1n],
    });

    const err = await fallo(
      cambiarModalidadPredeterminada(tx as any, { tenantId: 1, modalidad: "COMPARTIDA" }),
    );

    expect(err.statusCode).toBe(409);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("una sucursal que hereda POR_USUARIO del comercio lo resuelve como efectivo y heredado", async () => {
    const tx = crearTx({
      config: { Id: 1n, ModalidadCajaPredeterminada: "POR_USUARIO" },
      sucursal: { ModalidadCaja: null },
    });

    expect(await resolverModalidadSucursal(tx as any, 1, 5)).toEqual({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "POR_USUARIO",
      modalidadHeredada: true,
    });
  });
});
