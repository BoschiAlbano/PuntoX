import { describe, expect, it, vi } from "vitest";
import { resolverAudiencia, type DbAudiencia } from "./audiencia";

const PROV = 1n;
const AHORA = new Date("2026-12-26T15:00:00Z");
const PROVEEDOR = {
  Tipo: "PROVEEDOR",
  EstaActivo: true,
  EstaEliminado: false,
  FechaVencimiento: null as Date | null,
  PerfilProveedor: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } as object | null,
};
const lista = (Id: bigint, PorDefecto = false, EstaEliminado = false) => ({
  Id, Nombre: `Lista ${Id}`, PorDefecto, EstaEliminado,
});
const sigue = (tienda: bigint, tipos: string[] = []) => ({ TiendaTenantId: tienda, TiposSilenciados: tipos });
const vinculo = (
  tienda: bigint,
  Estado = "APROBADO",
  o: { sucursal?: bigint | null; persona?: bigint; lista?: object | null } = {}
) => ({
  TiendaTenantId: tienda,
  Estado,
  SucursalEntrega: { LocalidadId: o.sucursal ?? null },
  PersonaCliente: { Persona: { LocalidadId: o.persona ?? 999n }, ListaPrecio: o.lista ?? null },
});

function armar(d: {
  proveedor?: object | null;
  seguimientos?: object[];
  vinculos?: object[];
  configs?: object[];
  zonas?: object[];
  listas?: object[];
}) {
  const db = {
    tenant: { findUnique: vi.fn().mockResolvedValue(d.proveedor === undefined ? PROVEEDOR : d.proveedor) },
    seguimientoProveedor: { findMany: vi.fn().mockResolvedValue(d.seguimientos ?? []) },
    vinculoComercial: { findMany: vi.fn().mockResolvedValue(d.vinculos ?? []) },
    configuracion: { findMany: vi.fn().mockResolvedValue(d.configs ?? []) },
    zonaRepartoLocalidad: { findMany: vi.fn().mockResolvedValue(d.zonas ?? []) },
    listaPrecio: { findMany: vi.fn().mockResolvedValue(d.listas ?? []) },
  };
  const resolver = async (
    audiencia: Parameters<typeof resolverAudiencia>[1]["audiencia"] = "SEGUIDORES",
    refIds: bigint[] = [],
    tipo: Parameters<typeof resolverAudiencia>[1]["tipo"] = "AVISO"
  ) =>
    (
      await resolverAudiencia(db as unknown as DbAudiencia, {
        proveedorTenantId: PROV, tipo, audiencia, refIds, ahora: AHORA,
      })
    ).map((t) => `${t.tiendaTenantId}${t.esCliente ? "C" : "N"}`);
  return { db, resolver };
}

describe("seguidores y silencios (R1)", () => {
  it("un cliente que dejó de seguir no recibe", async () => {
    const { resolver } = armar({ seguimientos: [sigue(10n)], vinculos: [vinculo(10n), vinculo(11n)] });
    expect(await resolver()).toEqual(["10C"]);
    expect(await resolver("CLIENTES")).toEqual(["10C"]);
  });

  it("lee solo seguimientos de ese proveedor, sin silenciar y de tiendas activas", async () => {
    const { db, resolver } = armar({});
    expect(await resolver()).toEqual([]);
    expect(db.seguimientoProveedor.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: PROV,
      Silenciado: false,
      TiendaTenant: { Tipo: "TIENDA", EstaActivo: true, EstaEliminado: false },
    });
  });

  it("silenciar un tipo saca a la tienda solo de ese tipo", async () => {
    const { resolver } = armar({ seguimientos: [sigue(10n, ["PROMOCION"]), sigue(11n)] });
    expect(await resolver("SEGUIDORES", [], "PROMOCION")).toEqual(["11N"]);
    expect(await resolver("SEGUIDORES", [], "AVISO")).toEqual(["10N", "11N"]);
  });
});

describe("vínculo y visibilidad (R2)", () => {
  const seguimientos = [10n, 11n, 12n, 13n, 14n, 15n, 16n].map((t) => sigue(t));
  const vinculos = [
    vinculo(10n, "APROBADO"),
    vinculo(11n, "SUSPENDIDO"),
    vinculo(12n, "BLOQUEADO"),
  ];

  it("visible: clientes y no clientes; la bloqueada, nunca", async () => {
    const { db, resolver } = armar({ seguimientos, vinculos });
    expect(await resolver()).toEqual(["10C", "11C", "13N", "14N", "15N", "16N"]);
    // Pendiente, rechazado y cancelado no se leen: cuentan como no cliente
    expect(db.vinculoComercial.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: PROV,
      Estado: { in: ["APROBADO", "SUSPENDIDO", "BLOQUEADO"] },
    });
  });

  it("CLIENTES: solo aprobados y suspendidos", async () => {
    expect(await armar({ seguimientos, vinculos }).resolver("CLIENTES")).toEqual(["10C", "11C"]);
  });

  it.each([
    ["sin perfil", null],
    ["sin verificar", { EstadoVerificacion: "PENDIENTE", MostrarEnDirectorio: true }],
    ["fuera del directorio", { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: false }],
  ])("%s: solo reciben los clientes", async (_n, PerfilProveedor) => {
    const { resolver } = armar({ proveedor: { ...PROVEEDOR, PerfilProveedor }, seguimientos, vinculos });
    expect(await resolver()).toEqual(["10C", "11C"]);
  });

  it.each([
    ["no existe", null],
    ["eliminado", { ...PROVEEDOR, EstaEliminado: true }],
    ["desactivado", { ...PROVEEDOR, EstaActivo: false }],
    ["vencido", { ...PROVEEDOR, FechaVencimiento: new Date("2026-01-01T12:00:00Z") }],
  ])("proveedor %s: nadie, ni los clientes", async (_n, proveedor) => {
    expect(await armar({ proveedor, seguimientos, vinculos }).resolver()).toEqual([]);
  });
});

describe("LOCALIDADES", () => {
  it("cliente: sucursal de entrega y, si no tiene, la persona; nunca su configuración", async () => {
    const { db, resolver } = armar({
      seguimientos: [sigue(10n), sigue(11n), sigue(12n)],
      vinculos: [
        vinculo(10n, "APROBADO", { sucursal: 100n, persona: 200n }),
        vinculo(11n, "APROBADO", { sucursal: null, persona: 100n }),
        vinculo(12n, "APROBADO", { sucursal: 200n, persona: 100n }),
      ],
    });
    expect(await resolver("LOCALIDADES", [100n])).toEqual(["10C", "11C"]);
    expect(db.configuracion.findMany).not.toHaveBeenCalled();
  });

  it("no cliente: la de su última configuración", async () => {
    const { db, resolver } = armar({
      seguimientos: [sigue(10n), sigue(11n), sigue(12n), sigue(13n)],
      // Orden de la consulta: Id descendente
      configs: [
        { TenantId: 10n, LocalidadId: 100n },
        { TenantId: 11n, LocalidadId: null },
        { TenantId: 11n, LocalidadId: 100n },
        { TenantId: 12n, LocalidadId: 200n },
      ],
    });
    expect(await resolver("LOCALIDADES", [100n])).toEqual(["10N"]);
    expect(db.configuracion.findMany.mock.calls[0][0]).toMatchObject({
      where: { TenantId: { in: [10n, 11n, 12n, 13n] }, EstaEliminado: false },
      orderBy: { Id: "desc" },
    });
  });

  it("parte en lotes, sin una consulta por tienda", async () => {
    const ids = Array.from({ length: 5001 }, (_, i) => BigInt(i + 10));
    const { db, resolver } = armar({ seguimientos: ids.map((t) => sigue(t)) });
    await resolver("LOCALIDADES", [100n]);
    expect(db.configuracion.findMany.mock.calls.map((c) => c[0].where.TenantId.in.length)).toEqual([5000, 1]);
  });
});

describe("ZONAS", () => {
  it("solo clientes de las localidades de las zonas activas del proveedor", async () => {
    const { db, resolver } = armar({
      seguimientos: [sigue(10n), sigue(11n), sigue(12n), sigue(13n)],
      vinculos: [
        vinculo(10n, "APROBADO", { sucursal: 100n }),
        vinculo(11n, "SUSPENDIDO", { persona: 101n }),
        vinculo(12n, "APROBADO", { sucursal: 300n }),
      ],
      configs: [{ TenantId: 13n, LocalidadId: 100n }],
      zonas: [{ LocalidadId: 100n }, { LocalidadId: 101n }],
    });
    expect(await resolver("ZONAS", [7n])).toEqual(["10C", "11C"]);
    expect(db.zonaRepartoLocalidad.findMany.mock.calls[0][0].where).toEqual({
      TenantId: PROV,
      ZonaId: { in: [7n] },
      Zona: { TenantId: PROV, EstaEliminado: false },
    });
  });
});

describe("LISTA_PRECIO", () => {
  const d = {
    seguimientos: [sigue(10n), sigue(11n), sigue(12n), sigue(13n)],
    vinculos: [
      vinculo(10n, "APROBADO", { lista: lista(50n) }),
      vinculo(11n, "APROBADO"),
      vinculo(12n, "APROBADO", { lista: lista(52n, false, true) }),
    ],
    listas: [lista(50n), lista(51n, true)],
  };

  it("lista propia: solo clientes con esa lista", async () => {
    const { db, resolver } = armar(d);
    expect(await resolver("LISTA_PRECIO", [50n])).toEqual(["10C"]);
    expect(db.listaPrecio.findMany.mock.calls[0][0].where).toEqual({ TenantId: PROV, EstaEliminado: false });
  });

  it("sin lista, o con una dada de baja, entra por la lista por defecto", async () => {
    expect(await armar(d).resolver("LISTA_PRECIO", [51n])).toEqual(["11C", "12C"]);
  });
});

it.each(["LOCALIDADES", "ZONAS", "LISTA_PRECIO"] as const)("%s sin referencias no alcanza a nadie", async (a) => {
  const { resolver } = armar({ seguimientos: [sigue(10n), sigue(11n)], vinculos: [vinculo(10n)] });
  expect(await resolver(a, [])).toEqual([]);
});

it("PIDIERON_AVISO es un error de programación", async () => {
  await expect(armar({}).resolver("PIDIERON_AVISO")).rejects.toThrow("PIDIERON_AVISO");
});
