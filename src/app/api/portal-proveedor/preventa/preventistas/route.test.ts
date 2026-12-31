/** Preventistas y acceso al depósito (SPEC-CALLE-001 D4, D13, R1, R3). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/auditoria/registrarAuditoria", () => ({ registrarAuditoria: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    perfilProveedor: { findUnique: vi.fn() },
    usuario: { findMany: vi.fn(), count: vi.fn() },
    usuarioSucursal: { findMany: vi.fn(), count: vi.fn(), createMany: vi.fn() },
    carteraCliente: { groupBy: vi.fn() },
  },
}));

const URL_ = "http://localhost:3000/api/portal-proveedor/preventa/preventistas";
const usuario = (id: number, Nombre: string, Apellido = "Pérez") => ({
  Id: BigInt(id),
  Nombre: `u${id}`,
  Persona_Empleado: { Persona: { Nombre, Apellido } },
});
const patch = (body: unknown) =>
  PATCH(new NextRequest(URL_, { method: "PATCH", body: JSON.stringify(body) }));
const modulo = (ModuloPreventaActivo: boolean, opciones: object = {}) =>
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
    ModuloPreventaActivo,
    DepositoPedidosId: 5n,
    DepositoPedidos: { Nombre: "Casa Central" },
    ...opciones,
  } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 1 } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb(prisma)) as never);
  vi.mocked(prisma.usuario.count).mockResolvedValue(1);
  vi.mocked(prisma.usuarioSucursal.createMany).mockResolvedValue({ count: 1 });
  modulo(true);
});

describe("GET preventistas", () => {
  it("lista por nombre, con sus clientes y quién no tiene acceso al depósito", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([usuario(2, "Juan"), usuario(3, "Ana")] as never);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ UsuarioId: 3n }] as never);
    vi.mocked(prisma.carteraCliente.groupBy).mockResolvedValue([
      { PreventistaUsuarioId: 2n, _count: { _all: 41 } },
      { PreventistaUsuarioId: null, _count: { _all: 9 } },
    ] as never);

    const res = await GET(new NextRequest(URL_));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deposito: { id: 5, nombre: "Casa Central" },
      data: [
        { id: 3, nombre: "Ana Pérez", clientes: 0, tieneAccesoDeposito: true },
        { id: 2, nombre: "Juan Pérez", clientes: 41, tieneAccesoDeposito: false },
      ],
      vendedores: [],
      llevanCarga: [],
    });
  });

  it.each([
    [{ EntregaEnCalle: false, Autoventa: true }, ["Ana Pérez", "Pedro Pérez"], ["Pedro Pérez"]],
    [{ EntregaEnCalle: true, Autoventa: true }, ["Ana Pérez", "Juan Pérez", "Pedro Pérez"], ["Pedro Pérez"]],
    [{ EntregaEnCalle: true, Autoventa: false }, ["Ana Pérez", "Juan Pérez"], []],
  ])("con %j, quién lleva carga y quién solo vende (SPEC-CALLE-004 D3)", async (opciones, llevan, soloVenden) => {
    modulo(true, opciones);
    // Ana es preventista y además vende; Pedro solo vende
    vi.mocked(prisma.usuario.findMany).mockImplementation((async ({ where }: { where: unknown }) =>
      JSON.stringify(where, (_k, v) => (typeof v === "bigint" ? Number(v) : v)).includes("calle_autoventa:set")
        ? [usuario(3, "Ana"), usuario(4, "Pedro")]
        : [usuario(2, "Juan"), usuario(3, "Ana")]) as never);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ UsuarioId: 4n }] as never);
    vi.mocked(prisma.carteraCliente.groupBy).mockResolvedValue([] as never);
    const r = await (await GET(new NextRequest(URL_))).json();
    const nombres = (lista: { nombre: string }[]) => lista.map((p) => p.nombre);
    expect(nombres(r.llevanCarga)).toEqual(llevan);
    expect(nombres(r.vendedores)).toEqual(soloVenden);
    expect(nombres(r.data)).toEqual(["Ana Pérez", "Juan Pérez"]);
    if (soloVenden.length) expect(r.vendedores[0].tieneAccesoDeposito).toBe(true);
  });

  it("solo usuarios activos del comercio con el permiso por un perfil de empleado", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([]);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([]);
    vi.mocked(prisma.carteraCliente.groupBy).mockResolvedValue([] as never);
    await GET(new NextRequest(URL_));
    expect(vi.mocked(prisma.usuario.findMany).mock.calls[0][0]?.where).toMatchObject({
      TenantId: 7n,
      EstaEliminado: false,
      EstaBloqueado: false,
      PerfilUsuario: {
        some: {
          Perfiles: {
            Tipo: "EMPLEADO",
            EstaEliminado: false,
            PerfilPermiso: { some: { Permiso: { Clave: "calle_preventa:get" } } },
          },
        },
      },
    });
  });

  it("403 con el módulo apagado", async () => {
    modulo(false);
    expect((await GET(new NextRequest(URL_))).status).toBe(403);
    expect(prisma.usuario.findMany).not.toHaveBeenCalled();
  });
});

describe("PATCH dar acceso al depósito", () => {
  const pedido = { usuarioId: 2, accion: "DAR_ACCESO_DEPOSITO" };
  const creado = () =>
    (vi.mocked(prisma.usuarioSucursal.createMany).mock.calls[0][0]?.data as object[])[0];

  it("suma el depósito sin cambiar la sucursal por defecto y queda en la auditoría", async () => {
    vi.mocked(prisma.usuarioSucursal.count).mockResolvedValue(1);
    const res = await patch(pedido);
    expect(res.status).toBe(200);
    expect((await res.json()).agregado).toBe(true);
    expect(creado()).toEqual({ UsuarioId: 2n, SucursalId: 5n, TenantId: 7n, EsDefault: false });
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 7, usuarioId: 1, accion: "DAR_ACCESO_DEPOSITO", usuarioAfectadoId: 2 }),
    );
  });

  it("sin sucursal por defecto, el depósito pasa a serlo", async () => {
    vi.mocked(prisma.usuarioSucursal.count).mockResolvedValue(0);
    await patch(pedido);
    expect(creado()).toMatchObject({ EsDefault: true });
  });

  it("repetirlo no cambia nada ni se audita", async () => {
    vi.mocked(prisma.usuarioSucursal.count).mockResolvedValue(1);
    vi.mocked(prisma.usuarioSucursal.createMany).mockResolvedValue({ count: 0 });
    const res = await patch(pedido);
    expect(res.status).toBe(200);
    expect((await res.json()).agregado).toBe(false);
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("400 si no es un preventista del comercio", async () => {
    vi.mocked(prisma.usuario.count).mockResolvedValue(0);
    expect((await patch(pedido)).status).toBe(400);
    expect(vi.mocked(prisma.usuario.count).mock.calls[0][0]?.where).toMatchObject({ Id: 2n, TenantId: 7n });
    expect(prisma.usuarioSucursal.createMany).not.toHaveBeenCalled();
  });

  it.each([{}, { usuarioId: 2 }, { ...pedido, tenantId: 9 }, { ...pedido, usuarioId: 0 }])(
    "400 con %o",
    async (body) => expect((await patch(body)).status).toBe(400),
  );

  it("403 con el módulo apagado", async () => {
    modulo(false);
    expect((await patch(pedido)).status).toBe(403);
    expect(prisma.usuarioSucursal.createMany).not.toHaveBeenCalled();
  });
});
