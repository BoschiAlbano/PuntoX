/** Vender desde la carga (SPEC-CALLE-004 D4, D6 a D8, D12, R1 a R7, R9, R10, PQ3). */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  auth: vi.fn(), carga: vi.fn(), aLaReserva: vi.fn(), reservar: vi.fn(), remito: vi.fn(), cobrar: vi.fn(),
  estadoDeClientes: vi.fn(), visita: vi.fn(), notificar: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: new Proxy({}, { get: (_t, k) => m.db[k as string] }) }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: m.auth }));
vi.mock("./cargaPreventista", async (original) => ({ ...(await original<object>()), bloquearCargaAbierta: m.carga }));
vi.mock("./cargas", () => ({ empleadoDe: vi.fn(async () => 44n) }));
vi.mock("./cobro", () => ({ registrarCobroARendir: m.cobrar }));
vi.mock("./visita", () => ({ marcarVisitaConPedido: m.visita }));
vi.mock("@/lib/comprobantes/remitoEntrega", () => ({ crearRemitoEntrega: m.remito, anularRemitoEntrega: vi.fn() }));
vi.mock("@/lib/stock/enCalle", () => ({ pasarALaReserva: m.aLaReserva, volverALaCalle: vi.fn() }));
vi.mock("@/lib/stock/disponible", () => ({
  disponibleParaVenta: vi.fn(async () => new Map()), reservar: m.reservar, reservarHasta: vi.fn(), liberar: vi.fn(),
  bloquearArticulosParaReserva: vi.fn(),
}));
vi.mock("@/lib/cuentaCorriente/movimientos", async (original) => ({
  ...(await original<object>()), estadoDeClientes: m.estadoDeClientes,
}));
vi.mock("@/lib/vinculos/perfiles", () => ({
  perfilPublicoProveedor: async () => ({ nombreFantasia: "Distribuidora Norte", razonSocial: "DN SA" }),
}));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: m.notificar, notificarUsuarios: vi.fn() }));

import { GET, POST } from "@/app/api/calle/autoventa/route";
import { articulo, CLIENTE_BASE, crearDbFalsa, PERFIL_BASE, VINCULO_APROBADO, type Escenario } from "@/test/pedidosDb";

const URL_ = "http://localhost/api/calle/autoventa";
const EFECTIVO = 1;
const cobro = (monto: number) => ({ monto, formasPago: [{ tipoPago: EFECTIVO, monto }] });
const VENTA = {
  clave: "venta-0001", clienteId: 9, renglones: [{ articuloId: 10, cantidad: 3 }],
  condicion: "CONTADO", cobro: cobro(36_000), totalVisto: 36_000,
};
const post = (cuerpo: object, query = "") =>
  POST(new NextRequest(URL_ + query, { method: "POST", body: JSON.stringify(cuerpo) }));
const vender = (cambios: object = {}) => post({ ...VENTA, ...cambios });
const mensaje = async (r: Response) => ((await r.json()).error.message as string).replace(/\s/g, " ");

interface Extra extends Escenario {
  autoventa?: boolean; preventistaCobra?: boolean; modulo?: boolean; carga?: number;
  cartera?: { AltaRevisada: boolean; PreventistaUsuarioId: bigint | null } | null; persona?: null;
}
type Db = ReturnType<typeof crearDbFalsa>;
let db: Db & { cargaPreventistaRenglon: { updateMany: ReturnType<typeof vi.fn> }; cargaPreventista?: object };

/** Gaseosa a $12.000, y en la carga quedan `carga`. */
function preparar(e: Extra = {}) {
  const base = crearDbFalsa({ vinculo: null, precios: { 10: 12_000, 11: 1_000 }, ...e });
  base.pedidoB2B.create.mockResolvedValue({ Id: 55n, ProveedorTenantId: 7n });
  const operaciones = new Map<string, unknown>();
  const perfil = {
    ModuloPreventaActivo: e.modulo ?? true, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Central" },
    Autoventa: e.autoventa ?? true, PreventistaCobra: e.preventistaCobra ?? true, DiasToleranciaDeudaVencida: 0,
  };
  const ids = (e.articulos ?? [articulo(10)]).map((a) => a.Id);
  db = Object.assign(base, {
    perfilProveedor: { ...base.perfilProveedor, findUnique: vi.fn(async () => perfil) },
    usuarioSucursal: { findMany: vi.fn(async () => [{ SucursalId: 2n }]) },
    usuario: { findUnique: vi.fn(async () => ({ Id: 40n, Nombre: "pedro", Persona_Empleado: { Persona: { Nombre: "Pedro", Apellido: "" } } })) },
    persona: {
      ...base.persona,
      findFirst: vi.fn(async () =>
        e.persona === null ? null : { Id: 9n, LocalidadId: 1n, Persona_Cliente: { Cartera: e.cartera ?? null } }),
    },
    articulo: {
      ...base.articulo,
      count: vi.fn(async ({ where }: { where: { Id: { in: bigint[] } } }) =>
        where.Id.in.filter((id) => ids.includes(Number(id))).length),
    },
    cargaPreventistaRenglon: {
      findMany: vi.fn(async () => [{ Id: 30n, ArticuloId: 10n, CantidadSalida: String(e.carga ?? 20), CantidadEntregada: "0" }]),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    operacionCalle: {
      findUnique: vi.fn(async ({ where }: { where: { TenantId_UsuarioId_Clave: { Clave: string } } }) =>
        operaciones.get(where.TenantId_UsuarioId_Clave.Clave) ?? null),
      create: vi.fn(async ({ data }: { data: { Clave: string; Resultado: unknown } }) => {
        operaciones.set(data.Clave, { Resultado: JSON.parse(JSON.stringify(data.Resultado)) });
      }),
    },
  }) as unknown as typeof db;
  m.db = db as unknown as Record<string, unknown>;
}
const debe = (vencido: number, saldo = vencido) =>
  m.estadoDeClientes.mockResolvedValue(new Map([["9", { saldo, vencido, diasAtraso: vencido > 0 ? 3 : 0 }]]));
const creado = () => db.pedidoB2B.create.mock.calls[0][0].data;
const nadaGuardado = () => {
  expect(db.pedidoB2B.create).not.toHaveBeenCalled();
  expect(db.cargaPreventistaRenglon.updateMany).not.toHaveBeenCalled();
  expect(m.remito).not.toHaveBeenCalled();
  expect(m.cobrar).not.toHaveBeenCalled();
};
const permisos = (...permissions: string[]) =>
  m.auth.mockResolvedValue({ tenantId: 7, usuarioId: 40, isAdministrador: false, isSuperAdmin: false, permissions });

beforeEach(() => {
  vi.clearAllMocks();
  permisos("calle_autoventa:set");
  m.carga.mockResolvedValue({ id: 3n, numero: 5, sucursalId: 2n });
  m.remito.mockImplementation(async (_tx, p: { renglones: { cantidad: number; precioUnitario: number }[] }) => ({
    comprobanteId: 900n, numero: 52, total: p.renglones.reduce((s, r) => s + r.cantidad * r.precioUnitario, 0),
  }));
  m.cobrar.mockImplementation(async (_tx, p: { cobro: { monto: number }; esperaHasta: number }) => ({
    aplicadoId: 801, aplicado: Math.min(p.cobro.monto, p.esperaHasta), excedenteId: null,
    excedente: Math.max(p.cobro.monto - p.esperaHasta, 0),
  }));
  m.estadoDeClientes.mockResolvedValue(new Map());
  preparar();
});

describe("POST autoventa", () => {
  it("al contado: 3 salen de la carga y quedan reservadas, con remito y recibo, sin tocar el depósito", async () => {
    debe(85_000);
    const r = await vender({ quierePapeles: true });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({
      pedidoId: 55, total: 36_000, remitoNumero: 52, repetida: false, cobro: { aplicado: 36_000, excedente: 0 },
    });
    expect(db.cargaPreventistaRenglon.updateMany).toHaveBeenCalledWith({
      where: { Id: 30n, CantidadEntregada: "0" }, data: { CantidadEntregada: { increment: 3 } },
    });
    expect(m.aLaReserva.mock.calls[0][1]).toEqual({
      tenantId: 7n, sucursalId: 2n, renglones: [{ articuloId: 10n, entregada: 3, reservadaAntes: 0 }],
    });
    expect(m.reservar).not.toHaveBeenCalled();
    expect(creado()).toMatchObject({
      Origen: "AUTOVENTA", Estado: "PENDIENTE", CondicionPago: "CONTRA_ENTREGA", EntregadoEnCalle: true,
      PreventistaUsuarioId: 40n, EntregadoPorUsuarioId: 40n, CargaPreventistaId: 3n, RemitoComprobanteId: 900n,
      PapelesPendientes: true, ReservaVenceEn: null,
    });
    expect(creado().Detalles.create).toMatchObject([{ CantidadPedida: 3, CantidadReservada: 3, CantidadEntregada: 3 }]);
    expect(m.cobrar.mock.calls[0][1]).toMatchObject({ clienteId: 9n, pedidoId: 55n, esperaHasta: 36_000, sucursalId: 2n });
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({ Accion: "AUTOVENTA", ComprobanteId: 900n });
    expect(m.visita).not.toHaveBeenCalled();
    expect(m.notificar).toHaveBeenCalledTimes(1);
    expect(m.notificar.mock.calls[0][1].mensaje).toMatch(/^Pedro le vendió a Almacén Don Pepe por .*36\.000.* y cobró/);
  });

  it("cuenta corriente sin cobrar, o con una parte", async () => {
    expect((await vender({ condicion: "CTA_CTE", cobro: undefined })).status).toBe(201);
    expect(creado().CondicionPago).toBe("CTA_CTE");
    expect(m.cobrar).not.toHaveBeenCalled();
    preparar();
    expect((await vender({ clave: "venta-0002", condicion: "CTA_CTE", cobro: cobro(10_000) })).status).toBe(201);
    expect(m.cobrar.mock.calls[0][1].cobro.monto).toBe(10_000);
  });

  it("cobrar de más: el resto va aparte", async () => {
    const r = await (await vender({ cobro: cobro(40_000) })).json();
    expect(r.cobro).toMatchObject({ aplicado: 36_000, excedente: 4_000 });
  });

  it("no alcanza la carga: 400 y no guarda nada", async () => {
    const r = await vender({ renglones: [{ articuloId: 10, cantidad: 25 }] });
    expect(r.status).toBe(400);
    expect(await mensaje(r)).toContain("Te quedan 20 en la carga");
    nadaGuardado();
  });

  it("contado sin cobrar todo: 400 con lo que falta", async () => {
    const r = await vender({ cobro: cobro(30_000) });
    expect(r.status).toBe(400);
    expect(await mensaje(r)).toMatch(/^Faltan \$ ?6\.000(,00)? para el total$/);
    expect((await vender({ cobro: undefined })).status).toBe(400);
    nadaGuardado();
  });

  it("cuenta corriente con deuda vencida: 400 con el motivo", async () => {
    debe(85_000);
    const r = await vender({ condicion: "CTA_CTE", cobro: undefined });
    expect(r.status).toBe(400);
    expect(await mensaje(r)).toMatch(/^Solo al contado: tiene \$ ?85\.000(,00)? vencidos$/);
    nadaGuardado();
  });

  it("vínculo suspendido y alta sin revisar: solo contado", async () => {
    preparar({ vinculo: { ...VINCULO_APROBADO, Estado: "SUSPENDIDO" } });
    expect((await vender({ condicion: "CTA_CTE", cobro: undefined })).status).toBe(400);
    preparar({ cartera: { AltaRevisada: false, PreventistaUsuarioId: null } });
    expect((await vender({ condicion: "CTA_CTE", cobro: undefined })).status).toBe(400);
    nadaGuardado();
    expect((await vender()).status).toBe(201);
  });

  it("el total cambió, suba o baje: 409 y no guarda nada", async () => {
    for (const totalVisto of [35_000, 37_000]) {
      const r = await vender({ totalVisto });
      expect(r.status).toBe(409);
      expect((await r.json()).error).toMatchObject({ code: "PRECIOS_CAMBIARON", details: { total: 36_000 } });
    }
    nadaGuardado();
  });

  it("sin mínimos ni múltiplos, y nunca en revisión", async () => {
    preparar({
      articulos: [articulo(10, { Publicacion: { CantidadMinima: 6, MultiploVenta: 6 } })],
      perfil: { ...PERFIL_BASE, MontoMinimoPedido: "500000", RevisarTodosLosPedidos: true, AceptaContraEntrega: false },
    });
    expect((await vender()).status).toBe(201);
    expect(creado().Estado).toBe("PENDIENTE");
  });

  it("lo que no controla stock se vende sin llevarlo y no reserva", async () => {
    preparar({ articulos: [articulo(11, { DescuentaStock: false })] });
    const r = await vender({ renglones: [{ articuloId: 11, cantidad: 2 }], cobro: cobro(2_000), totalVisto: 2_000 });
    expect(r.status).toBe(201);
    expect(db.cargaPreventistaRenglon.updateMany).not.toHaveBeenCalled();
    expect(creado().Detalles.create[0]).toMatchObject({ CantidadReservada: 0, CantidadEntregada: 2 });
  });

  it("la misma clave devuelve la misma venta y no vuelve a avisar", async () => {
    await vender();
    const r = await vender();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ pedidoId: 55, repetida: true });
    expect(db.pedidoB2B.create).toHaveBeenCalledTimes(1);
    expect(m.cobrar).toHaveBeenCalledTimes(1);
    expect(m.notificar).toHaveBeenCalledTimes(1);
  });

  it("a un cliente de su cartera le deja la visita con pedido, y avisa a la tienda", async () => {
    preparar({ vinculo: VINCULO_APROBADO, cartera: { AltaRevisada: true, PreventistaUsuarioId: 40n } });
    await vender();
    expect(m.visita.mock.calls[0][2]).toMatchObject({ clienteId: 9n, pedidoId: 55n });
    expect(m.notificar.mock.calls.map((c) => c[0])).toEqual([7n, 3n]);
  });

  it("sin carga abierta, 400", async () => {
    m.carga.mockResolvedValue(null);
    const r = await vender();
    expect(r.status).toBe(400);
    expect(await mensaje(r)).toBe("No tenés una carga abierta");
    nadaGuardado();
  });

  it("con la opción o el módulo apagados, 403", async () => {
    preparar({ autoventa: false });
    expect((await vender()).status).toBe(403);
    expect((await GET(new NextRequest(`${URL_}?clienteId=9`))).status).toBe(403);
    preparar({ modulo: false });
    expect((await vender()).status).toBe(403);
    nadaGuardado();
  });

  it("cliente o artículo de otro comercio, 404", async () => {
    preparar({ persona: null });
    expect((await vender()).status).toBe(404);
    preparar();
    expect((await vender({ renglones: [{ articuloId: 99, cantidad: 1 }] })).status).toBe(404);
    nadaGuardado();
  });

  it("no acepta precios ni otros campos", async () => {
    expect((await vender({ total: 1 })).status).toBe(400);
    expect((await vender({ renglones: [{ articuloId: 10, cantidad: 3, precio: 1 }] })).status).toBe(400);
    expect((await vender({ totalVisto: undefined })).status).toBe(400);
  });
});

describe("quién cobra (corrección 6)", () => {
  it("el preventista, solo si el comercio lo permite; a cuenta corriente vende igual", async () => {
    permisos("calle_autoventa:set", "calle_preventa:set");
    preparar({ preventistaCobra: false });
    expect((await vender()).status).toBe(400);
    expect((await vender({ condicion: "CTA_CTE" })).status).toBe(403);
    nadaGuardado();
    expect((await vender({ condicion: "CTA_CTE", cobro: undefined })).status).toBe(201);
  });

  it.each([[["calle_autoventa:set"]], [["calle_autoventa:set", "calle_reparto:set"]]])("%j cobra siempre", async (p) => {
    permisos(...p);
    preparar({ preventistaCobra: false });
    expect((await vender()).status).toBe(201);
  });
});

describe("GET artículos de la carga", () => {
  const pedir = () => GET(new NextRequest(`${URL_}?clienteId=9`));

  it("trae lo que le queda con el precio del cliente, sin costos", async () => {
    Object.assign(db.articulo, {
      findMany: vi.fn(async ({ where }: { where: { DescuentaStock?: boolean } }) =>
        where.DescuentaStock === false ? [] : [articulo(10)]),
    });
    Object.assign(db.cargaPreventista ?? Object.assign(db, { cargaPreventista: {} }).cargaPreventista, {
      findFirst: vi.fn(async () => ({
        Id: 3n, Numero: 5,
        Renglones: [
          { ArticuloId: 10n, CantidadSalida: "20", CantidadEntregada: "3" },
          { ArticuloId: 11n, CantidadSalida: "5", CantidadEntregada: "5" },
        ],
      })),
    });
    const r = await (await pedir()).json();
    expect(r.carga).toEqual({ id: 3, numero: 5 });
    expect(r.articulos).toHaveLength(1);
    expect(r.articulos[0]).toMatchObject({ id: 10, precioLista: 12_000, sePuedeVender: true });
    expect(JSON.stringify(r)).not.toMatch(/costo/i);
    // Lo que ya vendió entero no se ofrece
    expect(vi.mocked(db.articulo.findMany).mock.calls[0][0].where.Id).toEqual({ in: [10n] });
  });

  it("sin carga abierta lo dice; con la opción apagada, 403", async () => {
    Object.assign(db, { cargaPreventista: { findFirst: vi.fn(async () => null) } });
    expect(await (await pedir()).json()).toEqual({ carga: null, articulos: [], exactoId: null });
    preparar({ autoventa: false });
    expect((await pedir()).status).toBe(403);
  });
});

describe("?validar=true", () => {
  const validar = (cantidad: number) =>
    post({ clienteId: 9, renglones: [{ articuloId: 10, cantidad }] }, "?validar=true");

  it("precios, total y condiciones, sin guardar", async () => {
    preparar({ cliente: { ...CLIENTE_BASE, TieneLimiteCompra: true, MontoMaximoCtaCte: "30000" } });
    const r = await (await validar(3)).json();
    expect(r).toMatchObject({
      puedeGuardar: true, total: 36_000, cliente: { id: 9 },
      renglones: [{ articuloId: 10, precioUnitario: 12_000, enTuCarga: 20 }],
      condiciones: { contado: true, ctaCte: false, credito: 30_000 },
    });
    nadaGuardado();
  });

  it("si no alcanza lo dice en el renglón", async () => {
    const r = await (await validar(21)).json();
    expect(r.puedeGuardar).toBe(false);
    expect(r.renglones[0].error).toContain("Te quedan 20");
  });
});
