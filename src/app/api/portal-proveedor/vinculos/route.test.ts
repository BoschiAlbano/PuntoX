/**
 * Vínculos del proveedor (SPEC-PROV-003, T05): GET paginado y detalle, PATCH de estados.
 * Mocks: getAuthContext (respeta `tipoComercio`), prisma y los servicios de T04; handleError real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { assertClienteDelTenant, assertReferenciasDelTenant } from "@/lib/tenant/pertenencia";
import { crearClienteDesdeTienda } from "@/lib/vinculos/clienteDesdeTienda";
import { datosTienda, nombrePublicoProveedor } from "@/lib/vinculos/perfiles";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    vinculoComercial: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    seguimientoProveedor: { createMany: vi.fn() },
    persona: { findMany: vi.fn(), findFirst: vi.fn() },
    persona_Cliente: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/tenant/pertenencia", () => ({
  assertClienteDelTenant: vi.fn(),
  assertReferenciasDelTenant: vi.fn(),
}));
vi.mock("@/lib/vinculos/clienteDesdeTienda", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/vinculos/clienteDesdeTienda")>()),
  crearClienteDesdeTienda: vi.fn(),
}));
vi.mock("@/lib/vinculos/perfiles", () => ({
  datosTienda: vi.fn(),
  nombrePublicoProveedor: vi.fn(),
}));

const db = prisma as unknown as {
  vinculoComercial: Record<"count" | "findMany" | "findFirst" | "findUnique" | "updateMany", ReturnType<typeof vi.fn>>;
  persona: Record<"findMany" | "findFirst", ReturnType<typeof vi.fn>>;
  persona_Cliente: Record<"findUnique" | "update", ReturnType<typeof vi.fn>>;
  $transaction: ReturnType<typeof vi.fn>;
};

const TENANT = 7;
const TIENDA = 40n;

/** Sesión del mock: devuelve el contexto y respeta el tipo de comercio pedido. */
function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { tipoComercio?: TipoComercio }) => {
    if (opciones?.tipoComercio && opciones.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: TENANT, usuarioId: 3, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

const DATOS_TIENDA = {
  tenantId: 40,
  razonSocial: "Almacén Don Pepe SRL",
  nombreFantasia: "Don Pepe",
  cuit: "30712345671",
  direccion: "San Martín 100",
  localidad: "Rosario",
  condicionIva: "Responsable Inscripto",
  telefono: "341555",
  email: "pepe@almacen.com",
  sucursalEntrega: { id: 5, nombre: "Casa Central", direccion: "Calle 1" },
};

const vinculoFila = (extra: Record<string, unknown> = {}) => ({
  Id: 11n,
  TiendaTenantId: TIENDA,
  SucursalEntregaId: 5n,
  PersonaClienteId: null,
  Estado: "PENDIENTE",
  Origen: "SOLICITUD",
  MensajeSolicitud: "Hola",
  MotivoEstado: null,
  FechaSolicitud: new Date("2026-12-01T10:00:00Z"),
  FechaEstado: new Date("2026-12-01T10:00:00Z"),
  ...extra,
});

const get = (qs = "") => new NextRequest(`http://localhost/api/portal-proveedor/vinculos${qs}`);
const patch = (body: unknown) =>
  new NextRequest("http://localhost/api/portal-proveedor/vinculos", {
    method: "PATCH",
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(datosTienda).mockResolvedValue(DATOS_TIENDA);
  vi.mocked(nombrePublicoProveedor).mockResolvedValue({ nombre: "Distribuidora Norte", logo: null });
  vi.mocked(notificarAdministradores).mockResolvedValue(undefined);
  vi.mocked(assertClienteDelTenant).mockResolvedValue(undefined);
  vi.mocked(assertReferenciasDelTenant).mockResolvedValue(undefined);
  db.vinculoComercial.updateMany.mockResolvedValue({ count: 1 });
});

describe("permisos y tipo de comercio", () => {
  it("GET pide vinculos:get y tipoComercio PROVEEDOR", async () => {
    db.vinculoComercial.count.mockResolvedValue(0);
    db.vinculoComercial.findMany.mockResolvedValue([]);
    await GET(get());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.VINCULOS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("PATCH pide vinculos:set y tipoComercio PROVEEDOR", async () => {
    await PATCH(patch({ id: 1, accion: "REACTIVAR" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.VINCULOS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("una tienda recibe 403 en GET y PATCH, sin tocar la base", async () => {
    sesion("TIENDA");
    expect((await GET(get())).status).toBe(403);
    expect((await PATCH(patch({ id: 1, accion: "REACTIVAR" }))).status).toBe(403);
    expect(db.vinculoComercial.findMany).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("sin permiso responde 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    expect((await GET(get())).status).toBe(403);
  });
});

describe("GET /api/portal-proveedor/vinculos", () => {
  it("lista filtrando por el tenant de la sesión, con tienda y cliente asociado", async () => {
    db.vinculoComercial.count.mockResolvedValue(1);
    db.vinculoComercial.findMany.mockResolvedValue([vinculoFila({ Estado: "APROBADO", PersonaClienteId: 90n })]);
    db.persona.findMany.mockResolvedValue([{ Id: 90n, Nombre: "Almacén Don Pepe SRL", Apellido: "-" }]);

    const res = await GET(get("?estado=APROBADO,SUSPENDIDO,BLOQUEADO&limit=10"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.vinculoComercial.findMany.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: 7n,
      Estado: { in: ["APROBADO", "SUSPENDIDO", "BLOQUEADO"] },
    });
    // el cliente se busca solo dentro del tenant de la sesión
    expect(db.persona.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n });
    expect(json.pagination).toMatchObject({ total: 1, page: 1, limit: 10 });
    expect(json.data).toEqual([
      {
        id: 11,
        estado: "APROBADO",
        origen: "SOLICITUD",
        mensajeSolicitud: "Hola",
        motivoEstado: null,
        fechaSolicitud: "2026-12-01T10:00:00.000Z",
        fechaEstado: "2026-12-01T10:00:00.000Z",
        tienda: {
          nombre: "Don Pepe",
          razonSocial: "Almacén Don Pepe SRL",
          cuit: "30712345671",
          localidad: "Rosario",
          sucursalEntrega: { id: 5, nombre: "Casa Central", direccion: "Calle 1" },
        },
        cliente: { id: 90, nombre: "Almacén Don Pepe SRL" },
      },
    ]);
    // de la tienda no sale nada fuera de ese subconjunto (D10, R9)
    expect(JSON.stringify(json)).not.toContain("pepe@almacen.com");
  });

  it("sin cliente asociado devuelve cliente null y no consulta personas", async () => {
    db.vinculoComercial.count.mockResolvedValue(1);
    db.vinculoComercial.findMany.mockResolvedValue([vinculoFila()]);
    const json = await (await GET(get("?estado=PENDIENTE"))).json();
    expect(json.data[0].cliente).toBeNull();
    expect(db.persona.findMany).not.toHaveBeenCalled();
  });

  it("q busca por razón social, fantasía o CUIT dentro de las tiendas vinculadas", async () => {
    db.vinculoComercial.count.mockResolvedValue(0);
    db.vinculoComercial.findMany.mockResolvedValue([]);
    await GET(get("?q=30-71234"));
    const where = db.vinculoComercial.findMany.mock.calls[0][0].where;
    expect(where.ProveedorTenantId).toBe(7n);
    const filtro = where.TiendaTenant.Configuraciones.some;
    expect(filtro.EstaEliminado).toBe(false);
    expect(filtro.OR).toEqual(
      expect.arrayContaining([
        { RazonSocial: { contains: "30-71234", mode: "insensitive" } },
        { NombreFantasia: { contains: "30-71234", mode: "insensitive" } },
        { Cuit: { contains: "30-71234" } },
        { Cuit: { contains: "3071234" } },
      ]),
    );
  });

  it("un estado inexistente responde 400", async () => {
    const res = await GET(get("?estado=INVENTADO"));
    expect(res.status).toBe(400);
    expect(db.vinculoComercial.findMany).not.toHaveBeenCalled();
  });

  it("?Id= devuelve la tienda completa y los clientes sugeridos por CUIT sin vínculo", async () => {
    db.vinculoComercial.findFirst.mockResolvedValue(vinculoFila());
    db.persona.findMany.mockResolvedValue([
      { Id: 77n, Nombre: "Pepe", Apellido: "Gómez", Mail: "pepe@cliente.com" },
    ]);

    const res = await GET(get("?Id=11"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({ Id: 11n, ProveedorTenantId: 7n });
    expect(datosTienda).toHaveBeenCalledWith(prisma, TIENDA, 5n);
    // sugeridos: mismo CUIT normalizado, del tenant de la sesión y sin vínculo
    expect(db.persona.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 7n,
      EstaEliminado: false,
      Dni: "30712345671",
      Persona_Cliente: { is: { Vinculo: { is: null } } },
    });
    expect(json.tienda).toMatchObject({ nombre: "Don Pepe", cuit: "30712345671", email: "pepe@almacen.com" });
    expect(json.clientesSugeridos).toEqual([{ id: 77, nombre: "Pepe Gómez", mail: "pepe@cliente.com" }]);
    expect(json.cliente).toBeNull();
  });

  it("?Id= de un vínculo de otro proveedor responde 404", async () => {
    db.vinculoComercial.findFirst.mockResolvedValue(null);
    const res = await GET(get("?Id=999"));
    expect(res.status).toBe(404);
    expect(datosTienda).not.toHaveBeenCalled();
  });

  it("?Id= con una tienda sin CUIT válido no sugiere clientes", async () => {
    db.vinculoComercial.findFirst.mockResolvedValue(vinculoFila());
    vi.mocked(datosTienda).mockResolvedValue({ ...DATOS_TIENDA, cuit: "00000000000" });
    const json = await (await GET(get("?Id=11"))).json();
    expect(json.clientesSugeridos).toEqual([]);
    expect(db.persona.findMany).not.toHaveBeenCalled();
  });

  it("?Id= inválido responde 400", async () => {
    expect((await GET(get("?Id=abc"))).status).toBe(400);
  });
});

describe("PATCH /api/portal-proveedor/vinculos", () => {
  it("rechaza un body con campos de más (tenant) o una acción inválida", async () => {
    expect((await PATCH(patch({ id: 1, accion: "REACTIVAR", tenantId: 99 }))).status).toBe(400);
    expect((await PATCH(patch({ id: 1, accion: "CANCELAR" }))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("un vínculo de otro proveedor responde 404 y no cambia nada", async () => {
    db.vinculoComercial.findFirst.mockResolvedValue(null);
    const res = await PATCH(patch({ id: 11, accion: "RECHAZAR" }));
    expect(res.status).toBe(404);
    expect(db.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({ Id: 11n, ProveedorTenantId: 7n });
    expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  describe("APROBAR", () => {
    const pendiente = { Id: 11n, Estado: "PENDIENTE", TiendaTenantId: TIENDA, PersonaClienteId: null };

    beforeEach(() => db.vinculoComercial.findFirst.mockResolvedValue(pendiente));

    it("asociando un cliente existente: actualización condicional, aviso a la tienda", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "Almacén", Apellido: "Pepe" });
      db.vinculoComercial.findUnique.mockResolvedValue(null);

      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 90 } }));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(assertClienteDelTenant).toHaveBeenCalledWith(7, 90n, prisma);
      expect(db.vinculoComercial.updateMany).toHaveBeenCalledWith({
        where: { Id: 11n, ProveedorTenantId: 7n, Estado: "PENDIENTE" },
        data: expect.objectContaining({
          Estado: "APROBADO",
          PersonaClienteId: 90n,
          MotivoEstado: null,
          UsuarioEstadoId: 3n,
        }),
      });
      expect(json).toMatchObject({
        id: 11,
        estado: "APROBADO",
        motivoEstado: null,
        cliente: { id: 90, nombre: "Almacén Pepe" },
        clienteCreado: false,
      });
      expect(notificarAdministradores).toHaveBeenCalledWith(
        TIENDA,
        expect.objectContaining({
          tipo: "SUCCESS",
          mensaje: "Distribuidora Norte aprobó tu solicitud",
          accionUrl: "/compras/marketplace/proveedores",
          entidadTipo: "VinculoComercial",
          entidadId: "11",
        }),
      );
    });

    it("PROV-012: crea el seguimiento de la tienda sin pisar el que hubiera", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "Almacén", Apellido: "Pepe" });
      const aprobar = () => PATCH(patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 90 } }));

      expect((await aprobar()).status).toBe(200);
      expect(prisma.seguimientoProveedor.createMany).toHaveBeenCalledExactlyOnceWith({
        data: [{ ProveedorTenantId: 7n, TiendaTenantId: TIENDA }],
        skipDuplicates: true,
      });

      // Si la aprobación no se concreta, no se crea
      vi.mocked(prisma.seguimientoProveedor.createMany).mockClear();
      db.vinculoComercial.updateMany.mockResolvedValue({ count: 0 });
      expect((await aprobar()).status).toBe(409);
      expect(prisma.seguimientoProveedor.createMany).not.toHaveBeenCalled();
    });

    it("sin cliente responde 400", async () => {
      const res = await PATCH(patch({ id: 11, accion: "APROBAR" }));
      expect(res.status).toBe(400);
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
    });

    it("el cliente de otro comercio responde 400 (R8)", async () => {
      vi.mocked(assertClienteDelTenant).mockRejectedValue(createError.validation("El cliente elegido no existe"));
      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 555 } }));
      expect(res.status).toBe(400);
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
    });

    it("no se puede asociar el Consumidor Final", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 2n, Nombre: "Consumidor", Apellido: "Final" });
      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 2 } }));
      expect(res.status).toBe(400);
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
    });

    it("R3: un cliente que ya tiene otro vínculo responde 409", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "A", Apellido: "B" });
      db.vinculoComercial.findUnique.mockResolvedValue({ Id: 12n });

      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 90 } }));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.message).toBe("Ese cliente ya está vinculado con otra tienda");
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });

    it("R3 por carrera: P2002 en PersonaClienteId responde 409 con el mismo mensaje", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "A", Apellido: "B" });
      db.vinculoComercial.findUnique.mockResolvedValue(null);
      db.vinculoComercial.updateMany.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));

      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 90 } }));
      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toBe("Ese cliente ya está vinculado con otra tienda");
    });

    it("con condiciones sobre un cliente existente: actualiza Persona_Cliente con las reglas de CTA-001", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "A", Apellido: "B" });
      db.vinculoComercial.findUnique.mockResolvedValue(null);
      db.persona_Cliente.findUnique.mockResolvedValue({ ActivarCtaCte: false });

      const res = await PATCH(
        patch({
          id: 11,
          accion: "APROBAR",
          cliente: { personaClienteId: 90 },
          condiciones: { listaPrecioId: 4, activarCtaCte: true, tieneLimiteCompra: true, montoMaximoCtaCte: 500000, diasPlazoPago: 30 },
        }),
      );

      expect(res.status).toBe(200);
      expect(assertReferenciasDelTenant).toHaveBeenCalledWith(7, { listaPrecioIds: ["4"] }, prisma);
      const data = db.persona_Cliente.update.mock.calls[0][0].data;
      expect(db.persona_Cliente.update.mock.calls[0][0].where).toEqual({ Id: 90n });
      expect(data).toMatchObject({
        ActivarCtaCte: true,
        DiasPlazoPago: 30,
        TieneLimiteCompra: true,
        ListaPrecio: { connect: { Id: 4n } },
      });
      expect(Number(data.MontoMaximoCtaCte)).toBe(500000);
    });

    it("plazo sin cuenta corriente responde 400 y no aprueba", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "A", Apellido: "B" });
      db.vinculoComercial.findUnique.mockResolvedValue(null);
      db.persona_Cliente.findUnique.mockResolvedValue({ ActivarCtaCte: false });

      const res = await PATCH(
        patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 90 }, condiciones: { diasPlazoPago: 15 } }),
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toBe("El plazo de pago requiere la cuenta corriente activada");
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
    });

    it("una lista de precios de otro comercio responde 400", async () => {
      db.persona.findFirst.mockResolvedValue({ Id: 90n, Nombre: "A", Apellido: "B" });
      db.vinculoComercial.findUnique.mockResolvedValue(null);
      db.persona_Cliente.findUnique.mockResolvedValue({ ActivarCtaCte: true });
      vi.mocked(assertReferenciasDelTenant).mockRejectedValue(createError.validation("Lista de precios no válida"));

      const res = await PATCH(
        patch({ id: 11, accion: "APROBAR", cliente: { personaClienteId: 90 }, condiciones: { listaPrecioId: 999 } }),
      );
      expect(res.status).toBe(400);
      expect(db.persona_Cliente.update).not.toHaveBeenCalled();
    });

    it("creando el cliente: usa clienteDesdeTienda con lo que completa el proveedor y las condiciones", async () => {
      vi.mocked(crearClienteDesdeTienda).mockResolvedValue({
        id: 123,
        nombre: "Almacén Don Pepe SRL",
        apellido: "-",
      } as never);

      const res = await PATCH(
        patch({
          id: 11,
          accion: "APROBAR",
          cliente: { crear: { mail: "pepe@x.com", localidadId: 3 } },
          condiciones: { listaPrecioId: 4, activarCtaCte: true, montoMaximoCtaCte: 500000 },
        }),
      );
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(crearClienteDesdeTienda).toHaveBeenCalledWith(prisma, {
        proveedorTenantId: 7,
        tiendaTenantId: TIENDA,
        completado: { mail: "pepe@x.com", localidadId: "3", condicionIvaId: undefined },
        condiciones: {
          listaPrecioId: "4",
          activarCtaCte: true,
          tieneLimiteCompra: undefined,
          montoMaximoCtaCte: 500000,
          diasPlazoPago: undefined,
        },
      });
      expect(db.vinculoComercial.updateMany.mock.calls[0][0].data).toMatchObject({
        Estado: "APROBADO",
        PersonaClienteId: 123n,
      });
      expect(json).toMatchObject({ cliente: { id: 123, nombre: "Almacén Don Pepe SRL" }, clienteCreado: true });
    });

    it("`crear: true` crea sin completar nada", async () => {
      vi.mocked(crearClienteDesdeTienda).mockResolvedValue({ id: 5, nombre: "T", apellido: "-" } as never);
      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { crear: true } }));
      expect(res.status).toBe(200);
      expect(vi.mocked(crearClienteDesdeTienda).mock.calls[0][1].completado).toEqual({
        mail: undefined,
        localidadId: undefined,
        condicionIvaId: undefined,
      });
    });

    it("D13: mail repetido al crear responde 409 y no aprueba", async () => {
      vi.mocked(crearClienteDesdeTienda).mockRejectedValue(
        createError.conflict("Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente"),
      );
      const res = await PATCH(patch({ id: 11, accion: "APROBAR", cliente: { crear: {} } }));
      expect(res.status).toBe(409);
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });
  });

  describe("transiciones y motivo", () => {
    const vinculoEn = (Estado: string) =>
      db.vinculoComercial.findFirst.mockResolvedValue({
        Id: 11n,
        Estado,
        TiendaTenantId: TIENDA,
        PersonaClienteId: 90n,
      });

    it("RECHAZAR: motivo opcional, queda guardado y se avisa a la tienda", async () => {
      vinculoEn("PENDIENTE");
      const res = await PATCH(patch({ id: 11, accion: "RECHAZAR", motivo: "  Fuera de zona " }));
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json).toMatchObject({ estado: "RECHAZADO", motivoEstado: "Fuera de zona" });
      expect(notificarAdministradores).toHaveBeenCalledWith(
        TIENDA,
        expect.objectContaining({
          tipo: "WARNING",
          mensaje: "Distribuidora Norte rechazó tu solicitud: Fuera de zona",
        }),
      );
    });

    it("RECHAZAR sin motivo también anda", async () => {
      vinculoEn("PENDIENTE");
      const res = await PATCH(patch({ id: 11, accion: "RECHAZAR" }));
      expect(res.status).toBe(200);
      expect(vi.mocked(notificarAdministradores).mock.calls[0][1].mensaje).toBe(
        "Distribuidora Norte rechazó tu solicitud",
      );
    });

    it.each(["SUSPENDER", "BLOQUEAR"])("%s sin motivo responde 400", async (accion) => {
      vinculoEn("APROBADO");
      const res = await PATCH(patch({ id: 11, accion }));
      expect(res.status).toBe(400);
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
    });

    it("SUSPENDER con motivo: queda SUSPENDIDO y la tienda ve el motivo", async () => {
      vinculoEn("APROBADO");
      const res = await PATCH(patch({ id: 11, accion: "SUSPENDER", motivo: "Deuda vencida" }));
      expect(res.status).toBe(200);
      expect(db.vinculoComercial.updateMany.mock.calls[0][0]).toMatchObject({
        where: { Estado: "APROBADO" },
        data: { Estado: "SUSPENDIDO", MotivoEstado: "Deuda vencida" },
      });
      expect(vi.mocked(notificarAdministradores).mock.calls[0][1]).toMatchObject({
        mensaje: "Distribuidora Norte suspendió el vínculo: Deuda vencida",
      });
    });

    it("BLOQUEAR con motivo: queda BLOQUEADO", async () => {
      vinculoEn("APROBADO");
      const res = await PATCH(patch({ id: 11, accion: "BLOQUEAR", motivo: "Fraude" }));
      expect((await res.json()).estado).toBe("BLOQUEADO");
      expect(vi.mocked(notificarAdministradores).mock.calls[0][1]).toMatchObject({
        tipo: "ERROR",
        mensaje: "Distribuidora Norte bloqueó el vínculo: Fraude",
      });
    });

    it.each(["SUSPENDIDO", "BLOQUEADO"])("REACTIVAR desde %s vuelve a APROBADO y limpia el motivo", async (estado) => {
      vinculoEn(estado);
      const res = await PATCH(patch({ id: 11, accion: "REACTIVAR", motivo: "ignorado" }));
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json).toMatchObject({ estado: "APROBADO", motivoEstado: null });
      expect(db.vinculoComercial.updateMany.mock.calls[0][0].data).toMatchObject({
        Estado: "APROBADO",
        MotivoEstado: null,
      });
      expect(vi.mocked(notificarAdministradores).mock.calls[0][1].mensaje).toBe(
        "Distribuidora Norte reactivó el vínculo",
      );
      // PROV-012 PD3: reactivar no vuelve a crear el seguimiento
      expect(prisma.seguimientoProveedor.createMany).not.toHaveBeenCalled();
    });

    it.each([
      ["RECHAZADO", "APROBAR"],
      ["APROBADO", "RECHAZAR"],
      ["PENDIENTE", "SUSPENDER"],
      ["SUSPENDIDO", "BLOQUEAR"],
      ["CANCELADO", "REACTIVAR"],
      ["APROBADO", "REACTIVAR"],
    ])("R7: %s no admite %s (409 con el estado actual)", async (estado, accion) => {
      vinculoEn(estado);
      const res = await PATCH(
        patch({ id: 11, accion, motivo: "x", cliente: { personaClienteId: 90 } }),
      );
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.error.details).toMatchObject({ estadoActual: estado, accion });
      expect(db.vinculoComercial.updateMany).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });

    it("PD1: si otro cambió el estado antes (updateMany count 0), responde 409 y no avisa", async () => {
      vinculoEn("APROBADO");
      db.vinculoComercial.updateMany.mockResolvedValue({ count: 0 });
      const res = await PATCH(patch({ id: 11, accion: "SUSPENDER", motivo: "Mora" }));
      expect(res.status).toBe(409);
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });

    it("el aviso a la tienda no frena la respuesta si falla", async () => {
      vinculoEn("APROBADO");
      vi.mocked(nombrePublicoProveedor).mockRejectedValue(new Error("base caída"));
      const res = await PATCH(patch({ id: 11, accion: "SUSPENDER", motivo: "Mora" }));
      expect(res.status).toBe(200);
    });
  });
});
