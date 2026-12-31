/** Pedido del preventista, repetir y agregar (SPEC-CALLE-002 D7, D8, D12, PQ2, PQ3, R1 a R3). */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  auth: vi.fn(),
  disponibleParaVenta: vi.fn(),
  reservar: vi.fn(),
  reservarHasta: vi.fn(),
  bloquearArticulosParaReserva: vi.fn(),
  estadoDeClientes: vi.fn(),
  notificar: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: new Proxy({}, { get: (_t, k) => m.db[k as string] }) }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: m.auth }));
vi.mock("@/lib/stock/disponible", () => ({
  disponibleParaVenta: m.disponibleParaVenta,
  reservar: m.reservar,
  reservarHasta: m.reservarHasta,
  liberar: vi.fn(),
  bloquearArticulosParaReserva: m.bloquearArticulosParaReserva,
}));
vi.mock("@/lib/cuentaCorriente/movimientos", async (original) => ({
  ...(await original<object>()),
  estadoDeClientes: m.estadoDeClientes,
}));
vi.mock("@/lib/vinculos/perfiles", () => ({
  perfilPublicoProveedor: async () => ({ nombreFantasia: "Distribuidora Norte", razonSocial: "DN SA" }),
}));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: m.notificar }));

import { GET as ARTICULOS } from "@/app/api/calle/articulos/route";
import { GET as VER, PATCH } from "@/app/api/calle/pedidos/[id]/route";
import { GET as MIS_PEDIDOS, POST } from "@/app/api/calle/pedidos/route";
import { articulo, CLIENTE_BASE, crearDbFalsa, PERFIL_BASE, VINCULO_APROBADO, type Escenario } from "@/test/pedidosDb";

const URL_ = "http://localhost/api/calle/pedidos";
const PEDIDO = {
  clave: "envio-0001",
  clienteId: 9,
  renglones: [{ articuloId: 10, cantidad: 5 }],
  condicionPago: "CTA_CTE",
};
const enviar = (cambios: object = {}, query = "") =>
  POST(new NextRequest(URL_ + query, { method: "POST", body: JSON.stringify({ ...PEDIDO, ...cambios }) }));
const agregar = (cambios: object = {}, query = "") =>
  PATCH(
    new NextRequest(`${URL_}/55${query}`, {
      method: "PATCH",
      body: JSON.stringify({
        accion: "AGREGAR", clave: "envio-0002", renglones: [{ articuloId: 10, cantidad: 2 }], ...cambios,
      }),
    }),
    { params: Promise.resolve({ id: "55" }) },
  );
const get = (query: string) => ARTICULOS(new NextRequest(`http://localhost/api/calle/articulos${query}`));

type Falsa = ReturnType<typeof preparar>;
let db: Falsa;

/** La base de los pedidos más lo que lee la calle. Las operaciones se guardan de verdad, por clave. */
function preparar(escenario: Escenario = {}) {
  const base = crearDbFalsa({ vinculo: null, ...escenario });
  base.pedidoB2B.create.mockResolvedValue({ Id: 55n, ProveedorTenantId: 7n });
  const operaciones = new Map<string, { Resultado: unknown }>();
  const perfil = base.perfilProveedor.findUnique.getMockImplementation()!;
  const falsa = Object.assign(base, {
    perfilProveedor: {
      ...base.perfilProveedor,
      findUnique: vi.fn(async (args: { select?: object }) =>
        args.select && "ModuloPreventaActivo" in args.select
          ? { ModuloPreventaActivo: true, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Central" } }
          : perfil(args),
      ),
    },
    usuarioSucursal: { findMany: vi.fn().mockResolvedValue([{ SucursalId: 2n }]) },
    usuario: { findUnique: vi.fn().mockResolvedValue({ Id: 40n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "" } } }) },
    carteraCliente: {
      findFirst: vi.fn().mockResolvedValue({ PersonaClienteId: 9n }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        DiasVisita: [1], FrecuenciaSemanas: 1, FechaReferencia: new Date("2026-12-07T00:00:00Z"), Latitud: null, Longitud: null,
      }),
    },
    visita: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn(), update: vi.fn() },
    operacionCalle: {
      findUnique: vi.fn(async ({ where }: { where: { TenantId_UsuarioId_Clave: { Clave: string } } }) =>
        operaciones.get(where.TenantId_UsuarioId_Clave.Clave) ?? null),
      create: vi.fn(async ({ data }: { data: { Clave: string; Resultado: unknown } }) => {
        operaciones.set(data.Clave, { Resultado: JSON.parse(JSON.stringify(data.Resultado)) });
      }),
    },
  });
  Object.assign(falsa.pedidoB2B, { update: vi.fn(), findMany: vi.fn().mockResolvedValue([]) });
  Object.assign(falsa.detallePedidoB2B, { createMany: vi.fn() });
  llevar(falsa, {});
  m.db = falsa as unknown as Record<string, unknown>;
  return falsa as typeof falsa & {
    pedidoB2B: { update: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    detallePedidoB2B: { createMany: ReturnType<typeof vi.fn> };
  };
}

/** Lo que el preventista tiene en su carga abierta. */
function llevar(db: object, carga: Record<number, number>) {
  const findMany = vi.fn().mockResolvedValue(
    Object.entries(carga).map(([id, queda]) => ({ ArticuloId: BigInt(id), CantidadSalida: String(queda + 1), CantidadEntregada: "1" })),
  );
  Object.assign(db, { cargaPreventistaRenglon: { findMany } });
  return findMany;
}

function stock(disponibles: Record<number, number>) {
  m.disponibleParaVenta.mockResolvedValue(
    new Map(Object.entries(disponibles).map(([id, disponible]) => [Number(id), { disponible }])),
  );
}
const creado = () => db.pedidoB2B.create.mock.calls[0][0].data;
const evento = () => db.pedidoB2BEvento.create.mock.calls[0][0].data;
const CON_LIMITE = { ...CLIENTE_BASE, TieneLimiteCompra: true, MontoMaximoCtaCte: "100000" };

beforeEach(() => {
  vi.resetAllMocks();
  m.auth.mockResolvedValue({ tenantId: 7, usuarioId: 40, isAdministrador: false, isSuperAdmin: false, permissions: [] });
  m.reservar.mockImplementation(async (_tx, p: { cantidad: number }) => ({ alcanzo: true, reservado: p.cantidad }));
  m.estadoDeClientes.mockResolvedValue(new Map());
  stock({ 10: 20, 11: 20 });
  db = preparar();
});

describe("POST pedidos", () => {
  it("sin motivos queda PENDIENTE, reserva y deja la visita con pedido", async () => {
    const r = await enviar();
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ id: 55, numeroTexto: "PED-000123", estado: "PENDIENTE", total: 50_000, repetida: false });
    expect(creado()).toMatchObject({
      ProveedorTenantId: 7n, PersonaClienteId: 9n, Origen: "PREVENTISTA", PreventistaUsuarioId: 40n, DepositoId: 2n,
    });
    expect(m.reservar).toHaveBeenCalledTimes(1);
    expect(db.visita.create.mock.calls[0][0].data).toMatchObject({ Resultado: "CON_PEDIDO", PedidoId: 55n });
  });

  it("usa la promoción del cliente", async () => {
    db = preparar({ promociones: [{ Id: 1, Porcentaje: "20" }] });
    await enviar();
    expect(creado().Total).toBe(40_000);
  });

  it("sin llegar al mínimo no se envía ni toca la visita", async () => {
    db = preparar({ perfil: { ...PERFIL_BASE, MontoMinimoPedido: "60000" } });
    const r = await enviar();
    expect(r.status).toBe(400);
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
    expect(db.visita.create).not.toHaveBeenCalled();
    expect(db.operacionCalle.create).not.toHaveBeenCalled();
  });

  it("si supera el crédito queda EN_REVISION, no reserva y avisa a la administración", async () => {
    db = preparar({ cliente: { ...CON_LIMITE, MontoMaximoCtaCte: "1000" } });
    expect(await (await enviar()).json()).toMatchObject({ estado: "EN_REVISION", enRevision: true });
    expect(m.reservar).not.toHaveBeenCalled();
    expect(m.notificar).toHaveBeenCalledTimes(1);
    expect(m.notificar.mock.calls[0][1]).toMatchObject({
      tipo: "WARNING", mensaje: expect.stringContaining("Juan tomó un pedido de Almacén Don Pepe"),
    });
  });

  it("si el cliente usa PuntoX, también avisa a la tienda", async () => {
    db = preparar({ vinculo: VINCULO_APROBADO });
    await enviar();
    expect(m.notificar.mock.calls.map((c) => c[0])).toEqual([7n, 3n]);
    expect(creado()).toMatchObject({ TiendaTenantId: 3n, SucursalEntregaId: 4n });
  });

  it("la misma clave devuelve el pedido ya creado, sin repetir avisos", async () => {
    await enviar();
    const r = await enviar();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: 55, repetida: true });
    expect(db.pedidoB2B.create).toHaveBeenCalledTimes(1);
    expect(m.notificar).toHaveBeenCalledTimes(1);
  });

  it("la misma clave con otro contenido da 409", async () => {
    await enviar();
    const r = await enviar({ renglones: [{ articuloId: 10, cantidad: 6 }] });
    expect(r.status).toBe(409);
    expect(db.pedidoB2B.create).toHaveBeenCalledTimes(1);
  });

  it("solo acepta las condiciones de pago habilitadas, y ningún precio del teléfono", async () => {
    expect((await enviar({ condicionPago: "ANTICIPADO" })).status).toBe(400);
    expect((await enviar({ total: 1 })).status).toBe(400);
    expect((await enviar({ renglones: [{ articuloId: 10, cantidad: 1, precio: 1 }] })).status).toBe(400);
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("si el total subió desde que lo vio, 409 y no envía", async () => {
    expect((await enviar({ totalVisto: 45_000 })).status).toBe(409);
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("un cliente de otra cartera da 404", async () => {
    db.carteraCliente.findFirst.mockResolvedValue(null);
    expect((await enviar()).status).toBe(404);
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("validar no guarda nada", async () => {
    const r = await (await enviar({}, "?validar=true")).json();
    expect(r).toMatchObject({ puedeGuardar: true, total: 50_000, detalleRevision: null });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("con lo que lleva en su carga (SPEC-CALLE-002 PQ1)", () => {
  it("con 0 en el depósito y 20 en su carga, 12 se aceptan, no reservan y quedan a reponer", async () => {
    stock({ 10: 0 });
    const carga = llevar(db, { 10: 20 });
    m.reservarHasta.mockResolvedValue(0);
    const r = await enviar({ renglones: [{ articuloId: 10, cantidad: 12 }] });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ estado: "PENDIENTE", hayAReponer: true });
    expect(creado().Detalles.create[0]).toMatchObject({ CantidadPedida: 12, CantidadReservada: 0 });
    expect(m.reservar).not.toHaveBeenCalled();
    expect(carga.mock.calls[0][0].where.Carga).toEqual({ TenantId: 7n, PreventistaUsuarioId: 40n, Estado: "ABIERTA" });
  });

  it("reserva lo que hay en el depósito y completa con la carga", async () => {
    stock({ 10: 8 });
    llevar(db, { 10: 20 });
    m.reservarHasta.mockResolvedValue(8);
    expect((await enviar({ renglones: [{ articuloId: 10, cantidad: 25 }] })).status).toBe(201);
    expect(creado().Detalles.create[0]).toMatchObject({ CantidadPedida: 25, CantidadReservada: 8 });
  });

  it("25 con 20 en la carga y nada en el depósito se rechazan por stock", async () => {
    stock({ 10: 0 });
    llevar(db, { 10: 20 });
    const r = await enviar({ renglones: [{ articuloId: 10, cantidad: 25 }] });
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).toContain("Quedan 20 cajas");
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("si otro se lleva lo del depósito en el medio y ya no alcanza, no se crea", async () => {
    stock({ 10: 8 });
    llevar(db, { 10: 20 });
    m.reservarHasta.mockImplementation(async () => {
      stock({ 10: 0 });
      return 2;
    });
    const r = await enviar({ renglones: [{ articuloId: 10, cantidad: 25 }] });
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).toContain("Quedan 22 cajas");
    expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  });

  it("cada artículo dice lo que hay en la carga", async () => {
    db = preparar({ articulos: [articulo(10)] });
    stock({ 10: 0 });
    llevar(db, { 10: 20 });
    const buscar = db.articulo.findMany.getMockImplementation()!;
    db.articulo.findMany.mockImplementation(async (a: { where: { Id?: { in: bigint[] } } }) =>
      a.where.Id ? buscar(a) : [{ Id: 10n, CodigoBarra: "77910", Publicacion: null }],
    );
    const r = await (await get("?clienteId=9&q=art")).json();
    expect(r.articulos[0]).toMatchObject({ disponible: 0, enTuCarga: 20, problema: null });
  });
});

describe("artículos y repetir", () => {
  it("trae precio, disponible y mínimo del cliente, sin costo ni ganancia", async () => {
    db = preparar({ articulos: [articulo(10, { Publicacion: { CantidadMinima: 3 } })] });
    const buscar = db.articulo.findMany.getMockImplementation()!;
    db.articulo.findMany.mockImplementation(async (a: { where: { Id?: { in: bigint[] } } }) =>
      a.where.Id ? buscar(a) : [{ Id: 10n, CodigoBarra: "77910", Publicacion: { CantidadMinima: 3, EstaEliminado: false } }],
    );
    const r = await (await get("?clienteId=9&q=77910")).json();
    expect(r.exactoId).toBe(10);
    expect(r.articulos[0]).toMatchObject({ id: 10, cantidad: 3, precioLista: 10_000, disponible: 20, problema: null, sePuedeVender: true });
    expect(JSON.stringify(r)).not.toMatch(/costo|ganancia/i);
    for (const [{ select }] of db.articulo.findMany.mock.calls as unknown as [{ select: object }][]) {
      expect(JSON.stringify(select)).not.toMatch(/costo|ganancia/i);
    }
  });

  it("repite lo facturado con el precio de hoy y marca lo dado de baja y sin stock", async () => {
    db = preparar({ articulos: [articulo(10), articulo(11)] });
    stock({ 10: 20, 11: 1 });
    const d = (id: bigint, pedida: string, facturada = pedida, agregado = false) => ({
      ArticuloId: id, DescripcionSnapshot: `Viejo ${id}`, CantidadPedida: pedida, CantidadFacturada: facturada, AgregadoAlFacturar: agregado,
    });
    db.pedidoB2B.findFirst.mockResolvedValue({
      NumeroPedido: 90, FechaCreacion: new Date(), FechaFacturacion: new Date(),
      Detalles: [d(10n, "2"), d(10n, "3"), d(11n, "0", "4", true), d(12n, "1")],
    });
    const { articulos } = await (await get("?clienteId=9&repetir=true")).json();
    expect(articulos.map((a: { id: number; cantidad: number }) => [a.id, a.cantidad])).toEqual([[10, 5], [11, 4], [12, 1]]);
    expect(articulos[0]).toMatchObject({ precioLista: 10_000, problema: null });
    expect(articulos[1]).toMatchObject({ sePuedeVender: true, problema: "Queda 1 caja de Artículo 11" });
    expect(articulos[2]).toMatchObject({ sePuedeVender: false, descripcion: "Viejo 12", problema: "Viejo 12 ya no está disponible" });
  });

  it("sin pedidos facturados no hay nada para repetir", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue(null);
    expect(await (await get("?clienteId=9&repetir=true")).json()).toMatchObject({ pedido: null, articulos: [] });
  });
});

describe("PATCH agregar", () => {
  it("cuenta lo que lleva en su carga (PQ1)", async () => {
    previo();
    stock({ 10: 0 });
    llevar(db, { 10: 20 });
    m.reservarHasta.mockResolvedValue(0);
    expect((await agregar()).status).toBe(200);
    expect(renglones()[0]).toMatchObject({ CantidadPedida: 2, CantidadReservada: 0 });
  });

  const previo = (cambios: object = {}) =>
    db.pedidoB2B.findFirst.mockResolvedValue({
      Id: 55n, NumeroPedido: 123, Estado: "PENDIENTE", Origen: "MARKETPLACE", Total: "30000", CondicionPago: "CTA_CTE",
      DepositoId: 6n, PersonaClienteId: 9n, ReservaVencida: false, ComprobanteVentaId: null,
      Detalles: [{ ArticuloId: 10n, CantidadPedida: "3", PromocionId: null }], ...cambios,
    });
  const renglones = () => db.detallePedidoB2B.createMany.mock.calls[0][0].data;

  it("suma un renglón al precio de hoy, reserva solo eso y deja el evento", async () => {
    previo();
    const r = await agregar();
    expect(await r.json()).toMatchObject({ id: 55, agregado: 20_000, total: 50_000, enRevision: false });
    expect(renglones()).toHaveLength(1);
    expect(renglones()[0]).toMatchObject({ PedidoId: 55n, ArticuloId: 10n, CantidadPedida: 2, CantidadReservada: 2, PrecioUnitario: 10_000 });
    expect(m.reservar.mock.calls.map((c) => c[1])).toEqual([{ tenantId: 7, articuloId: 10, sucursalId: 6, cantidad: 2 }]);
    expect(db.pedidoB2B.update.mock.calls[0][0].data).toEqual({ Total: 50_000 });
    expect(evento()).toMatchObject({ Accion: "AGREGAR", UsuarioId: 40n, Detalle: expect.stringContaining("2 de Coca-Cola") });
    expect(db.visita.create.mock.calls[0][0].data).toMatchObject({ Resultado: "CON_PEDIDO", PedidoId: 55n });
  });

  it("el tope de la promoción cuenta lo que el pedido ya llevaba", async () => {
    db = preparar({ promociones: [{ Id: 1, Porcentaje: "20", TopeUnidadesPorPedido: "4" }] });
    previo({ Detalles: [{ ArticuloId: 10n, CantidadPedida: "3", PromocionId: 1n }] });
    await agregar();
    expect(renglones().map((d: { CantidadPedida: number; PrecioUnitario: number }) => [d.CantidadPedida, d.PrecioUnitario])).toEqual([[1, 8_000], [1, 10_000]]);
  });

  it("el mínimo del artículo ya lo cumple el pedido", async () => {
    db = preparar({ articulos: [articulo(10, { Publicacion: { CantidadMinima: 3 } })] });
    previo();
    expect((await agregar()).status).toBe(200);
  });

  it("aceptado y sin crédito para lo que suma: 409 y no cambia nada", async () => {
    db = preparar({ cliente: { ...CON_LIMITE, MontoMaximoCtaCte: "49000" }, enCurso: 30_000 });
    previo();
    const r = await agregar();
    expect(r.status).toBe(409);
    expect(JSON.stringify(await r.json())).toMatch(/Con esto supera el crédito.*PEDIDO_APARTE/);
    expect(db.detallePedidoB2B.createMany).not.toHaveBeenCalled();
    expect(db.pedidoB2B.update).not.toHaveBeenCalled();
    expect(m.reservar).not.toHaveBeenCalled();
  });

  it("no cuenta dos veces el pedido que ya estaba en curso", async () => {
    db = preparar({ cliente: { ...CON_LIMITE, MontoMaximoCtaCte: "50000" }, enCurso: 30_000 });
    previo();
    expect((await agregar()).status).toBe(200);
  });

  it("en revisión agrega sin reservar y actualiza el motivo", async () => {
    db = preparar({ cliente: { ...CON_LIMITE, MontoMaximoCtaCte: "1000" } });
    previo({ Estado: "EN_REVISION" });
    expect(await (await agregar()).json()).toMatchObject({ enRevision: true, total: 50_000 });
    expect(m.reservar).not.toHaveBeenCalled();
    expect(renglones()[0].CantidadReservada).toBe(0);
    expect(db.pedidoB2B.update.mock.calls[0][0].data).toMatchObject({ MotivoRevision: "SUPERA_CREDITO" });
  });

  it("con la reserva vencida no reserva una parte", async () => {
    previo({ ReservaVencida: true });
    expect((await agregar()).status).toBe(200);
    expect(m.reservar).not.toHaveBeenCalled();
  });

  it.each(["FACTURADO", "CANCELADO", "RECHAZADO"])("%s: 409", async (Estado) => {
    previo({ Estado });
    expect((await agregar()).status).toBe(409);
    expect(db.detallePedidoB2B.createMany).not.toHaveBeenCalled();
  });

  it("reintentar con la misma clave no agrega dos veces", async () => {
    previo();
    await agregar();
    expect(await (await agregar()).json()).toMatchObject({ repetida: true, total: 50_000 });
    expect(db.detallePedidoB2B.createMany).toHaveBeenCalledTimes(1);
  });

  it("validar muestra el total nuevo sin guardar", async () => {
    previo();
    expect(await (await agregar({}, "?validar=true")).json()).toMatchObject({ puedeGuardar: true, total: 20_000, totalPedido: 50_000 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("un pedido de un cliente ajeno da 404", async () => {
    previo();
    db.carteraCliente.findFirst.mockResolvedValue(null);
    expect((await agregar()).status).toBe(404);
  });
});

describe("quien solo tiene autoventa (SPEC-CALLE-004, corrección 7)", () => {
  it.each([
    { accion: "AGREGAR", clave: "envio-0002", renglones: [{ articuloId: 10, cantidad: 2 }] },
    { accion: "ENTREGAR", clave: "envio-0002", renglones: [{ detalleId: 1, cantidad: 2 }] },
  ])("no puede $accion: 403", async (cuerpo) => {
    m.auth.mockResolvedValue({
      tenantId: 7, usuarioId: 40, isAdministrador: false, isSuperAdmin: false, permissions: ["calle_autoventa:set"],
    });
    const r = await PATCH(
      new NextRequest(`${URL_}/55`, { method: "PATCH", body: JSON.stringify(cuerpo) }),
      { params: Promise.resolve({ id: "55" }) },
    );
    expect(r.status).toBe(403);
    expect(db.pedidoB2B.findFirst).not.toHaveBeenCalled();
  });
});

describe("un pedido entregado en el momento (SPEC-CALLE-002 D9)", () => {
  it("no admite agregados", async () => {
    db.pedidoB2B.findFirst.mockResolvedValue({
      Id: 55n, NumeroPedido: 123, Estado: "PENDIENTE", EntregadoEnCalle: true, Origen: "MARKETPLACE", Total: "30000",
      CondicionPago: "CTA_CTE", DepositoId: 2n, PersonaClienteId: 9n, ReservaVencida: false, ComprobanteVentaId: null, Detalles: [],
    });
    const r = await agregar();
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).toContain("Ya se entregó: se factura o se deshace la entrega");
    expect(db.detallePedidoB2B.createMany).not.toHaveBeenCalled();
  });
});

describe("mis pedidos", () => {
  const fila = {
    Id: 55n, NumeroPedido: 123, Estado: "RECHAZADO", Total: "100", FechaCreacion: new Date(), DetalleRevision: "Debe", MotivoRechazo: "Sin reparto",
    PersonaCliente: { Persona: { Nombre: "Kiosco Luna", Apellido: "-" } },
  };

  it("solo los propios, con el motivo del rechazo", async () => {
    db.pedidoB2B.findMany.mockResolvedValue([fila]);
    const r = await (await MIS_PEDIDOS(new NextRequest(URL_))).json();
    expect(r.data[0]).toMatchObject({ id: 55, cliente: "Kiosco Luna", motivo: "Sin reparto", total: 100 });
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toMatchObject({ ProveedorTenantId: 7n, PreventistaUsuarioId: 40n });
  });

  it("ve uno propio aunque el cliente haya cambiado de cartera, y no los de otros", async () => {
    db.carteraCliente.findFirst.mockResolvedValue(null);
    const pedido = { ...fila, PersonaClienteId: 9n, Origen: "PREVENTISTA", ComprobanteVentaId: null, Detalles: [] };
    const ver = () => VER(new NextRequest(`${URL_}/55`), { params: Promise.resolve({ id: "55" }) });
    db.pedidoB2B.findFirst.mockResolvedValue({ ...pedido, PreventistaUsuarioId: 40n });
    expect(await (await ver()).json()).toMatchObject({ id: 55, admiteAgregar: false });
    db.pedidoB2B.findFirst.mockResolvedValue({ ...pedido, PreventistaUsuarioId: 41n });
    expect((await ver()).status).toBe(404);
  });
});
