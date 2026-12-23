/**
 * Lectores de lo que un comercio ve del otro (SPEC-PROV-003, D10, R9, PD4).
 * Fijan las claves exactas: si alguien agrega un campo, este test avisa.
 */
import { describe, it, expect, vi } from "vitest";
import {
  buscarProveedorPorCuit,
  datosTienda,
  nombrePublicoProveedor,
  perfilPublicoProveedor,
} from "./perfiles";

type Db = Parameters<typeof perfilPublicoProveedor>[0];

const CUIT_VALIDO = "30-71234567-1"; // dígito verificador correcto
const CUIT_OTRO = "20-11111111-2";

function crearDb(opciones: { config?: object | null; perfil?: object | null; sucursal?: object | null } = {}) {
  const {
    config = {
      RazonSocial: "Distribuidora Norte SRL",
      NombreFantasia: "Dist. Norte",
      Foto: "https://cdn/logo.png",
      Localidad: { Descripcion: "Rosario" },
    },
    perfil = { Descripcion: "Mayorista de golosinas" },
    sucursal = { Id: 5n, Nombre: "Casa Central", Direccion: "Calle 1" },
  } = opciones;
  return {
    configuracion: { findFirst: vi.fn().mockResolvedValue(config), findMany: vi.fn() },
    perfilProveedor: { findUnique: vi.fn().mockResolvedValue(perfil) },
    sucursal: { findFirst: vi.fn().mockResolvedValue(sucursal) },
  };
}

describe("perfilPublicoProveedor", () => {
  it("devuelve exactamente las claves de D6/D10 y nada más", async () => {
    const db = crearDb();
    const perfil = await perfilPublicoProveedor(db as unknown as Db, 7);
    expect(perfil).toEqual({
      tenantId: 7,
      razonSocial: "Distribuidora Norte SRL",
      nombreFantasia: "Dist. Norte",
      logo: "https://cdn/logo.png",
      localidad: "Rosario",
      descripcion: "Mayorista de golosinas",
    });
    expect(Object.keys(perfil!).sort()).toEqual(
      ["tenantId", "razonSocial", "nombreFantasia", "logo", "localidad", "descripcion"].sort(),
    );
  });

  it("no pide más campos que los necesarios a la base (select acotado)", async () => {
    const db = crearDb();
    await perfilPublicoProveedor(db as unknown as Db, 7);
    expect(db.configuracion.findFirst.mock.calls[0][0].select).toEqual({
      RazonSocial: true,
      NombreFantasia: true,
      Foto: true,
      Localidad: { select: { Descripcion: true } },
    });
    expect(db.perfilProveedor.findUnique.mock.calls[0][0].select).toEqual({ Descripcion: true });
  });

  it("lee la última configuración no eliminada de un proveedor activo del tenant pedido", async () => {
    const db = crearDb();
    await perfilPublicoProveedor(db as unknown as Db, 7n);
    const args = db.configuracion.findFirst.mock.calls[0][0];
    expect(args.where).toEqual({
      TenantId: 7n,
      EstaEliminado: false,
      Tenant: { Tipo: "PROVEEDOR", EstaActivo: true, EstaEliminado: false },
    });
    expect(args.orderBy).toEqual({ Id: "desc" });
    expect(db.perfilProveedor.findUnique.mock.calls[0][0].where).toEqual({ TenantId: 7n });
  });

  it("sin configuración (o no es un proveedor activo) devuelve null y no lee el perfil", async () => {
    const db = crearDb({ config: null });
    expect(await perfilPublicoProveedor(db as unknown as Db, 7)).toBeNull();
    expect(db.perfilProveedor.findUnique).not.toHaveBeenCalled();
  });

  it("los campos vacíos salen como null", async () => {
    const db = crearDb({
      config: { RazonSocial: "X", NombreFantasia: " ", Foto: "", Localidad: null },
      perfil: null,
    });
    expect(await perfilPublicoProveedor(db as unknown as Db, 7)).toEqual({
      tenantId: 7,
      razonSocial: "X",
      nombreFantasia: null,
      logo: null,
      localidad: null,
      descripcion: null,
    });
  });
});

describe("datosTienda", () => {
  const config = {
    RazonSocial: "Almacén Don Pepe SRL",
    NombreFantasia: "Don Pepe",
    Cuit: CUIT_VALIDO,
    Direccion: "San Martín 100",
    Telefono: "341555",
    Celular: null,
    Email: "pepe@almacen.com",
    Localidad: { Descripcion: "Rosario" },
    CondicionIva: { Descripcion: "Responsable Inscripto" },
  };

  it("devuelve exactamente las claves de D10 y nada más", async () => {
    const db = crearDb({ config });
    const datos = await datosTienda(db as unknown as Db, 3, 5);
    expect(datos).toEqual({
      tenantId: 3,
      razonSocial: "Almacén Don Pepe SRL",
      nombreFantasia: "Don Pepe",
      cuit: "30712345671",
      direccion: "San Martín 100",
      localidad: "Rosario",
      condicionIva: "Responsable Inscripto",
      telefono: "341555",
      email: "pepe@almacen.com",
      sucursalEntrega: { id: 5, nombre: "Casa Central", direccion: "Calle 1" },
    });
    expect(Object.keys(datos!).sort()).toEqual(
      [
        "tenantId", "razonSocial", "nombreFantasia", "cuit", "direccion", "localidad",
        "condicionIva", "telefono", "email", "sucursalEntrega",
      ].sort(),
    );
    expect(Object.keys(datos!.sucursalEntrega).sort()).toEqual(["direccion", "id", "nombre"]);
  });

  it("busca la sucursal dentro de la tienda (no de otro comercio)", async () => {
    const db = crearDb({ config });
    await datosTienda(db as unknown as Db, 3, 5);
    expect(db.sucursal.findFirst.mock.calls[0][0].where).toEqual({
      Id: 5n,
      TenantId: 3n,
      EstaEliminado: false,
    });
    expect(db.sucursal.findFirst.mock.calls[0][0].select).toEqual({ Id: true, Nombre: true, Direccion: true });
  });

  it("usa el celular si no hay teléfono", async () => {
    const db = crearDb({ config: { ...config, Telefono: null, Celular: "11999" } });
    expect((await datosTienda(db as unknown as Db, 3, 5))!.telefono).toBe("11999");
  });

  it("sucursal que no es de la tienda: null", async () => {
    const db = crearDb({ config, sucursal: null });
    expect(await datosTienda(db as unknown as Db, 3, 5)).toBeNull();
  });

  it("tienda sin configuración: null", async () => {
    const db = crearDb({ config: null });
    expect(await datosTienda(db as unknown as Db, 3, 5)).toBeNull();
    expect(db.sucursal.findFirst).not.toHaveBeenCalled();
  });
});

describe("nombrePublicoProveedor", () => {
  it("devuelve exactamente { nombre, logo }, con el nombre de fantasía primero", async () => {
    const db = crearDb();
    const r = await nombrePublicoProveedor(db as unknown as Db, 7);
    expect(r).toEqual({ nombre: "Dist. Norte", logo: "https://cdn/logo.png" });
    expect(Object.keys(r!).sort()).toEqual(["logo", "nombre"]);
    expect(db.configuracion.findFirst.mock.calls[0][0].select).toEqual({
      RazonSocial: true,
      NombreFantasia: true,
      Foto: true,
    });
  });

  it("sin nombre de fantasía usa la razón social", async () => {
    const db = crearDb({ config: { RazonSocial: "Norte SRL", NombreFantasia: null, Foto: null } });
    expect(await nombrePublicoProveedor(db as unknown as Db, 7)).toEqual({ nombre: "Norte SRL", logo: null });
  });

  it("no consulta el perfil ni al cliente invitado: solo la configuración", async () => {
    const db = crearDb();
    await nombrePublicoProveedor(db as unknown as Db, 7);
    expect(db.perfilProveedor.findUnique).not.toHaveBeenCalled();
    expect(db.sucursal.findFirst).not.toHaveBeenCalled();
  });

  it("proveedor inexistente o inactivo: null", async () => {
    const db = crearDb({ config: null });
    expect(await nombrePublicoProveedor(db as unknown as Db, 7)).toBeNull();
  });
});

describe("buscarProveedorPorCuit", () => {
  type DbBusqueda = Parameters<typeof buscarProveedorPorCuit>[0];

  /** `candidatas` es lo que responde la primera consulta; `ultimas` la segunda. */
  function dbBusqueda(candidatas: object[], ultimas: object[] = []) {
    const findMany = vi.fn().mockResolvedValueOnce(candidatas).mockResolvedValueOnce(ultimas);
    return { configuracion: { findMany } };
  }

  it("un CUIT inválido o el placeholder no consulta nada (D14)", async () => {
    for (const cuit of ["", "123", "30-71234567-9", "00000000000", "00-00000000-0"]) {
      const db = dbBusqueda([]);
      expect(await buscarProveedorPorCuit(db as unknown as DbBusqueda, cuit)).toBeNull();
      expect(db.configuracion.findMany).not.toHaveBeenCalled();
    }
  });

  it("encuentra al proveedor aunque el CUIT guardado tenga guiones, comparando solo dígitos", async () => {
    const db = dbBusqueda([{ TenantId: 7n }], [{ TenantId: 7n, Cuit: "30-71234567-1" }]);
    expect(await buscarProveedorPorCuit(db as unknown as DbBusqueda, "30712345671")).toBe(7);
  });

  it("filtra por proveedores activos y por los 8 dígitos del medio del CUIT", async () => {
    const db = dbBusqueda([{ TenantId: 7n }], [{ TenantId: 7n, Cuit: "30712345671" }]);
    await buscarProveedorPorCuit(db as unknown as DbBusqueda, CUIT_VALIDO);
    const where = db.configuracion.findMany.mock.calls[0][0].where;
    expect(where).toEqual({
      EstaEliminado: false,
      Tenant: { Tipo: "PROVEEDOR", EstaActivo: true, EstaEliminado: false },
      Cuit: { contains: "71234567" },
    });
  });

  it("compara con la ÚLTIMA configuración de cada candidato", async () => {
    // El comercio 7 tenía ese CUIT en una configuración vieja, pero la última tiene otro
    const db = dbBusqueda([{ TenantId: 7n }], [{ TenantId: 7n, Cuit: CUIT_OTRO }]);
    expect(await buscarProveedorPorCuit(db as unknown as DbBusqueda, CUIT_VALIDO)).toBeNull();
    const segunda = db.configuracion.findMany.mock.calls[1][0];
    expect(segunda.where).toEqual({ TenantId: { in: [7n] }, EstaEliminado: false });
    expect(segunda.distinct).toEqual(["TenantId"]);
    expect(segunda.orderBy).toEqual([{ TenantId: "asc" }, { Id: "desc" }]);
  });

  it("sin candidatos devuelve null sin segunda consulta", async () => {
    const db = dbBusqueda([]);
    expect(await buscarProveedorPorCuit(db as unknown as DbBusqueda, CUIT_VALIDO)).toBeNull();
    expect(db.configuracion.findMany).toHaveBeenCalledTimes(1);
  });

  it("si dos comercios comparten el CUIT gana el de menor Id", async () => {
    const db = dbBusqueda(
      [{ TenantId: 9n }, { TenantId: 4n }, { TenantId: 9n }],
      [
        { TenantId: 4n, Cuit: "30712345671" },
        { TenantId: 9n, Cuit: "30-71234567-1" },
      ],
    );
    expect(await buscarProveedorPorCuit(db as unknown as DbBusqueda, CUIT_VALIDO)).toBe(4);
    expect(db.configuracion.findMany.mock.calls[1][0].where.TenantId).toEqual({ in: [9n, 4n] });
  });
});
