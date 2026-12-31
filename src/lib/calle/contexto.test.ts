import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, db } = vi.hoisted(() => ({
  auth: vi.fn(),
  db: {
    perfilProveedor: { findUnique: vi.fn() },
    usuarioSucursal: { findMany: vi.fn() },
    carteraCliente: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: auth }));
vi.mock("@/DB/prisma", () => ({ default: db }));

import { PermisoError } from "@/lib/requirePermiso";
import {
  clienteDeMiCartera, COBRAR_EN_LA_CALLE, contextoCalle, soloAutoventa, tienePermiso, TRABAJAR_EN_LA_CALLE,
  VENDER_EN_LA_CALLE, VER_LO_QUE_VENDO,
} from "./contexto";

const req = {} as NextRequest;
const sesion = { tenantId: 5, usuarioId: 9, sucursalId: 77, isAdministrador: false, isSuperAdmin: false, permissions: [] };

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue(sesion);
  db.perfilProveedor.findUnique.mockResolvedValue({
    ModuloPreventaActivo: true,
    DepositoPedidosId: BigInt(3),
    DepositoPedidos: { Nombre: "Casa Central" },
  });
  db.usuarioSucursal.findMany.mockResolvedValue([{ SucursalId: BigInt(3) }]);
});

describe("contextoCalle (D1, R7)", () => {
  it("pide permiso y tipo, y trabaja en el depósito del perfil, no en la sucursal del teléfono", async () => {
    const ctx = await contextoCalle(req, "calle_preventa:set");
    expect(auth).toHaveBeenCalledWith({ req, permission: "calle_preventa:set", tipoComercio: "PROVEEDOR" });
    expect(ctx.deposito).toEqual({ id: BigInt(3), nombre: "Casa Central" });
    expect(ctx.usuarioId).toBe(BigInt(9));
  });

  it.each([null, { ModuloPreventaActivo: false }])("módulo apagado o sin perfil: 403", async (perfil) => {
    db.perfilProveedor.findUnique.mockResolvedValue(perfil);
    await expect(contextoCalle(req, "calle_preventa:get")).rejects.toMatchObject({
      statusCode: 403,
      details: { motivo: "MODULO_APAGADO" },
    });
  });

  it("sin acceso al depósito: 403 con a quién pedírselo", async () => {
    db.usuarioSucursal.findMany.mockResolvedValue([{ SucursalId: BigInt(77) }]);
    await expect(contextoCalle(req, "calle_preventa:get")).rejects.toMatchObject({
      statusCode: 403,
      message: "Pedile al administrador que te dé acceso a Casa Central",
      details: { motivo: "SIN_ACCESO_DEPOSITO" },
    });
  });

  it("el administrador no necesita la sucursal asignada", async () => {
    auth.mockResolvedValue({ ...sesion, isAdministrador: true });
    await expect(contextoCalle(req, "calle_preventa:get")).resolves.toMatchObject({ isAdministrador: true });
    expect(db.usuarioSucursal.findMany).not.toHaveBeenCalled();
  });
});

describe("varios permisos (SPEC-CALLE-003 PD10)", () => {
  const sin = new PermisoError("Permiso denegado", 403);

  it("alcanza con uno: prueba el siguiente si falta el primero", async () => {
    auth.mockRejectedValueOnce(sin).mockResolvedValueOnce({ ...sesion, permissions: ["calle_reparto:set"] });
    const ctx = await contextoCalle(req, COBRAR_EN_LA_CALLE);
    expect(auth.mock.calls.map((c) => c[0].permission)).toEqual(["calle_preventa:set", "calle_reparto:set"]);
    expect(tienePermiso(ctx, "calle_reparto:set")).toBe(true);
    expect(tienePermiso(ctx, "calle_preventa:set")).toBe(false);
  });

  it("sin ninguno, 403; otro error no prueba el siguiente", async () => {
    auth.mockRejectedValue(sin);
    await expect(contextoCalle(req, COBRAR_EN_LA_CALLE)).rejects.toBe(sin);
    auth.mockClear();
    auth.mockRejectedValue(new Error("base caída"));
    await expect(contextoCalle(req, COBRAR_EN_LA_CALLE)).rejects.toThrow("base caída");
    expect(auth).toHaveBeenCalledTimes(1);
  });
});

/** SPEC-CALLE-004, corrección 7: qué abre quien solo tiene autoventa. */
describe("solo autoventa", () => {
  const PERMISOS = ["calle_autoventa:get", "calle_autoventa:set"];
  const entra = async (pedido: Parameters<typeof contextoCalle>[1]) => {
    auth.mockImplementation(async ({ permission }: { permission: string }) => {
      if (!PERMISOS.includes(permission)) throw new PermisoError("Permiso denegado", 403);
      return { ...sesion, permissions: PERMISOS };
    });
    return contextoCalle(req, pedido).then(() => true, () => false);
  };

  it("su carga, sus ventas, los papeles, gastos y rendición, sí; carteras, paradas y deudas, no", async () => {
    for (const p of [VER_LO_QUE_VENDO, VENDER_EN_LA_CALLE, TRABAJAR_EN_LA_CALLE]) expect(await entra(p)).toBe(true);
    for (const p of ["calle_preventa:get", "calle_preventa:set", "calle_reparto:get", COBRAR_EN_LA_CALLE] as const) {
      expect(await entra(p)).toBe(false);
    }
  });

  it("soloAutoventa: deja de serlo si también es preventista", () => {
    const con = (...permissions: string[]) => soloAutoventa({ isAdministrador: false, permissions } as never);
    expect(con(...PERMISOS)).toBe(true);
    expect(con(...PERMISOS, "calle_preventa:set")).toBe(false);
    expect(con("calle_preventa:set")).toBe(false);
  });
});

describe("clienteDeMiCartera (D3, R1)", () => {
  const ctx = { tenantId: BigInt(5), usuarioId: BigInt(9) };

  it("busca por comercio, por usuario y entre los clientes activos", async () => {
    db.carteraCliente.findFirst.mockResolvedValue({ PersonaClienteId: BigInt(20) });
    await expect(clienteDeMiCartera(db as never, ctx, 20)).resolves.toBe(BigInt(20));
    expect(db.carteraCliente.findFirst.mock.calls[0][0].where).toMatchObject({
      PersonaClienteId: BigInt(20),
      TenantId: BigInt(5),
      PreventistaUsuarioId: BigInt(9),
      PersonaCliente: { Persona: { EstaEliminado: false } },
    });
  });

  it("de otro preventista, sin cartera o inexistente: 404", async () => {
    db.carteraCliente.findFirst.mockResolvedValue(null);
    await expect(clienteDeMiCartera(db as never, ctx, 20)).rejects.toMatchObject({ statusCode: 404 });
  });
});

/** R1: una ruta nueva no puede olvidarse del control. */
describe("todas las rutas de /api/calle", () => {
  const raiz = join(process.cwd(), "src", "app", "api", "calle");
  const rutas = existsSync(raiz)
    ? readdirSync(raiz, { recursive: true, encoding: "utf8" }).filter((r) => r.endsWith("route.ts"))
    : [];
  it("empiezan con contextoCalle y nunca con getAuthContext", () => {
    for (const ruta of rutas) {
      const codigo = readFileSync(join(raiz, ruta), "utf8");
      const metodos = codigo.match(/export async function (GET|POST|PUT|PATCH|DELETE)/g) ?? [];
      const controles = codigo.match(/await contextoCalle\(/g) ?? [];
      expect(metodos.length, ruta).toBeGreaterThan(0);
      expect(controles.length, ruta).toBe(metodos.length);
      expect(codigo, ruta).not.toContain("getAuthContext");
    }
  });
});
