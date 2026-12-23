/**
 * Invitaciones del proveedor (SPEC-PROV-003, T05): listado, alta con revocación de las
 * vigentes, email simulado y revocación. Mocks: getAuthContext (respeta `tipoComercio`),
 * prisma, límite, envío de email; handleError real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, DELETE } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { assertClienteDelTenant } from "@/lib/tenant/pertenencia";
import { sendEmail } from "@/lib/email/send";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    invitacionVinculo: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    persona: { findMany: vi.fn(), findFirst: vi.fn() },
    vinculoComercial: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/tenant/pertenencia", () => ({ assertClienteDelTenant: vi.fn() }));
// El email real se arma con el layout; solo se simula el envío
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/vinculos/perfiles", () => ({ nombrePublicoProveedor: vi.fn() }));

const db = prisma as unknown as {
  invitacionVinculo: Record<"count" | "findMany" | "findFirst" | "updateMany" | "create", ReturnType<typeof vi.fn>>;
  persona: Record<"findMany" | "findFirst", ReturnType<typeof vi.fn>>;
  vinculoComercial: { findFirst: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

const TENANT = 7;
const URL_BASE = "http://localhost";
const CUIT_VALIDO = "30712345671";

function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { tipoComercio?: TipoComercio }) => {
    if (opciones?.tipoComercio && opciones.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: TENANT, usuarioId: 3, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

const post = (body: unknown) =>
  new NextRequest(`${URL_BASE}/api/portal-proveedor/invitaciones`, { method: "POST", body: JSON.stringify(body) });
const del = (qs: string) =>
  new NextRequest(`${URL_BASE}/api/portal-proveedor/invitaciones${qs}`, { method: "DELETE" });
const get = (qs = "") => new NextRequest(`${URL_BASE}/api/portal-proveedor/invitaciones${qs}`);

const clienteConCuit = (extra: Record<string, unknown> = {}) => ({
  Dni: CUIT_VALIDO,
  Mail: "pepe@cliente.com",
  Telefono: "11 5555-1234",
  ...extra,
});

const creada = {
  Id: 21n,
  Token: "tokenDe22CaracteresAB",
  VenceEn: new Date("2027-01-14T12:00:00Z"),
  Canal: "WHATSAPP",
};

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(assertClienteDelTenant).mockResolvedValue(undefined);
  vi.mocked(assertDentroDelLimite).mockResolvedValue(undefined);
  vi.mocked(nombrePublicoProveedor).mockResolvedValue({ nombre: "Distribuidora Norte", logo: null });
  vi.mocked(sendEmail).mockResolvedValue({ ok: true, id: "e1" });
  db.persona.findFirst.mockResolvedValue(clienteConCuit());
  db.vinculoComercial.findFirst.mockResolvedValue(null);
  db.invitacionVinculo.updateMany.mockResolvedValue({ count: 0 });
  db.invitacionVinculo.create.mockResolvedValue(creada);
});

describe("permisos y tipo de comercio", () => {
  it("cada método pide su permiso y tipoComercio PROVEEDOR", async () => {
    db.invitacionVinculo.count.mockResolvedValue(0);
    db.invitacionVinculo.findMany.mockResolvedValue([]);
    await GET(get());
    await POST(post({ personaClienteId: 1, canal: "LINK" }));
    await DELETE(del("?Id=1"));
    const llamadas = vi.mocked(getAuthContext).mock.calls.map((c) => c[0]);
    expect(llamadas[0]).toMatchObject({ permission: GET_PERMISSIONS.VINCULOS, tipoComercio: "PROVEEDOR" });
    expect(llamadas[1]).toMatchObject({ permission: SET_PERMISSIONS.VINCULOS, tipoComercio: "PROVEEDOR" });
    expect(llamadas[2]).toMatchObject({ permission: SET_PERMISSIONS.VINCULOS, tipoComercio: "PROVEEDOR" });
  });

  it("una tienda recibe 403 en los tres métodos, sin tocar la base", async () => {
    sesion("TIENDA");
    expect((await GET(get())).status).toBe(403);
    expect((await POST(post({ personaClienteId: 1, canal: "LINK" }))).status).toBe(403);
    expect((await DELETE(del("?Id=1"))).status).toBe(403);
    expect(db.invitacionVinculo.findMany).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.invitacionVinculo.updateMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/portal-proveedor/invitaciones", () => {
  it("lista filtrando por el tenant, con estado calculado y url solo si está vigente", async () => {
    const ahora = Date.now();
    const dia = 24 * 60 * 60 * 1000;
    const base = { Canal: "LINK", FechaCreacion: new Date(ahora - dia), UsadaEn: null, Revocada: false };
    db.invitacionVinculo.count.mockResolvedValue(4);
    db.invitacionVinculo.findMany.mockResolvedValue([
      { ...base, Id: 1n, PersonaClienteId: 90n, Token: "vigente", VenceEn: new Date(ahora + dia) },
      { ...base, Id: 2n, PersonaClienteId: 90n, Token: "usada", VenceEn: new Date(ahora + dia), UsadaEn: new Date(ahora) },
      { ...base, Id: 3n, PersonaClienteId: 91n, Token: "vencida", VenceEn: new Date(ahora - 1000) },
      { ...base, Id: 4n, PersonaClienteId: 91n, Token: "revocada", VenceEn: new Date(ahora + dia), Revocada: true },
    ]);
    db.persona.findMany.mockResolvedValue([
      { Id: 90n, Nombre: "Almacén Don Pepe", Apellido: "-" },
      { Id: 91n, Nombre: "Juan", Apellido: "Pérez" },
    ]);

    const res = await GET(get("?limit=10"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.invitacionVinculo.findMany.mock.calls[0][0].where).toEqual({ ProveedorTenantId: 7n });
    expect(db.persona.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n });
    expect(json.pagination).toMatchObject({ total: 4, limit: 10 });
    expect(json.data.map((i: { estado: string }) => i.estado)).toEqual(["VIGENTE", "USADA", "VENCIDA", "REVOCADA"]);
    expect(json.data.map((i: { url: string | null }) => i.url)).toEqual([
      "http://localhost/invitacion/vigente",
      null,
      null,
      null,
    ]);
    expect(json.data[0]).toEqual({
      id: 1,
      cliente: { id: 90, nombre: "Almacén Don Pepe" },
      canal: "LINK",
      estado: "VIGENTE",
      venceEn: expect.any(String),
      fechaCreacion: expect.any(String),
      usadaEn: null,
      url: "http://localhost/invitacion/vigente",
    });
    expect(json.data[2].cliente.nombre).toBe("Juan Pérez");
  });

  it("con ?q= filtra por el nombre del cliente, siempre dentro del tenant", async () => {
    db.invitacionVinculo.count.mockResolvedValue(0);
    db.invitacionVinculo.findMany.mockResolvedValue([]);

    const res = await GET(get("?q=pepe"));

    expect(res.status).toBe(200);
    const where = db.invitacionVinculo.findMany.mock.calls[0][0].where;
    expect(where.ProveedorTenantId).toBe(7n);
    expect(where.PersonaCliente.Persona.OR).toEqual([
      { Nombre: { contains: "pepe", mode: "insensitive" } },
      { Apellido: { contains: "pepe", mode: "insensitive" } },
    ]);
    expect(db.invitacionVinculo.count.mock.calls[0][0].where).toEqual(where);
  });
});

describe("POST /api/portal-proveedor/invitaciones", () => {
  it("rechaza campos de más (tenant) y canales inválidos", async () => {
    expect((await POST(post({ personaClienteId: 1, canal: "LINK", tenantId: 99 }))).status).toBe(400);
    expect((await POST(post({ personaClienteId: 1, canal: "SMS" }))).status).toBe(400);
    expect((await POST(post({ canal: "LINK" }))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("un cliente de otro comercio responde 400 y no crea nada (R8)", async () => {
    vi.mocked(assertClienteDelTenant).mockRejectedValue(createError.validation("El cliente elegido no existe"));
    const res = await POST(post({ personaClienteId: 555, canal: "LINK" }));
    expect(res.status).toBe(400);
    expect(assertClienteDelTenant).toHaveBeenCalledWith(7, 555n);
    expect(db.invitacionVinculo.create).not.toHaveBeenCalled();
  });

  it.each([null, "", "20123456787", "00000000000", "12345678"])(
    "cliente sin CUIT válido (%s) responde 400 con el texto de la spec",
    async (dni) => {
      db.persona.findFirst.mockResolvedValue(clienteConCuit({ Dni: dni }));
      const res = await POST(post({ personaClienteId: 90, canal: "LINK" }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toBe("Cargá el CUIT del cliente para invitarlo");
      expect(db.invitacionVinculo.create).not.toHaveBeenCalled();
    },
  );

  it("un cliente ya vinculado (aprobado, suspendido o bloqueado) responde 409", async () => {
    db.vinculoComercial.findFirst.mockResolvedValue({ Id: 5n });
    const res = await POST(post({ personaClienteId: 90, canal: "LINK" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("Este cliente ya está vinculado en PuntoX");
    expect(db.vinculoComercial.findFirst.mock.calls[0][0].where).toEqual({
      PersonaClienteId: 90n,
      ProveedorTenantId: 7n,
      Estado: { in: ["APROBADO", "SUSPENDIDO", "BLOQUEADO"] },
    });
    expect(db.invitacionVinculo.create).not.toHaveBeenCalled();
  });

  it("LINK: revoca las vigentes del cliente y crea la nueva (token, vencimiento a 30 días, creador)", async () => {
    db.invitacionVinculo.create.mockResolvedValue({ ...creada, Canal: "LINK" });
    const antes = Date.now();
    const res = await POST(post({ personaClienteId: 90, canal: "LINK" }));
    const json = await res.json();

    expect(res.status).toBe(201);
    // revocación previa: solo las vigentes (sin usar, sin revocar, sin vencer) del mismo cliente
    const revoca = db.invitacionVinculo.updateMany.mock.calls[0][0];
    expect(revoca.where).toMatchObject({
      ProveedorTenantId: 7n,
      PersonaClienteId: 90n,
      UsadaEn: null,
      Revocada: false,
    });
    expect(revoca.where.VenceEn.gt).toBeInstanceOf(Date);
    expect(revoca.data).toEqual({ Revocada: true });

    const alta = db.invitacionVinculo.create.mock.calls[0][0].data;
    expect(alta).toMatchObject({ ProveedorTenantId: 7n, PersonaClienteId: 90n, Canal: "LINK", UsuarioCreadorId: 3n });
    expect(alta.Token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const dias = (alta.VenceEn.getTime() - antes) / (24 * 60 * 60 * 1000);
    expect(dias).toBeGreaterThan(29.99);
    expect(dias).toBeLessThan(30.01);

    expect(json).toEqual({
      id: 21,
      token: "tokenDe22CaracteresAB",
      url: "http://localhost/invitacion/tokenDe22CaracteresAB",
      venceEn: "2027-01-14T12:00:00.000Z",
      canal: "LINK",
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(assertDentroDelLimite).not.toHaveBeenCalled();
  });

  it("la revocación y el alta van en la misma transacción", async () => {
    await POST(post({ personaClienteId: 90, canal: "LINK" }));
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("WHATSAPP: devuelve el teléfono normalizado y el texto armado", async () => {
    const res = await POST(post({ personaClienteId: 90, canal: "WHATSAPP" }));
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.whatsapp).toEqual({
      telefono: "5491155551234",
      texto:
        "Distribuidora Norte te invita a comprarle por PuntoX. Entrá a este link para aceptar: http://localhost/invitacion/tokenDe22CaracteresAB",
    });
    expect(json).not.toHaveProperty("emailEnviado");
  });

  it("WHATSAPP sin teléfono: telefono null (el proveedor elige el contacto)", async () => {
    db.persona.findFirst.mockResolvedValue(clienteConCuit({ Telefono: null }));
    const json = await (await POST(post({ personaClienteId: 90, canal: "WHATSAPP" }))).json();
    expect(json.whatsapp.telefono).toBeNull();
  });

  describe("EMAIL", () => {
    beforeEach(() => db.invitacionVinculo.create.mockResolvedValue({ ...creada, Canal: "EMAIL" }));

    it("manda el email al mail del cliente con el link y el vencimiento", async () => {
      const res = await POST(post({ personaClienteId: 90, canal: "EMAIL" }));
      const json = await res.json();

      expect(res.status).toBe(201);
      expect(json.emailEnviado).toBe(true);
      expect(assertDentroDelLimite).toHaveBeenCalledWith(
        LIMITES_API.emailsComercio,
        "7",
        "Demasiados envíos de invitaciones",
      );
      const envio = vi.mocked(sendEmail).mock.calls[0][0];
      expect(envio.to).toEqual(["pepe@cliente.com"]);
      expect(envio.subject).toBe("Distribuidora Norte te invita a comprarle por PuntoX");
      expect(envio.html).toContain("http://localhost/invitacion/tokenDe22CaracteresAB");
      expect(envio.text).toContain("http://localhost/invitacion/tokenDe22CaracteresAB");
      expect(envio.html).toContain("14 de enero de 2027");
    });

    it("si el envío falla, la invitación queda creada y emailEnviado es false", async () => {
      vi.mocked(sendEmail).mockResolvedValue({ ok: false, error: "Resend caído" });
      const res = await POST(post({ personaClienteId: 90, canal: "EMAIL" }));
      const json = await res.json();
      expect(res.status).toBe(201);
      expect(json).toMatchObject({ id: 21, token: "tokenDe22CaracteresAB", emailEnviado: false });
      expect(db.invitacionVinculo.create).toHaveBeenCalledTimes(1);
    });

    it("si el envío lanza, tampoco rompe la respuesta", async () => {
      vi.mocked(sendEmail).mockRejectedValue(new Error("red"));
      const res = await POST(post({ personaClienteId: 90, canal: "EMAIL" }));
      expect(res.status).toBe(201);
      expect((await res.json()).emailEnviado).toBe(false);
    });

    it("sin RESEND_API_KEY (envío omitido) también queda emailEnviado false", async () => {
      vi.mocked(sendEmail).mockResolvedValue({ ok: false, skipped: true, reason: "sin clave" });
      expect((await (await POST(post({ personaClienteId: 90, canal: "EMAIL" }))).json()).emailEnviado).toBe(false);
    });

    it("un cliente sin mail responde 400 y no crea la invitación", async () => {
      db.persona.findFirst.mockResolvedValue(clienteConCuit({ Mail: null }));
      const res = await POST(post({ personaClienteId: 90, canal: "EMAIL" }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toBe("El cliente no tiene mail");
      expect(db.invitacionVinculo.create).not.toHaveBeenCalled();
      expect(sendEmail).not.toHaveBeenCalled();
    });

    it("pasado el límite por comercio responde 429 sin crear nada", async () => {
      vi.mocked(assertDentroDelLimite).mockRejectedValue(createError.tooManyRequests("Demasiados envíos de invitaciones. Probá de nuevo en 5 min.", 300));
      const res = await POST(post({ personaClienteId: 90, canal: "EMAIL" }));
      expect(res.status).toBe(429);
      expect(db.invitacionVinculo.create).not.toHaveBeenCalled();
      expect(sendEmail).not.toHaveBeenCalled();
    });
  });
});

describe("DELETE /api/portal-proveedor/invitaciones", () => {
  const vigente = () => ({
    UsadaEn: null,
    Revocada: false,
    VenceEn: new Date(Date.now() + 60_000),
  });

  it("revoca una invitación vigente con actualización condicional", async () => {
    db.invitacionVinculo.findFirst.mockResolvedValue(vigente());
    db.invitacionVinculo.updateMany.mockResolvedValue({ count: 1 });

    const res = await DELETE(del("?Id=21"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, id: 21 });
    expect(db.invitacionVinculo.findFirst.mock.calls[0][0].where).toEqual({ Id: 21n, ProveedorTenantId: 7n });
    const llamada = db.invitacionVinculo.updateMany.mock.calls[0][0];
    expect(llamada.where).toMatchObject({ Id: 21n, ProveedorTenantId: 7n, UsadaEn: null, Revocada: false });
    expect(llamada.data).toEqual({ Revocada: true });
  });

  it("de otro proveedor (o inexistente) responde 404", async () => {
    db.invitacionVinculo.findFirst.mockResolvedValue(null);
    const res = await DELETE(del("?Id=999"));
    expect(res.status).toBe(404);
    expect(db.invitacionVinculo.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["usada", { UsadaEn: new Date(), Revocada: false, VenceEn: new Date(Date.now() + 60_000) }],
    ["revocada", { UsadaEn: null, Revocada: true, VenceEn: new Date(Date.now() + 60_000) }],
    ["vencida", { UsadaEn: null, Revocada: false, VenceEn: new Date(Date.now() - 1000) }],
  ])("una invitación %s responde 409", async (_nombre, fila) => {
    db.invitacionVinculo.findFirst.mockResolvedValue(fila);
    const res = await DELETE(del("?Id=21"));
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("La invitación ya no está vigente");
    expect(db.invitacionVinculo.updateMany).not.toHaveBeenCalled();
  });

  it("carrera: si la usaron entre la lectura y la revocación (count 0), responde 409", async () => {
    db.invitacionVinculo.findFirst.mockResolvedValue(vigente());
    db.invitacionVinculo.updateMany.mockResolvedValue({ count: 0 });
    expect((await DELETE(del("?Id=21"))).status).toBe(409);
  });

  it("sin Id o con un Id inválido responde 400", async () => {
    expect((await DELETE(del(""))).status).toBe(400);
    expect((await DELETE(del("?Id=abc"))).status).toBe(400);
  });
});
