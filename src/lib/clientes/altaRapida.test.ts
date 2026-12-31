/** Alta rápida y clientes nuevos de la calle (SPEC-CALLE-004 D4, D5, R8). */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const f = () => vi.fn();
  return {
    auth: f(), admins: f(), estados: f(),
    tx: {
      $executeRaw: f(), $executeRawUnsafe: f(), $queryRaw: f(),
      perfilProveedor: { findUnique: f() },
      persona: { findFirst: f(), findMany: f(), create: f(), findUnique: f(), count: f() },
      persona_Cliente: { create: f() },
      localidad: { findFirst: f() },
      condicionIva: { findMany: f(), findFirst: f() },
      usuario: { count: f(), findMany: f() },
      usuarioSucursal: { findMany: f() },
      carteraCliente: { create: f(), count: f(), findMany: f(), updateMany: f() },
      pedidoB2B: { groupBy: f() },
      vinculoComercial: { findMany: f() },
      operacionCalle: { findUnique: f(), create: f() },
    },
  };
});
vi.mock("@/DB/prisma", () => ({ default: { ...m.tx, $transaction: (fn: (tx: unknown) => unknown) => fn(m.tx) } }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: m.auth }));
vi.mock("@/lib/db/lock", () => ({ bloquearClave: vi.fn(), configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: m.admins, notificarUsuarios: vi.fn() }));
vi.mock("@/lib/cuentaCorriente", async (original) => ({ ...(await original<object>()), estadoDeClientes: m.estados }));

import { GET, POST } from "@/app/api/calle/autoventa/clientes/route";
import { GET as ALTAS, PATCH as REVISAR } from "@/app/api/portal-proveedor/preventa/altas/route";

const { tx } = m;
const URL_ = "http://localhost/api/calle/autoventa/clientes";
const CUIT = "20123456786";
const ALTA = { clave: "alta-00001", nombre: "Kiosco La Esquina", direccion: "Mitre 100", localidadId: 1, telefono: "291 555" };
const cargar = (cambios: object = {}) =>
  POST(new NextRequest(URL_, { method: "POST", body: JSON.stringify({ ...ALTA, ...cambios }) }));
const persona = (Id: bigint, Nombre: string, extra: object = {}, cliente: object = {}) => ({
  Id, Nombre, Apellido: "-", Direccion: "Mitre 100", Telefono: null, Localidad: { Descripcion: "Bahía Blanca" },
  Persona_Cliente: { ActivarCtaCte: false, TieneLimiteCompra: false, MontoMaximoCtaCte: "0", Cartera: { AltaRevisada: false }, ...cliente },
  ...extra,
});

beforeEach(() => {
  vi.resetAllMocks();
  m.auth.mockResolvedValue({ tenantId: 7, usuarioId: 40, isAdministrador: false, isSuperAdmin: false, permissions: ["calle_autoventa:set"] });
  tx.perfilProveedor.findUnique.mockResolvedValue({
    ModuloPreventaActivo: true, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Central" },
    Autoventa: true, PreventistaCobra: true, DiasToleranciaDeudaVencida: 0,
  });
  tx.usuarioSucursal.findMany.mockResolvedValue([{ SucursalId: 2n }]);
  tx.condicionIva.findMany.mockResolvedValue([
    { Id: 1n, Descripcion: "Responsable Inscripto" }, { Id: 2n, Descripcion: "Monotributista" }, { Id: 5n, Descripcion: "Consumidor Final" },
  ]);
  tx.condicionIva.findFirst.mockResolvedValue({ Id: 5n });
  tx.localidad.findFirst.mockResolvedValue({ Id: 1n });
  tx.persona.findFirst.mockResolvedValue(null);
  tx.persona.create.mockResolvedValue({ Id: 50n });
  tx.persona.findUnique.mockResolvedValue({ ...persona(50n, "Kiosco La Esquina"), LocalidadId: 1n });
  // Con `Id` es el cliente ya armado para vender; sin eso, los de la localidad
  tx.persona.findMany.mockImplementation(async ({ where }: { where: { Id?: bigint } }) =>
    where.Id === undefined ? [] : [persona(where.Id, "Kiosco La Esquina")]);
  tx.usuario.count.mockResolvedValue(0);
  tx.pedidoB2B.groupBy.mockResolvedValue([]);
  tx.vinculoComercial.findMany.mockResolvedValue([]);
  m.estados.mockResolvedValue(new Map());
});

describe("POST alta rápida", () => {
  it("crea el cliente sin mail, sin cuenta corriente y para revisar", async () => {
    const r = await cargar();
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ id: 50, sinRevisar: true, condiciones: { contado: true, ctaCte: false } });
    expect(tx.persona.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 7n, Nombre: "Kiosco La Esquina", Apellido: "-", Mail: null, Dni: null,
    });
    expect(tx.persona_Cliente.create.mock.calls[0][0].data).toMatchObject({ CondicionIvaId: 5n, ActivarCtaCte: false, ListaPrecioId: null });
    expect(tx.carteraCliente.create.mock.calls[0][0].data).toMatchObject({
      PersonaClienteId: 50n, TenantId: 7n, PreventistaUsuarioId: null, AltaDesdeCalleUsuarioId: 40n, AltaRevisada: false,
    });
    expect(m.admins).toHaveBeenCalledTimes(1);
  });

  it("si lo carga un preventista, queda en su cartera", async () => {
    tx.usuario.count.mockResolvedValue(1);
    await cargar();
    expect(tx.carteraCliente.create.mock.calls[0][0].data.PreventistaUsuarioId).toBe(40n);
  });

  it.each([[{ nombre: " " }], [{ direccion: "" }], [{ localidadId: undefined }], [{ documento: "123" }], [{ activarCtaCte: true }]])(
    "%j: 400", async (cambios) => {
      expect((await cargar(cambios)).status).toBe(400);
      expect(tx.persona.create).not.toHaveBeenCalled();
    });

  it.each([1, 2])("la condición de IVA %i pide CUIT; un DNI no alcanza", async (condicionIvaId) => {
    expect((await cargar({ condicionIvaId })).status).toBe(400);
    expect((await cargar({ condicionIvaId, documento: "12345678" })).status).toBe(400);
    expect((await cargar({ condicionIvaId, documento: "20-12345678-6" })).status).toBe(201);
    expect(tx.persona.create.mock.calls[0][0].data.Dni).toBe(CUIT);
  });

  it("mismo documento: 409 con el cliente para usarlo; dado de baja, sin él", async () => {
    tx.persona.findFirst.mockResolvedValue({ Id: 20n, Nombre: "Kiosco Sur", Apellido: "-", EstaEliminado: false });
    let e = (await (await cargar({ documento: CUIT })).json()).error;
    expect(e).toMatchObject({ message: "Ya existe Kiosco Sur", details: { motivo: "YA_EXISTE", cliente: { id: 20 } } });
    expect(tx.persona.findFirst.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, Dni: CUIT });
    tx.persona.findFirst.mockResolvedValue({ Id: 20n, Nombre: "Kiosco Sur", Apellido: "-", EstaEliminado: true });
    const r = await cargar({ documento: CUIT });
    expect(r.status).toBe(409);
    e = (await r.json()).error;
    expect(e.message).toBe("Kiosco Sur está dado de baja: pedile a la oficina que lo reactive");
    expect(tx.persona.create).not.toHaveBeenCalled();
  });

  it("mismo nombre en la localidad: avisa, y confirmando se crea", async () => {
    tx.persona.findMany.mockImplementation(async ({ where }: { where: { Id?: bigint } }) =>
      [persona(where.Id ?? 21n, "KIOSCO  la esquína")]);
    const r = await cargar();
    expect(r.status).toBe(409);
    expect((await r.json()).error.details).toMatchObject({ motivo: "PARECIDO", cliente: { id: 21 } });
    expect((await cargar({ confirmarParecido: true })).status).toBe(201);
  });

  it("la misma clave no crea otro", async () => {
    await cargar();
    const { Resultado } = tx.operacionCalle.create.mock.calls[0][0].data;
    tx.operacionCalle.findUnique.mockResolvedValue({ Resultado });
    const r = await cargar();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: 50, repetida: true });
    expect(tx.persona.create).toHaveBeenCalledTimes(1);
  });

  it("con la autoventa apagada, 403", async () => {
    tx.perfilProveedor.findUnique.mockResolvedValue({ ModuloPreventaActivo: true, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Central" }, Autoventa: false });
    expect((await cargar()).status).toBe(403);
    expect((await GET(new NextRequest(URL_))).status).toBe(403);
  });
});

describe("GET clientes", () => {
  it("todos los activos, sin el Consumidor Final, con lo que deben y cómo se les vende", async () => {
    tx.persona.count.mockResolvedValue(2);
    const alDia = { ActivarCtaCte: true, TieneLimiteCompra: true, MontoMaximoCtaCte: "200000", Cartera: null };
    tx.persona.findMany.mockResolvedValue([persona(20n, "Kiosco Sur", {}, alDia), persona(21n, "Almacén", {}, alDia)]);
    m.estados.mockResolvedValue(new Map([["20", { saldo: 85_000, vencido: 85_000, diasAtraso: 3 }]]));
    tx.pedidoB2B.groupBy.mockResolvedValue([{ PersonaClienteId: 21n, _sum: { Total: "50000" } }]);
    const { data, pagination } = await (await GET(new NextRequest(`${URL_}?q=a`))).json();
    expect(pagination.total).toBe(2);
    expect(data).toMatchObject([
      { id: 20, vencido: 85_000, condiciones: { ctaCte: false, contado: true } },
      { id: 21, vencido: 0, sinRevisar: false, condiciones: { ctaCte: true, credito: 150_000, motivo: null } },
    ]);
    const { where } = tx.persona.findMany.mock.calls[0][0];
    expect(where).toMatchObject({ TenantId: 7n, EstaEliminado: false, NOT: { AND: [{ Nombre: "Consumidor" }, { Apellido: "Final" }] } });
    expect(JSON.stringify(data)).not.toMatch(/documento|mail/i);
  });
});

describe("clientes nuevos de la calle (oficina)", () => {
  const url = "http://localhost/api/portal-proveedor/preventa/altas";
  const revisar = (cuerpo: object) => REVISAR(new NextRequest(url, { method: "PATCH", body: JSON.stringify(cuerpo) }));

  it("lista los que falta revisar del comercio, con quién los cargó", async () => {
    tx.carteraCliente.count.mockResolvedValue(1);
    tx.carteraCliente.findMany.mockResolvedValue([{
      PersonaClienteId: 50n, AltaDesdeCalleUsuarioId: 40n, FechaAltaDesdeCalle: new Date(), Preventista: null,
      PersonaCliente: { CondicionIva: { Descripcion: "Consumidor Final" }, Persona: { ...persona(50n, "Kiosco La Esquina"), Dni: null } },
    }]);
    tx.usuario.findMany.mockResolvedValue([{ Id: 40n, Nombre: "pedro", Persona_Empleado: { Persona: { Nombre: "Pedro", Apellido: "" } } }]);
    const { data } = await (await ALTAS(new NextRequest(url))).json();
    expect(data).toMatchObject([{ id: 50, nombre: "Kiosco La Esquina", cargadoPor: "Pedro", preventista: null }]);
    expect(tx.carteraCliente.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, AltaRevisada: false });
  });

  it("revisado, por comercio; uno ajeno, 404", async () => {
    tx.carteraCliente.updateMany.mockResolvedValue({ count: 1 });
    expect((await revisar({ clienteId: 50, accion: "REVISADA" })).status).toBe(200);
    expect(tx.carteraCliente.updateMany.mock.calls[0][0]).toEqual({
      where: { TenantId: 7n, PersonaClienteId: 50n }, data: { AltaRevisada: true },
    });
    tx.carteraCliente.updateMany.mockResolvedValue({ count: 0 });
    expect((await revisar({ clienteId: 51, accion: "REVISADA" })).status).toBe(404);
    expect((await revisar({ clienteId: 50, accion: "BORRAR" })).status).toBe(400);
  });
});
