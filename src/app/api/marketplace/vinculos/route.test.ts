/**
 * Tests de GET/POST/PATCH /api/marketplace/vinculos (SPEC-PROV-003, D2, D6, D7,
 * D11, D14, R1, R2, R7, R8).
 * getAuthContext, Prisma, las notificaciones y los lectores/servicios de
 * vinculos se mockean; estados, cuitTienda, pertenencia y handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import { resolverProveedorLocal } from "@/lib/vinculos/proveedorLocal";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const db = {
    vinculoComercial: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    proveedor: { findMany: vi.fn() },
    perfilProveedor: { findMany: vi.fn() },
    seguimientoProveedor: { findMany: vi.fn(async () => []) },
    configuracion: { findFirst: vi.fn() },
    sucursal: { count: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(db));
  return { default: db };
});
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/vinculos/perfiles", () => ({ perfilPublicoProveedor: vi.fn() }));
vi.mock("@/lib/vinculos/proveedorLocal", () => ({ resolverProveedorLocal: vi.fn() }));

const URL = "http://localhost:3000/api/marketplace/vinculos";
const TIENDA = 3;
const PROVEEDOR = 7;

const getReq = (qs = "") => new NextRequest(`${URL}${qs}`);
const enviar = (metodo: "POST" | "PATCH", body: unknown) =>
  new NextRequest(URL, {
    method: metodo,
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const perfil = {
  tenantId: PROVEEDOR,
  razonSocial: "Distribuidora Norte SRL",
  nombreFantasia: "Norte",
  logo: null,
  localidad: "Rosario",
  descripcion: "Mayorista",
};

const cuerpoSolicitud = (extra: Record<string, unknown> = {}) => ({
  proveedorTenantId: PROVEEDOR,
  sucursalEntregaId: 5,
  mensaje: "Hola, somos un almacén",
  proveedorLocal: { crear: { mail: "ventas@norte.com" } },
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TIENDA,
    usuarioId: 11,
    tipoComercio: "TIENDA",
  } as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
    Cuit: "20-11111111-2",
    RazonSocial: "Almacén Don Pepe SRL",
    NombreFantasia: "Don Pepe",
  } as never);
  vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
  vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.vinculoComercial.create).mockResolvedValue({ Id: 90n } as never);
  vi.mocked(prisma.vinculoComercial.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(perfilPublicoProveedor).mockResolvedValue(perfil);
  vi.mocked(resolverProveedorLocal).mockResolvedValue({ proveedorId: 40, origen: "CREADO" });
  vi.mocked(notificarAdministradores).mockResolvedValue(undefined);
});

describe("acceso", () => {
  it.each([
    ["GET", () => GET(getReq()), "marketplace:get"],
    ["POST", () => POST(enviar("POST", cuerpoSolicitud())), "marketplace:set"],
    ["PATCH", () => PATCH(enviar("PATCH", { id: 1, accion: "CANCELAR" })), "marketplace:set"],
  ])("%s pide %s y el tipo TIENDA", async (_m, llamar, permiso) => {
    await llamar();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: permiso, tipoComercio: "TIENDA" }),
    );
  });

  it("un proveedor recibe el 403 de getAuthContext y no se toca nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );
    for (const res of [
      await GET(getReq()),
      await POST(enviar("POST", cuerpoSolicitud())),
      await PATCH(enviar("PATCH", { id: 1, accion: "CANCELAR" })),
    ]) {
      expect(res.status).toBe(403);
    }
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });
});

describe("GET", () => {
  const fila = {
    Id: 55n,
    ProveedorTenantId: BigInt(PROVEEDOR),
    Estado: "SUSPENDIDO",
    Origen: "SOLICITUD",
    MotivoEstado: "Deuda vencida",
    MensajeSolicitud: "Hola",
    FechaSolicitud: new Date("2026-12-01T10:00:00.000Z"),
    FechaEstado: new Date("2026-12-10T10:00:00.000Z"),
    SucursalEntrega: { Id: 5n, Nombre: "Casa Central" },
  };

  beforeEach(() => {
    vi.mocked(prisma.vinculoComercial.count).mockResolvedValue(1);
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([fila] as never);
    vi.mocked(prisma.proveedor.findMany).mockResolvedValue([
      { Id: 40n, RazonSocial: "Norte (mío)", ProveedorTenantId: BigInt(PROVEEDOR) },
    ] as never);
    vi.mocked(prisma.perfilProveedor.findMany).mockResolvedValue([{ TenantId: BigInt(PROVEEDOR) }] as never);
  });

  it("lista los vínculos de la tienda de la sesión con el contrato { data, pagination }", async () => {
    const res = await GET(getReq());
    expect(res.status).toBe(200);
    const cuerpo = await res.json();
    expect(cuerpo.pagination).toMatchObject({ total: 1, page: 1, totalPages: 1 });
    expect(cuerpo.data).toHaveLength(1);
    expect(cuerpo.data[0]).toEqual({
      id: 55,
      estado: "SUSPENDIDO",
      origen: "SOLICITUD",
      motivoEstado: "Deuda vencida",
      mensajeSolicitud: "Hola",
      fechaSolicitud: "2026-12-01T10:00:00.000Z",
      fechaEstado: "2026-12-10T10:00:00.000Z",
      proveedor: perfil,
      verificado: true,
      seguimiento: null,
      sucursalEntrega: { id: 5, nombre: "Casa Central" },
      proveedorLocal: { id: 40, razonSocial: "Norte (mío)" },
    });
  });

  it("R1: filtra por TiendaTenantId de la sesión (y por ?estado=) en el listado, el total y el proveedor local", async () => {
    await GET(getReq("?estado=PENDIENTE"));
    const where = { TiendaTenantId: BigInt(TIENDA), Estado: "PENDIENTE" };
    expect(prisma.vinculoComercial.count).toHaveBeenCalledWith({ where });
    expect(vi.mocked(prisma.vinculoComercial.findMany).mock.calls[0][0]).toMatchObject({ where });
    expect(vi.mocked(prisma.proveedor.findMany).mock.calls[0][0]).toMatchObject({
      where: { TenantId: BigInt(TIENDA), EstaEliminado: false },
    });
  });

  it("PROV-012: incluye el seguimiento de la tienda con cada proveedor", async () => {
    vi.mocked(prisma.seguimientoProveedor.findMany).mockResolvedValueOnce([
      { ProveedorTenantId: BigInt(PROVEEDOR), Silenciado: true, TiposSilenciados: [] },
    ] as never);
    const { data } = await (await GET(getReq())).json();
    expect(data[0].seguimiento).toEqual({ silenciado: true, tiposSilenciados: [] });
    expect(vi.mocked(prisma.seguimientoProveedor.findMany).mock.calls[0][0]?.where).toEqual({
      TiendaTenantId: BigInt(TIENDA),
      ProveedorTenantId: { in: [BigInt(PROVEEDOR)] },
    });
  });

  it("un estado inválido responde 400", async () => {
    expect((await GET(getReq("?estado=XX"))).status).toBe(400);
  });

  it("sin proveedor local ni perfil devuelve null en esos campos", async () => {
    vi.mocked(prisma.proveedor.findMany).mockResolvedValue([]);
    vi.mocked(perfilPublicoProveedor).mockResolvedValue(null);
    const fila0 = (await (await GET(getReq())).json()).data[0];
    expect(fila0.proveedorLocal).toBeNull();
    expect(fila0.proveedor).toBeNull();
  });
});

describe("POST: solicitar ser cliente", () => {
  it("sin vínculo previo crea la fila PENDIENTE/SOLICITUD, resuelve el proveedor local y avisa al proveedor", async () => {
    const res = await POST(enviar("POST", cuerpoSolicitud()));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ vinculo: { id: 90, estado: "PENDIENTE" } });

    const { data } = vi.mocked(prisma.vinculoComercial.create).mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(data).toMatchObject({
      ProveedorTenantId: BigInt(PROVEEDOR),
      TiendaTenantId: BigInt(TIENDA),
      Estado: "PENDIENTE",
      Origen: "SOLICITUD",
      PersonaClienteId: null,
      SucursalEntregaId: 5n,
      MensajeSolicitud: "Hola, somos un almacén",
      MotivoEstado: null,
      UsuarioEstadoId: 11n,
    });
    expect(resolverProveedorLocal).toHaveBeenCalledWith(expect.anything(), {
      tiendaTenantId: BigInt(TIENDA),
      proveedorTenantId: BigInt(PROVEEDOR),
      eleccion: { crear: { mail: "ventas@norte.com" } },
    });
    expect(notificarAdministradores).toHaveBeenCalledWith(BigInt(PROVEEDOR), {
      tipo: "INFO",
      titulo: "Solicitud nueva",
      mensaje: "Don Pepe quiere ser tu cliente",
      accionUrl: "/portal-proveedor/vinculos",
      entidadTipo: "VinculoComercial",
      entidadId: "90",
    });
  });

  it.each(["RECHAZADO", "CANCELADO"])(
    "desde %s reutiliza la misma fila con un updateMany condicional por estado",
    async (estado) => {
      vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue({
        Id: 70n,
        Estado: estado,
      } as never);
      const res = await POST(enviar("POST", cuerpoSolicitud()));
      expect(res.status).toBe(201);
      expect((await res.json()).vinculo.id).toBe(70);
      expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
      const llamada = vi.mocked(prisma.vinculoComercial.updateMany).mock.calls[0][0];
      expect(llamada.where).toEqual({ Id: 70n, TiendaTenantId: BigInt(TIENDA), Estado: estado });
      expect(llamada.data).toMatchObject({
        Estado: "PENDIENTE",
        Origen: "SOLICITUD",
        PersonaClienteId: null,
        MotivoEstado: null,
      });
    },
  );

  it.each(["PENDIENTE", "APROBADO", "SUSPENDIDO", "BLOQUEADO"])(
    "R7: con el vínculo %s responde 409 y no escribe ni avisa",
    async (estado) => {
      vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue({
        Id: 70n,
        Estado: estado,
      } as never);
      const res = await POST(enviar("POST", cuerpoSolicitud()));
      expect(res.status).toBe(409);
      expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
      expect(prisma.vinculoComercial.updateMany).not.toHaveBeenCalled();
      expect(resolverProveedorLocal).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
    },
  );

  it("si otro cambio ganó la carrera (updateMany count 0) responde 409 y no avisa", async () => {
    vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue({
      Id: 70n,
      Estado: "RECHAZADO",
    } as never);
    vi.mocked(prisma.vinculoComercial.updateMany).mockResolvedValue({ count: 0 });
    expect((await POST(enviar("POST", cuerpoSolicitud()))).status).toBe(409);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("un P2002 del par (dos solicitudes simultáneas) responde 409", async () => {
    vi.mocked(prisma.vinculoComercial.create).mockRejectedValue(
      Object.assign(new Error("Unique"), { code: "P2002" }),
    );
    const res = await POST(enviar("POST", cuerpoSolicitud()));
    expect(res.status).toBe(409);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it.each([
    ["el placeholder de once ceros", "00000000000"],
    ["un CUIT inválido", "20-11111111-9"],
  ])("D14: la tienda con %s recibe 400 con el texto de Configuración", async (_c, cuit) => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ Cuit: cuit } as never);
    const res = await POST(enviar("POST", cuerpoSolicitud()));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(
      "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
    );
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
  });

  it("R8: una sucursal ajena o inactiva responde 400 y no escribe", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(0);
    const res = await POST(enviar("POST", cuerpoSolicitud({ sucursalEntregaId: 99 })));
    expect(res.status).toBe(400);
    expect(prisma.sucursal.count).toHaveBeenCalledWith({
      where: { Id: 99n, TenantId: BigInt(TIENDA), EstaEliminado: false, EstaActiva: true },
    });
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
  });

  it("un comercio que no es proveedor activo responde 404", async () => {
    vi.mocked(perfilPublicoProveedor).mockResolvedValue(null);
    expect((await POST(enviar("POST", cuerpoSolicitud({ proveedorTenantId: 8 })))).status).toBe(404);
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
  });

  it("no se puede solicitar a la propia tienda", async () => {
    const res = await POST(enviar("POST", cuerpoSolicitud({ proveedorTenantId: TIENDA })));
    expect(res.status).toBe(400);
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
  });

  it("un error del proveedor local (400/409) deshace la solicitud: no se avisa", async () => {
    vi.mocked(resolverProveedorLocal).mockRejectedValue(
      createError.validation("Completá el mail, la localidad y la condición IVA del proveedor"),
    );
    expect((await POST(enviar("POST", cuerpoSolicitud()))).status).toBe(400);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it.each([
    ["un campo de más (tenantId)", cuerpoSolicitud({ tenantId: 99 })],
    ["tiendaTenantId en el body", cuerpoSolicitud({ tiendaTenantId: 99 })],
    ["un mensaje de más de 500 caracteres", cuerpoSolicitud({ mensaje: "x".repeat(501) })],
    ["sin proveedor local", cuerpoSolicitud({ proveedorLocal: undefined })],
    ["un proveedor local con campos de más", cuerpoSolicitud({ proveedorLocal: { proveedorId: 4, crear: {} } })],
    ["sin sucursal", cuerpoSolicitud({ sucursalEntregaId: undefined })],
  ])("rechaza con 400 %s", async (_c, body) => {
    expect((await POST(enviar("POST", body))).status).toBe(400);
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
  });

  it("acepta un proveedor local existente por id", async () => {
    const res = await POST(enviar("POST", cuerpoSolicitud({ proveedorLocal: { proveedorId: 40 } })));
    expect(res.status).toBe(201);
    expect(resolverProveedorLocal).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eleccion: { proveedorId: 40 } }),
    );
  });

  it("un JSON roto responde 400", async () => {
    expect((await POST(enviar("POST", "{no es json"))).status).toBe(400);
  });
});

describe("PATCH", () => {
  const vinculo = (estado: string) =>
    vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue({
      Id: 55n,
      Estado: estado,
      ProveedorTenantId: BigInt(PROVEEDOR),
    } as never);

  describe("CANCELAR", () => {
    it.each(["PENDIENTE", "APROBADO", "SUSPENDIDO"])(
      "cancela un vínculo %s con motivo, de forma condicional, y avisa al proveedor",
      async (estado) => {
        vinculo(estado);
        const res = await PATCH(enviar("PATCH", { id: 55, accion: "CANCELAR", motivo: "Ya no compro" }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          vinculo: { id: 55, estado: "CANCELADO", motivoEstado: "Ya no compro" },
        });
        const llamada = vi.mocked(prisma.vinculoComercial.updateMany).mock.calls[0][0];
        expect(llamada.where).toEqual({ Id: 55n, TiendaTenantId: BigInt(TIENDA), Estado: estado });
        expect(llamada.data).toMatchObject({
          Estado: "CANCELADO",
          MotivoEstado: "Ya no compro",
          UsuarioEstadoId: 11n,
        });
        // El cliente del proveedor queda como está (Q3)
        expect(llamada.data).not.toHaveProperty("PersonaClienteId");
        expect(notificarAdministradores).toHaveBeenCalledWith(
          BigInt(PROVEEDOR),
          expect.objectContaining({
            mensaje: "Don Pepe canceló el vínculo",
            accionUrl: "/portal-proveedor/vinculos",
            entidadTipo: "VinculoComercial",
            entidadId: "55",
          }),
        );
      },
    );

    it("el motivo es opcional", async () => {
      vinculo("APROBADO");
      const res = await PATCH(enviar("PATCH", { id: 55, accion: "CANCELAR" }));
      expect((await res.json()).vinculo).toEqual({ id: 55, estado: "CANCELADO", motivoEstado: null });
    });

    it.each(["BLOQUEADO", "RECHAZADO", "CANCELADO"])(
      "R7: un vínculo %s no se cancela (409) y no avisa",
      async (estado) => {
        vinculo(estado);
        expect((await PATCH(enviar("PATCH", { id: 55, accion: "CANCELAR" }))).status).toBe(409);
        expect(prisma.vinculoComercial.updateMany).not.toHaveBeenCalled();
        expect(notificarAdministradores).not.toHaveBeenCalled();
      },
    );

    it("updateMany con count 0 (cambió en el medio) responde 409 y no avisa", async () => {
      vinculo("APROBADO");
      vi.mocked(prisma.vinculoComercial.updateMany).mockResolvedValue({ count: 0 });
      expect((await PATCH(enviar("PATCH", { id: 55, accion: "CANCELAR" }))).status).toBe(409);
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });
  });

  describe("CAMBIAR_SUCURSAL", () => {
    it("valida la sucursal propia y cambia solo la sucursal (el estado no cambia) sin avisar", async () => {
      vinculo("APROBADO");
      const res = await PATCH(enviar("PATCH", { id: 55, accion: "CAMBIAR_SUCURSAL", sucursalEntregaId: 6 }));
      expect(res.status).toBe(200);
      expect((await res.json()).vinculo).toEqual({ id: 55, estado: "APROBADO", sucursalEntregaId: 6 });
      expect(prisma.sucursal.count).toHaveBeenCalledWith({
        where: { Id: 6n, TenantId: BigInt(TIENDA), EstaEliminado: false, EstaActiva: true },
      });
      const llamada = vi.mocked(prisma.vinculoComercial.updateMany).mock.calls[0][0];
      expect(llamada.where).toEqual({ Id: 55n, TiendaTenantId: BigInt(TIENDA), Estado: "APROBADO" });
      expect(llamada.data).toEqual({ SucursalEntregaId: 6n });
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });

    it("R8: una sucursal ajena responde 400 y no modifica", async () => {
      vinculo("APROBADO");
      vi.mocked(prisma.sucursal.count).mockResolvedValue(0);
      const res = await PATCH(enviar("PATCH", { id: 55, accion: "CAMBIAR_SUCURSAL", sucursalEntregaId: 99 }));
      expect(res.status).toBe(400);
      expect(prisma.vinculoComercial.updateMany).not.toHaveBeenCalled();
    });

    it.each(["BLOQUEADO", "RECHAZADO", "CANCELADO"])(
      "R7: con el vínculo %s responde 409",
      async (estado) => {
        vinculo(estado);
        const res = await PATCH(enviar("PATCH", { id: 55, accion: "CAMBIAR_SUCURSAL", sucursalEntregaId: 6 }));
        expect(res.status).toBe(409);
        expect(prisma.vinculoComercial.updateMany).not.toHaveBeenCalled();
      },
    );
  });

  it("multi-tenant (R1): el vínculo se busca por TiendaTenantId de la sesión y uno ajeno da 404", async () => {
    vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue(null);
    const res = await PATCH(enviar("PATCH", { id: 55, accion: "CANCELAR" }));
    expect(res.status).toBe(404);
    expect(prisma.vinculoComercial.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 55n, TiendaTenantId: BigInt(TIENDA) } }),
    );
    expect(prisma.vinculoComercial.updateMany).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it.each([
    ["una acción que no es de la tienda", { id: 55, accion: "APROBAR" }],
    ["un campo de más", { id: 55, accion: "CANCELAR", tenantId: 1 }],
    ["CAMBIAR_SUCURSAL sin sucursal", { id: 55, accion: "CAMBIAR_SUCURSAL" }],
    ["sin id", { accion: "CANCELAR" }],
    ["un motivo de más de 500 caracteres", { id: 55, accion: "CANCELAR", motivo: "x".repeat(501) }],
  ])("rechaza con 400 %s", async (_c, body) => {
    expect((await PATCH(enviar("PATCH", body))).status).toBe(400);
    expect(prisma.vinculoComercial.findFirst).not.toHaveBeenCalled();
  });
});
