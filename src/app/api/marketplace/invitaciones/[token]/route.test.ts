/**
 * Tests de GET/POST /api/marketplace/invitaciones/[token] (SPEC-PROV-003, D4, D7,
 * D11, D14, D16, PD2, R5, R8, R9).
 * getAuthContext, Prisma, las notificaciones y los lectores/servicios de
 * vinculos se mockean; estados, invitacion, cuitTienda, pertenencia y
 * handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import {
  resolverProveedorLocal,
  sugerirProveedoresLocales,
} from "@/lib/vinculos/proveedorLocal";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const db = {
    invitacionVinculo: { findUnique: vi.fn(), updateMany: vi.fn() },
    vinculoComercial: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    seguimientoProveedor: { createMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    sucursal: { count: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(db));
  return { default: db };
});
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/vinculos/perfiles", () => ({ perfilPublicoProveedor: vi.fn() }));
vi.mock("@/lib/vinculos/proveedorLocal", () => ({
  resolverProveedorLocal: vi.fn(),
  sugerirProveedoresLocales: vi.fn(),
}));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const TIENDA = 3;
const PROVEEDOR = 7;
const CUIT_TIENDA = "20-11111111-2";
const CUIT_PROVEEDOR = "30-71234567-1";
const MENSAJE_INVALIDA = "La invitación venció o ya se usó. Pedile una nueva a tu proveedor";

const URL = `http://localhost:3000/api/marketplace/invitaciones/${TOKEN}`;
const params = (token = TOKEN) => ({ params: Promise.resolve({ token }) });
const getReq = (token = TOKEN) => GET(new NextRequest(URL), params(token));
const aceptar = (body: unknown, token = TOKEN) =>
  POST(
    new NextRequest(URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    params(token),
  );

const cuerpo = (extra: Record<string, unknown> = {}) => ({
  sucursalEntregaId: 5,
  proveedorLocal: { proveedorId: 40 },
  ...extra,
});

const perfil = {
  tenantId: PROVEEDOR,
  razonSocial: "Distribuidora Norte SRL",
  nombreFantasia: "Norte",
  logo: null,
  localidad: "Rosario",
  descripcion: "Mayorista",
};

const enElFuturo = () => new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

/** Invitación del proveedor 7 para un cliente suyo con `dni`. */
const invitacion = (extra: Record<string, unknown> = {}, dni = "20111111112") => ({
  Id: 8n,
  ProveedorTenantId: BigInt(PROVEEDOR),
  PersonaClienteId: 21n,
  UsadaEn: null,
  Revocada: false,
  VenceEn: enElFuturo(),
  PersonaCliente: { Persona: { Dni: dni } },
  ...extra,
});

const conVinculo = (estado: string | null, id = 70n) =>
  vi
    .mocked(prisma.vinculoComercial.findUnique)
    .mockResolvedValue((estado ? { Id: id, Estado: estado } : null) as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TIENDA,
    usuarioId: 11,
    tipoComercio: "TIENDA",
  } as never);
  vi.mocked(prisma.configuracion.findFirst).mockImplementation((async (args: {
    where: { TenantId: bigint };
  }) =>
    args.where.TenantId === BigInt(TIENDA)
      ? { Cuit: CUIT_TIENDA, RazonSocial: "Almacén Don Pepe SRL", NombreFantasia: "Don Pepe" }
      : { Cuit: CUIT_PROVEEDOR }) as never);
  vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
  vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion() as never);
  vi.mocked(prisma.invitacionVinculo.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.vinculoComercial.create).mockResolvedValue({ Id: 90n } as never);
  vi.mocked(prisma.vinculoComercial.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(perfilPublicoProveedor).mockResolvedValue(perfil);
  vi.mocked(sugerirProveedoresLocales).mockResolvedValue([]);
  vi.mocked(resolverProveedorLocal).mockResolvedValue({ proveedorId: 40, origen: "ASOCIADO" });
  vi.mocked(notificarAdministradores).mockResolvedValue(undefined);
});

describe("acceso", () => {
  it.each([
    ["GET", () => getReq(), "marketplace:get"],
    ["POST", () => aceptar(cuerpo()), "marketplace:set"],
  ])("%s pide %s y el tipo TIENDA", async (_m, llamar, permiso) => {
    await llamar();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: permiso, tipoComercio: "TIENDA" }),
    );
  });

  it("un proveedor que abre la invitación recibe el 403 'Esta función es solo para tiendas'", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );
    for (const res of [await getReq(), await aceptar(cuerpo())]) {
      expect(res.status).toBe(403);
      expect((await res.json()).error.message).toBe("Esta función es solo para tiendas");
    }
    expect(prisma.invitacionVinculo.findUnique).not.toHaveBeenCalled();
  });
});

describe("GET", () => {
  it("una invitación vigente devuelve el perfil del proveedor, el vencimiento y las sugerencias", async () => {
    const venceEn = enElFuturo();
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion({ VenceEn: venceEn }) as never);
    const sugeridos = [
      { id: 40, razonSocial: "Norte", cuit: "30712345671", mail: "a@b.com", proveedorTenantId: null },
    ];
    vi.mocked(sugerirProveedoresLocales).mockResolvedValue(sugeridos);

    const res = await getReq();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      valida: true,
      proveedor: perfil,
      venceEn: venceEn.toISOString(),
      vinculo: null,
      proveedoresLocalesSugeridos: sugeridos,
    });
    expect(sugerirProveedoresLocales).toHaveBeenCalledWith(
      prisma,
      TIENDA,
      CUIT_PROVEEDOR,
      BigInt(PROVEEDOR),
    );
  });

  it("R9: nunca devuelve datos del cliente invitado (ni su Dni ni su id) ni lo pide a la base", async () => {
    const json = await (await getReq()).json();
    expect(Object.keys(json).sort()).toEqual([
      "proveedor",
      "proveedoresLocalesSugeridos",
      "valida",
      "vinculo",
      "venceEn",
    ].sort());
    const texto = JSON.stringify(json);
    expect(texto).not.toContain("20111111112");
    expect(texto).not.toContain("PersonaCliente");
    const { select } = vi.mocked(prisma.invitacionVinculo.findUnique).mock.calls[0][0] as {
      select: Record<string, unknown>;
    };
    expect(Object.keys(select).sort()).toEqual(["ProveedorTenantId", "Revocada", "UsadaEn", "VenceEn"]);
  });

  it("incluye el estado del vínculo actual del par de la sesión", async () => {
    conVinculo("PENDIENTE");
    const cuerpoRes = await (await getReq()).json();
    expect(cuerpoRes.vinculo).toEqual({ estado: "PENDIENTE" });
    expect(prisma.vinculoComercial.findUnique).toHaveBeenCalledWith({
      where: {
        ProveedorTenantId_TiendaTenantId: {
          ProveedorTenantId: BigInt(PROVEEDOR),
          TiendaTenantId: BigInt(TIENDA),
        },
      },
      select: { Estado: true },
    });
  });

  it.each([
    ["no existe", null],
    ["está usada", invitacion({ UsadaEn: new Date() })],
    ["está revocada", invitacion({ Revocada: true })],
    ["venció", invitacion({ VenceEn: new Date(Date.now() - 1000) })],
  ])("si %s responde 200 { valida: false, mensaje } con el texto de R5", async (_c, fila) => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(fila as never);
    const res = await getReq();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ valida: false, mensaje: MENSAJE_INVALIDA });
    expect(perfilPublicoProveedor).not.toHaveBeenCalled();
  });

  it("si el proveedor ya no es un comercio activo responde valida: false", async () => {
    vi.mocked(perfilPublicoProveedor).mockResolvedValue(null);
    expect(await (await getReq()).json()).toEqual({ valida: false, mensaje: MENSAJE_INVALIDA });
  });

  it("un token enorme responde valida: false sin tocar la base", async () => {
    expect(await (await getReq("x".repeat(200))).json()).toEqual({
      valida: false,
      mensaje: MENSAJE_INVALIDA,
    });
    expect(prisma.invitacionVinculo.findUnique).not.toHaveBeenCalled();
  });
});

describe("POST: aceptar", () => {
  it("D4: CUIT coincidente y sin vínculo previo → APROBADO asociado al cliente, origen INVITACION", async () => {
    const res = await aceptar(cuerpo());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ vinculo: { id: 90, estado: "APROBADO" } });

    const { data } = vi.mocked(prisma.vinculoComercial.create).mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(data).toMatchObject({
      ProveedorTenantId: BigInt(PROVEEDOR),
      TiendaTenantId: BigInt(TIENDA),
      Estado: "APROBADO",
      Origen: "INVITACION",
      PersonaClienteId: 21n,
      SucursalEntregaId: 5n,
      MotivoEstado: null,
      UsuarioEstadoId: 11n,
    });
    // La invitación se usa con el updateMany condicional de R5 y guarda el vínculo
    const uso = vi.mocked(prisma.invitacionVinculo.updateMany).mock.calls[0][0];
    expect(uso.where).toMatchObject({ Id: 8n, UsadaEn: null, Revocada: false, VenceEn: { gt: expect.any(Date) } });
    expect(uso.data).toMatchObject({ UsadaEn: expect.any(Date), TiendaTenantId: BigInt(TIENDA) });
    expect(vi.mocked(prisma.invitacionVinculo.updateMany).mock.calls[1][0]).toEqual({
      where: { Id: 8n },
      data: { VinculoId: 90n },
    });
    expect(resolverProveedorLocal).toHaveBeenCalledWith(expect.anything(), {
      tiendaTenantId: BigInt(TIENDA),
      proveedorTenantId: BigInt(PROVEEDOR),
      eleccion: { proveedorId: 40 },
    });
    expect(notificarAdministradores).toHaveBeenCalledWith(BigInt(PROVEEDOR), {
      tipo: "SUCCESS",
      titulo: "Invitación aceptada",
      mensaje: "Don Pepe aceptó tu invitación",
      accionUrl: "/portal-proveedor/vinculos",
      entidadTipo: "VinculoComercial",
      entidadId: "90",
    });
  });

  it("PROV-012: al quedar APROBADO crea el seguimiento sin pisar el que hubiera; PENDIENTE no", async () => {
    await aceptar(cuerpo());
    expect(prisma.seguimientoProveedor.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [{ ProveedorTenantId: BigInt(PROVEEDOR), TiendaTenantId: BigInt(TIENDA) }],
      skipDuplicates: true,
    });

    vi.mocked(prisma.seguimientoProveedor.createMany).mockClear();
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion({}, "30712345671") as never);
    expect((await (await aceptar(cuerpo())).json()).vinculo.estado).toBe("PENDIENTE");
    expect(prisma.seguimientoProveedor.createMany).not.toHaveBeenCalled();
  });

  it("D4: CUIT con guiones también coincide (R6)", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion({}, "20-11111111-2") as never);
    expect((await (await aceptar(cuerpo())).json()).vinculo.estado).toBe("APROBADO");
  });

  it("D4: CUIT distinto → PENDIENTE sin cliente, origen INVITACION, y el aviso pide revisarla", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion({}, "30712345671") as never);
    const res = await aceptar(cuerpo());
    expect(await res.json()).toEqual({ vinculo: { id: 90, estado: "PENDIENTE" } });
    const { data } = vi.mocked(prisma.vinculoComercial.create).mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(data).toMatchObject({ Estado: "PENDIENTE", Origen: "INVITACION", PersonaClienteId: null });
    // La invitación queda usada igual (D4)
    expect(prisma.invitacionVinculo.updateMany).toHaveBeenCalledTimes(2);
    expect(notificarAdministradores).toHaveBeenCalledWith(
      BigInt(PROVEEDOR),
      expect.objectContaining({
        tipo: "WARNING",
        mensaje: "Don Pepe aceptó tu invitación con otro CUIT: revisala",
      }),
    );
  });

  it("D4: si el cliente invitado tiene un DNI (no es CUIT) queda PENDIENTE", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion({}, "12345678") as never);
    expect((await (await aceptar(cuerpo())).json()).vinculo.estado).toBe("PENDIENTE");
  });

  it.each(["APROBADO", "SUSPENDIDO", "BLOQUEADO"])(
    "D16: con el par %s responde 409 y la invitación NO se usa",
    async (estado) => {
      conVinculo(estado);
      const res = await aceptar(cuerpo());
      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toBe("Ya estás vinculado con este proveedor");
      expect(prisma.invitacionVinculo.updateMany).not.toHaveBeenCalled();
      expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
      expect(resolverProveedorLocal).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
    },
  );

  it("D16: con el par PENDIENTE (solicitud) la invitación lo resuelve y conserva el mensaje", async () => {
    conVinculo("PENDIENTE");
    const res = await aceptar(cuerpo());
    expect((await res.json()).vinculo).toEqual({ id: 70, estado: "APROBADO" });
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
    const llamada = vi.mocked(prisma.vinculoComercial.updateMany).mock.calls[0][0];
    expect(llamada.where).toEqual({ Id: 70n, TiendaTenantId: BigInt(TIENDA), Estado: "PENDIENTE" });
    expect(llamada.data).toMatchObject({ Estado: "APROBADO", Origen: "INVITACION", PersonaClienteId: 21n });
    expect(llamada.data).not.toHaveProperty("MensajeSolicitud");
  });

  it.each(["RECHAZADO", "CANCELADO"])(
    "D16: con el par %s reutiliza la fila y la reinicia",
    async (estado) => {
      conVinculo(estado);
      const res = await aceptar(cuerpo());
      expect((await res.json()).vinculo.id).toBe(70);
      expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
      const llamada = vi.mocked(prisma.vinculoComercial.updateMany).mock.calls[0][0];
      expect(llamada.where).toEqual({ Id: 70n, TiendaTenantId: BigInt(TIENDA), Estado: estado });
      expect(llamada.data).toMatchObject({ Estado: "APROBADO", MensajeSolicitud: null });
    },
  );

  it("R3: si el cliente invitado ya tiene otro vínculo responde 409", async () => {
    vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue({ Id: 99n } as never);
    const res = await aceptar(cuerpo());
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("Ese cliente ya está vinculado con otra tienda");
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.vinculoComercial.findFirst).mock.calls[0][0]).toMatchObject({
      where: { PersonaClienteId: 21n },
    });
  });

  it("R3: el vínculo del propio par no cuenta como 'otro' al reutilizar la fila", async () => {
    conVinculo("CANCELADO");
    await aceptar(cuerpo());
    expect(vi.mocked(prisma.vinculoComercial.findFirst).mock.calls[0][0]).toMatchObject({
      where: { PersonaClienteId: 21n, NOT: { Id: 70n } },
    });
  });

  it("R3: con CUIT distinto (PENDIENTE) no se revisa el cliente porque no se asocia", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion({}, "30712345671") as never);
    await aceptar(cuerpo());
    expect(prisma.vinculoComercial.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ["no existe", null],
    ["está usada", invitacion({ UsadaEn: new Date() })],
    ["está revocada", invitacion({ Revocada: true })],
    ["venció", invitacion({ VenceEn: new Date(Date.now() - 1000) })],
  ])("R5: si la invitación %s responde 400 con el texto y no crea nada", async (_c, fila) => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(fila as never);
    const res = await aceptar(cuerpo());
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(MENSAJE_INVALIDA);
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("PD2: si el updateMany de la invitación no actualiza (carrera) responde 400 y no crea nada", async () => {
    vi.mocked(prisma.invitacionVinculo.updateMany).mockResolvedValue({ count: 0 });
    const res = await aceptar(cuerpo());
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(MENSAJE_INVALIDA);
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
    expect(resolverProveedorLocal).not.toHaveBeenCalled();
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("concurrencia: dos aceptaciones simultáneas de la misma invitación crean un solo vínculo", async () => {
    vi.mocked(prisma.invitacionVinculo.updateMany)
      .mockResolvedValueOnce({ count: 1 }) // la primera la usa
      .mockResolvedValueOnce({ count: 0 }) // la segunda ya la encuentra usada
      .mockResolvedValue({ count: 1 }); // el guardado de VinculoId de la ganadora

    const [a, b] = await Promise.all([aceptar(cuerpo()), aceptar(cuerpo())]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    expect(prisma.vinculoComercial.create).toHaveBeenCalledTimes(1);
    expect(resolverProveedorLocal).toHaveBeenCalledTimes(1);
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    const perdedora = a.status === 400 ? a : b;
    expect((await perdedora.json()).error.message).toBe(MENSAJE_INVALIDA);
  });

  it("un P2002 (par o cliente ya vinculado en otra transacción) responde 409", async () => {
    vi.mocked(prisma.vinculoComercial.create).mockRejectedValue(
      Object.assign(new Error("Unique"), { code: "P2002" }),
    );
    expect((await aceptar(cuerpo())).status).toBe(409);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("updateMany del vínculo con count 0 (cambió en el medio) responde 409", async () => {
    conVinculo("RECHAZADO");
    vi.mocked(prisma.vinculoComercial.updateMany).mockResolvedValue({ count: 0 });
    expect((await aceptar(cuerpo())).status).toBe(409);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("la invitación de un proveedor que es la propia tienda se rechaza (400)", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(
      invitacion({ ProveedorTenantId: BigInt(TIENDA) }) as never,
    );
    expect((await aceptar(cuerpo())).status).toBe(400);
    expect(prisma.invitacionVinculo.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["el placeholder de once ceros", "00000000000"],
    ["un CUIT inválido", "20-11111111-9"],
  ])("D14: la tienda con %s recibe 400 y no se lee la invitación", async (_c, cuit) => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ Cuit: cuit } as never);
    const res = await aceptar(cuerpo());
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(
      "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores",
    );
    expect(prisma.invitacionVinculo.findUnique).not.toHaveBeenCalled();
  });

  it("R8: una sucursal ajena responde 400 y la invitación no se usa", async () => {
    vi.mocked(prisma.sucursal.count).mockResolvedValue(0);
    const res = await aceptar(cuerpo({ sucursalEntregaId: 99 }));
    expect(res.status).toBe(400);
    expect(prisma.sucursal.count).toHaveBeenCalledWith({
      where: { Id: 99n, TenantId: BigInt(TIENDA), EstaEliminado: false, EstaActiva: true },
    });
    expect(prisma.invitacionVinculo.updateMany).not.toHaveBeenCalled();
  });

  it("un error del proveedor local responde su código y no avisa", async () => {
    vi.mocked(resolverProveedorLocal).mockRejectedValue(createError.conflict("Ya está asociado"));
    expect((await aceptar(cuerpo())).status).toBe(409);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it("R1/R2: el tenant de la tienda sale de la sesión y el body no puede traer otro", async () => {
    expect((await aceptar(cuerpo({ tiendaTenantId: 99 }))).status).toBe(400);
    expect((await aceptar(cuerpo({ tenantId: 99 }))).status).toBe(400);
    expect(prisma.vinculoComercial.create).not.toHaveBeenCalled();
  });

  it.each([
    ["sin proveedor local", cuerpo({ proveedorLocal: undefined })],
    ["sin sucursal", cuerpo({ sucursalEntregaId: undefined })],
    ["un JSON roto", "{no es json"],
  ])("rechaza con 400 %s", async (_c, body) => {
    expect((await aceptar(body)).status).toBe(400);
    expect(prisma.invitacionVinculo.updateMany).not.toHaveBeenCalled();
  });
});
