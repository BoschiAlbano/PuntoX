import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  asegurarSeguimiento,
  cambiarPreferencias,
  dejarDeSeguir,
  leerProveedorDeRuta,
  listarSeguidos,
  puedeSeguir,
  seguimientosDe,
  seguir,
} from "./seguimiento";

const mock = {
  seguimientoProveedor: {
    createMany: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    deleteMany: vi.fn(),
    updateManyAndReturn: vi.fn(),
  },
  tenant: { findFirst: vi.fn(), findMany: vi.fn() },
  vinculoComercial: { findFirst: vi.fn(), findMany: vi.fn() },
};
const db = mock as unknown as Parameters<typeof seguir>[0];
const par = { proveedorTenantId: 5, tiendaTenantId: 7 };
const PAR_DB = { ProveedorTenantId: 5n, TiendaTenantId: 7n };

beforeEach(() => {
  vi.resetAllMocks();
  mock.tenant.findFirst.mockResolvedValue(null);
  mock.vinculoComercial.findFirst.mockResolvedValue(null);
});

describe("leerProveedorDeRuta", () => {
  it("lee un id válido", () => expect(leerProveedorDeRuta("5")).toBe(5));
  it.each(["abc", "0", "-3", "1.5", "", "99999999999999999999"])("%j es 404", (id) => {
    expect(() => leerProveedorDeRuta(id)).toThrow("No encontramos a este proveedor");
  });
});

describe("asegurarSeguimiento (PD3)", () => {
  it("crea sin pisar las preferencias de quien ya seguía", async () => {
    await asegurarSeguimiento(db, par);
    expect(mock.seguimientoProveedor.createMany).toHaveBeenCalledWith({ data: [PAR_DB], skipDuplicates: true });
  });
});

describe("puedeSeguir y seguir (D1)", () => {
  it("un proveedor visible, con la regla del directorio", async () => {
    mock.tenant.findFirst.mockResolvedValue({ Id: 5n });
    expect(await puedeSeguir(db, par)).toBe(true);
    const { AND } = mock.tenant.findFirst.mock.calls[0][0].where;
    expect(AND[0]).toEqual({ Id: 5n });
    expect(AND[1]).toMatchObject({
      PerfilProveedor: { is: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } },
      VinculosComoProveedor: { none: { TiendaTenantId: 7n, Estado: "BLOQUEADO" } },
    });
  });

  it("uno no visible, solo con vínculo APROBADO o SUSPENDIDO", async () => {
    expect(await puedeSeguir(db, par)).toBe(false);
    mock.vinculoComercial.findFirst.mockResolvedValue({ Id: 1n });
    expect(await puedeSeguir(db, par)).toBe(true);
    expect(mock.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({
      ...PAR_DB,
      Estado: { in: ["APROBADO", "SUSPENDIDO"] },
    });
  });

  it("seguir a uno no visible y sin vínculo es 404 y no crea nada", async () => {
    await expect(seguir(db, par)).rejects.toThrow("No encontramos a este proveedor");
    expect(mock.seguimientoProveedor.createMany).not.toHaveBeenCalled();
  });

  it("repetir devuelve las preferencias que ya tenía", async () => {
    mock.tenant.findFirst.mockResolvedValue({ Id: 5n });
    mock.seguimientoProveedor.findUnique.mockResolvedValue({ Silenciado: true, TiposSilenciados: ["AVISO"] });
    expect(await seguir(db, par)).toEqual({ silenciado: true, tiposSilenciados: ["AVISO"] });
  });
});

describe("dejarDeSeguir", () => {
  it("borra solo el par, sin mirar la visibilidad", async () => {
    mock.seguimientoProveedor.deleteMany.mockResolvedValue({ count: 0 });
    await dejarDeSeguir(db, par);
    expect(mock.seguimientoProveedor.deleteMany).toHaveBeenCalledWith({ where: PAR_DB });
    expect(mock.tenant.findFirst).not.toHaveBeenCalled();
  });
});

describe("cambiarPreferencias (D2)", () => {
  it.each([
    [{ silenciado: true }, { Silenciado: true }],
    [{ tiposSilenciados: [] }, { TiposSilenciados: { set: [] } }],
  ])("%j cambia solo lo enviado", async (datos, data) => {
    mock.seguimientoProveedor.updateManyAndReturn.mockResolvedValue([{ Silenciado: true, TiposSilenciados: [] }]);
    expect(await cambiarPreferencias(db, par, datos)).toEqual({ silenciado: true, tiposSilenciados: [] });
    expect(mock.seguimientoProveedor.updateManyAndReturn.mock.calls[0][0]).toMatchObject({ where: PAR_DB });
    expect(mock.seguimientoProveedor.updateManyAndReturn.mock.calls[0][0].data).toEqual(data);
  });

  it("404 si no lo sigue", async () => {
    mock.seguimientoProveedor.updateManyAndReturn.mockResolvedValue([]);
    await expect(cambiarPreferencias(db, par, { silenciado: true })).rejects.toThrow("No seguís a este proveedor");
  });
});

describe("seguimientosDe", () => {
  it("sin proveedores no consulta", async () => {
    expect((await seguimientosDe(db, 7, [])).size).toBe(0);
    expect(mock.seguimientoProveedor.findMany).not.toHaveBeenCalled();
  });

  it("una consulta para todos, por id de proveedor", async () => {
    mock.seguimientoProveedor.findMany.mockResolvedValue([
      { ProveedorTenantId: 5n, Silenciado: false, TiposSilenciados: [] },
    ]);
    const mapa = await seguimientosDe(db, 7, [5, 6n]);
    expect(mapa.get(5)).toEqual({ silenciado: false, tiposSilenciados: [] });
    expect(mapa.has(6)).toBe(false);
    expect(mock.seguimientoProveedor.findMany).toHaveBeenCalledTimes(1);
    expect(mock.seguimientoProveedor.findMany.mock.calls[0][0].where).toEqual({
      TiendaTenantId: 7n,
      ProveedorTenantId: { in: [5n, 6n] },
    });
  });
});

describe("listarSeguidos (D12)", () => {
  const fila = (id: number) => ({
    ProveedorTenantId: BigInt(id),
    FechaSeguimiento: new Date("2026-12-20T12:00:00.000Z"),
    Silenciado: false,
    TiposSilenciados: [],
    ProveedorTenant: {
      Nombre: `Tenant ${id}`,
      Configuraciones: [{ RazonSocial: `Razón ${id}`, NombreFantasia: " ", Foto: null, Localidad: null }],
      PerfilProveedor: { EstadoVerificacion: "VERIFICADO" },
    },
  });

  it("visible, cliente no visible y uno que dejó de verse", async () => {
    mock.seguimientoProveedor.count.mockResolvedValue(13);
    mock.seguimientoProveedor.findMany.mockResolvedValue([fila(5), fila(6), fila(8)]);
    mock.tenant.findMany.mockResolvedValue([{ Id: 5n }]);
    mock.vinculoComercial.findMany.mockResolvedValue([{ ProveedorTenantId: 6n }]);

    const { data, total } = await listarSeguidos(db, { tiendaTenantId: 7, page: 2, limit: 10 });

    expect(total).toBe(13);
    expect(data[0]).toEqual({
      proveedor: { id: 5, nombre: "Razón 5", logo: null, localidad: null, verificado: true },
      silenciado: false,
      tiposSilenciados: [],
      fechaSeguimiento: new Date("2026-12-20T12:00:00.000Z"),
      esCliente: false,
      disponible: true,
    });
    expect(data.map((d) => [d.proveedor.id, d.esCliente, d.disponible])).toEqual([
      [5, false, true],
      [6, true, true],
      [8, false, false],
    ]);
    expect(mock.seguimientoProveedor.findMany.mock.calls[0][0]).toMatchObject({
      where: { TiendaTenantId: 7n },
      skip: 10,
      take: 10,
    });
  });

  it("q filtra el listado y el total, siempre dentro de la tienda", async () => {
    mock.seguimientoProveedor.count.mockResolvedValue(0);
    mock.seguimientoProveedor.findMany.mockResolvedValue([]);
    expect(await listarSeguidos(db, { tiendaTenantId: 7, q: "norte", page: 1, limit: 10 })).toEqual({
      data: [],
      total: 0,
    });
    const { where } = mock.seguimientoProveedor.findMany.mock.calls[0][0];
    expect(where.TiendaTenantId).toBe(7n);
    expect(JSON.stringify(where.ProveedorTenant)).toContain("norte");
    expect(mock.seguimientoProveedor.count.mock.calls[0][0].where).toEqual(where);
    expect(mock.tenant.findMany).not.toHaveBeenCalled();
  });
});
