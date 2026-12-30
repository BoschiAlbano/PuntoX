/** Cobros, gastos y rendición de la calle, y recibirla en la caja (SPEC-CALLE-003 D3 a D17, PD3 a PD8). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const f = () => vi.fn();
  const tx = {
    $queryRaw: f(),
    $executeRaw: f(),
    rendicionCalle: { count: f(), findFirst: f(), findUniqueOrThrow: f(), findMany: f(), create: f(), update: f(), updateMany: f() },
    perfilProveedor: { findUnique: f(), update: f() },
    usuario: { findFirst: f(), findMany: f() },
    caja: { count: f() },
    sucursal: { findUnique: f() },
    paradaReparto: { findFirst: f(), count: f(), updateMany: f() },
    reparto: { findFirst: f() },
    carteraCliente: { findFirst: f() },
    comprobante: { updateMany: f(), count: f() },
    comprobante_CuentaCorriente: { findFirst: f(), updateMany: f() },
    conceptoGastos: { count: f() },
    gastoCalle: { create: f() },
    gasto: { createManyAndReturn: f() },
    formaPago: { createMany: f() },
    movimientoRendicion: { create: f(), createMany: f() },
    rendicionCalleMedio: { createMany: f() },
    vinculoComercial: { findMany: f() },
  };
  return {
    tx,
    unaSolaVez: f(),
    exigirCaja: f(),
    emitir: f(),
    ingresar: f(),
    flujos: f(),
    numero: f(),
    movimientos: f(),
    notificar: f(),
    notificarAdmins: f(),
    subir: f(),
    borrar: f(),
    firmar: f(),
    consultarSesion: f(),
  };
});
vi.mock("@/DB/prisma", () => ({
  default: { ...m.tx, $transaction: (fn: (tx: unknown) => unknown) => fn(m.tx) },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn(), bloquearClave: vi.fn() }));
vi.mock("./operacion", () => ({ unaSolaVez: m.unaSolaVez }));
vi.mock("@/lib/caja/sesionCaja", async (original) => ({
  ...(await original<object>()),
  exigirCajaParaEscritura: m.exigirCaja,
  consultarSesionCaja: m.consultarSesion,
}));
vi.mock("@/lib/services/comprobantes", () => ({
  emitirReciboARendir: m.emitir,
  ingresarRecibosEnCaja: m.ingresar,
  sumarFlujosACaja: m.flujos,
}));
vi.mock("@/lib/services/contadores", () => ({
  bloquearContador: vi.fn(),
  getNextNumeroComprobante: m.numero,
}));
vi.mock("@/lib/cuentaCorriente", async (original) => ({
  ...(await original<object>()),
  leerMovimientosCtaCte: m.movimientos,
}));
vi.mock("@/lib/notificaciones/notificar", () => ({
  notificarUsuarios: m.notificar,
  notificarAdministradores: m.notificarAdmins,
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: () => ({ upload: m.subir, remove: m.borrar, createSignedUrls: m.firmar }) } }),
}));

import type { ContextoCalle } from "./contexto";
import { cargaMia, paradaMia } from "./cargas";
import { cobrarDeuda, registrarCobroARendir } from "./cobro";
import { registrarGastoCalle } from "./gasto";
import { anularCobroARendir, darCambio, listarRendiciones, recibirRendicion } from "./recibir";
import { loEsperado, rendir } from "./rendicion";

const EFECTIVO = 1, CHEQUE = 3, TRANSFERENCIA = 5;
const ctx = (permissions: string[], isAdministrador = false): ContextoCalle => ({
  tenantId: 7n, usuarioId: 40n, deposito: { id: 2n, nombre: "Casa Central" }, isAdministrador, permissions,
});
const PEDRO = ctx(["calle_reparto:set"]);
const JUAN = ctx(["calle_preventa:set"]);
const LAURA = { tenantId: 7n, usuarioId: 90n };

type Linea = [id: number, tipoPago: number, monto: number];
const cobroLeido = (id: number, lineas: Linea[], extra: object = {}) => ({
  Id: BigInt(id), ClienteId: 9n, FacturaImputadaId: 500n, EsperaFactura: false, PedidoB2BId: null,
  Persona_Cliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } },
  Comprobante: {
    Numero: id, Total: String(lineas.reduce((s, l) => s + l[2], 0)), Fecha: new Date(),
    FormaPago: lineas.map(([Id, TipoPago, Monto]) => ({ Id: BigInt(Id), TipoPago, Monto: String(Monto) })),
  },
  ...extra,
});
/** El contenido de la rendición que lee la base. */
function contiene({ cambio = 0, cobros = [] as object[], nafta = 0 } = {}) {
  m.tx.rendicionCalle.findUniqueOrThrow.mockResolvedValue({
    CambioRecibido: String(cambio),
    Cobros: cobros,
    Gastos: nafta
      ? [{ Id: 5n, ConceptoId: 3n, Monto: String(nafta), Descripcion: null, FotoPath: null, Fecha: new Date(), Concepto: { Descripcion: "Nafta" } }]
      : [],
  });
}
const abierta = (sucursal = 2n) => m.tx.$queryRaw.mockResolvedValue([{ Id: 1n, Numero: 5, SucursalId: sucursal }]);
const estado = (Estado: string) =>
  m.tx.rendicionCalle.findFirst.mockResolvedValue({ Id: 1n, Numero: 5, Estado, UsuarioId: 40n, SucursalId: 2n });
const sesion = (modalidad: string, esResponsable: boolean) =>
  m.exigirCaja.mockResolvedValue({
    caja: { Id: 60n, Usuario_Caja_UsuarioAperturaIdToUsuario: { Nombre: "laura", Persona_Empleado: null } },
    modalidad, esResponsable, capacidades: { operar: true },
  });

beforeEach(() => {
  vi.resetAllMocks();
  m.unaSolaVez.mockImplementation(async (_tx, _ctx, _envio, hacer: () => unknown) => ({ respuesta: await hacer(), repetida: false }));
  m.tx.$queryRaw.mockResolvedValue([]);
  m.tx.$executeRaw.mockResolvedValue(1);
  m.tx.rendicionCalle.create.mockResolvedValue({ Id: 1n });
  m.tx.rendicionCalle.updateMany.mockResolvedValue({ count: 1 });
  m.tx.perfilProveedor.update.mockResolvedValue({ UltimoNumeroRendicion: 5 });
  m.tx.perfilProveedor.findUnique.mockResolvedValue({
    PreventistaCobra: true, ModuloPreventaActivo: true, DepositoPedidosId: 2n, DepositoPedidos: { Nombre: "Casa Central" },
  });
  m.tx.usuario.findFirst.mockResolvedValue({ Id: 40n, Nombre: "pedro", EmpleadoId: 44n, Persona_Empleado: { Persona: { Nombre: "Pedro", Apellido: "" } } });
  m.tx.caja.count.mockResolvedValue(1);
  m.tx.sucursal.findUnique.mockResolvedValue({ Nombre: "Casa Central" });
  m.tx.paradaReparto.count.mockResolvedValue(1);
  m.tx.comprobante.updateMany.mockImplementation(async ({ where }) => ({ count: where.Id.in.length }));
  m.tx.conceptoGastos.count.mockResolvedValue(1);
  m.tx.gastoCalle.create.mockResolvedValue({ Id: 8n });
  m.tx.gasto.createManyAndReturn.mockResolvedValue([{ Id: 70n, Monto: "8000" }]);
  m.tx.vinculoComercial.findMany.mockResolvedValue([{ TiendaTenantId: 30n, PersonaClienteId: 9n, ProveedorTenant: { Nombre: "Norte" } }]);
  m.numero.mockResolvedValue(100);
  m.emitir.mockResolvedValueOnce({ Id: 801n }).mockResolvedValueOnce({ Id: 802n });
  m.movimientos.mockResolvedValue(new Map([["9", [
    { comprobanteId: 500, fecha: new Date("2026-12-01T12:00:00Z"), tipo: "DEBE", monto: 1000, vencimiento: null },
  ]]]));
  m.subir.mockResolvedValue({ error: null });
  m.borrar.mockResolvedValue({ error: null });
  sesion("TURNO_UNICO", true);
  estado("ENTREGADA");
  contiene();
});

describe("lo esperado (D11, PD6)", () => {
  it("efectivo = cambio + cobros en efectivo − gastos, sin errores de coma flotante", () => {
    const r = loEsperado({
      cambio: 20_000,
      cobros: [
        { lineas: [{ id: 1, tipoPago: EFECTIVO, monto: 624_630 }, { id: 2, tipoPago: CHEQUE, monto: 0.1 }] },
        { lineas: [{ id: 3, tipoPago: TRANSFERENCIA, monto: 0.2 }, { id: 4, tipoPago: CHEQUE, monto: 0.2 }] },
      ],
      gastos: [{ monto: 8000 }],
    });
    expect(r).toEqual({
      cobrado: { efectivo: 624_630, cheque: 0.3, transferencia: 0.2, total: 624_630.5 },
      gastado: 8000,
      efectivo: 636_630,
    });
  });
});

describe("solo lo suyo (R5, PD10)", () => {
  it.each([PEDRO, ctx(["*"], true)])("una carga o una parada ajena es 404, también para el administrador", async (quien) => {
    await expect(cargaMia(m.tx as never, quien, 1)).rejects.toMatchObject({ statusCode: 404 });
    await expect(paradaMia(m.tx as never, quien, 1)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.tx.reparto.findFirst.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, ChoferEmpleadoId: 44n });
    expect(m.tx.paradaReparto.findFirst.mock.calls[0][0].where.Reparto).toMatchObject({ TenantId: 7n, ChoferEmpleadoId: 44n });
  });
});

describe("cobrar (D3, D7, R4)", () => {
  const cobro = (monto: number) => ({ monto, formasPago: [{ tipoPago: EFECTIVO, monto }] });
  const pedir = (extra: object = {}) => ({ clave: "envio-0001", clienteId: 9, cobro: cobro(1500), ...extra });
  const base = { tenantId: 7n, usuarioId: 40n, sucursalId: 2n, clienteId: 9n, facturaId: 500n };

  it("el primero abre la rendición; el siguiente usa la misma", async () => {
    await registrarCobroARendir(m.tx as never, { ...base, cobro: cobro(100) });
    expect(m.tx.rendicionCalle.create.mock.calls[0][0].data).toEqual({ TenantId: 7n, UsuarioId: 40n, SucursalId: 2n, Numero: 5 });
    abierta();
    await registrarCobroARendir(m.tx as never, { ...base, cobro: cobro(100) });
    expect(m.tx.rendicionCalle.create).toHaveBeenCalledTimes(1);
    expect(m.exigirCaja).not.toHaveBeenCalled();
  });

  it("aplica hasta lo que debe la factura menos la NC, y el resto sale en otro recibo", async () => {
    const r = await registrarCobroARendir(m.tx as never, { ...base, cobro: cobro(1500), ncPorEmitir: 200 });
    expect(r).toEqual({ aplicadoId: 801, aplicado: 800, excedenteId: 802, excedente: 700 });
    expect(m.emitir.mock.calls[0][1]).toMatchObject({ monto: 800, facturaImputadaId: 500n, rendicionId: 1n, empleadoId: 44n });
    expect(m.emitir.mock.calls[1][1]).toMatchObject({ monto: 700, facturaImputadaId: undefined });
  });

  it("al entregar en el momento: hasta lo entregado espera la factura; el resto sale sin pedido (SPEC-CALLE-002 D18)", async () => {
    const p = { ...base, facturaId: undefined, pedidoId: 55n, esperaHasta: 24_000 };
    const r = await registrarCobroARendir(m.tx as never, { ...p, cobro: cobro(30_000) });
    expect(r).toEqual({ aplicadoId: 801, aplicado: 24_000, excedenteId: 802, excedente: 6000 });
    expect(m.emitir.mock.calls[0][1]).toMatchObject({ monto: 24_000, pedidoId: 55n, esperaFactura: true });
    expect(m.emitir.mock.calls[1][1]).toMatchObject({ monto: 6000 });
    expect(m.emitir.mock.calls[1][1].pedidoId).toBeUndefined();
    expect(m.emitir.mock.calls[1][1].esperaFactura).toBeUndefined();
  });

  it("usa el depósito de la rendición abierta aunque el del perfil haya cambiado", async () => {
    abierta(3n);
    await registrarCobroARendir(m.tx as never, { ...base, cobro: cobro(100) });
    expect(m.emitir.mock.calls[0][1].sucursalId).toBe(3n);
  });

  it("el repartidor cobra a los clientes de sus paradas del día; a otros, 404", async () => {
    await expect(cobrarDeuda(PEDRO, pedir())).resolves.toMatchObject({ excedente: 1500, repetida: false });
    m.tx.paradaReparto.count.mockResolvedValue(0);
    await expect(cobrarDeuda(PEDRO, pedir())).rejects.toMatchObject({ statusCode: 404 });
    expect(m.tx.carteraCliente.findFirst).not.toHaveBeenCalled();
  });

  it("el preventista, a su cartera y solo si el comercio lo permite", async () => {
    await expect(cobrarDeuda(JUAN, pedir())).rejects.toMatchObject({ statusCode: 404 });
    m.tx.carteraCliente.findFirst.mockResolvedValue({ PersonaClienteId: 9n });
    await expect(cobrarDeuda(JUAN, pedir())).resolves.toMatchObject({ excedente: 1500 });
    m.tx.perfilProveedor.findUnique.mockResolvedValue({ PreventistaCobra: false });
    await expect(cobrarDeuda(JUAN, pedir())).rejects.toMatchObject({ statusCode: 403 });
  });

  it("una factura de otro cliente, 400", async () => {
    m.tx.comprobante.count.mockResolvedValue(0);
    await expect(cobrarDeuda(PEDRO, pedir({ facturaId: 999 }))).rejects.toMatchObject({ statusCode: 400 });
    expect(m.emitir).not.toHaveBeenCalled();
  });
});

describe("gasto (D9, PQ4)", () => {
  const gasto = (monto: number) => ({ clave: "envio-0001", conceptoId: 3, monto, descripcion: undefined });

  it("hasta el efectivo que tiene; más, 400 con cuánto tiene", async () => {
    abierta();
    contiene({ cambio: 5000 });
    await expect(registrarGastoCalle(PEDRO, gasto(5000), null)).resolves.toMatchObject({ id: 8 });
    await expect(registrarGastoCalle(PEDRO, gasto(5000.01), null)).rejects.toMatchObject({
      statusCode: 400, message: expect.stringMatching(/^Tenés \$\s?5\.000(,00)? en efectivo/),
    });
  });

  it("sin rendición no tiene efectivo, y no la abre", async () => {
    await expect(registrarGastoCalle(PEDRO, gasto(100), null)).rejects.toMatchObject({ statusCode: 400 });
    expect(m.tx.rendicionCalle.create).not.toHaveBeenCalled();
  });
});

describe("rendir (D11)", () => {
  it("sin caja abierta en el depósito, 409 y sigue abierta", async () => {
    abierta();
    m.tx.caja.count.mockResolvedValue(0);
    await expect(rendir(PEDRO, 100)).rejects.toMatchObject({
      statusCode: 409, message: "No hay caja abierta en Casa Central: rendí cuando la abran",
    });
    expect(m.tx.rendicionCalle.updateMany).not.toHaveBeenCalled();
  });

  it("guarda lo contado y la entrega", async () => {
    abierta();
    contiene({ cambio: 300 });
    await expect(rendir(PEDRO, 250)).resolves.toEqual({ numero: 5, efectivoDeclarado: 250, esperado: 300 });
    expect(m.tx.rendicionCalle.updateMany.mock.calls[0][0]).toMatchObject({
      where: { Estado: "ABIERTA" }, data: { Estado: "ENTREGADA", EfectivoDeclarado: 250 },
    });
  });

  it("sin nada para rendir, 409", async () => {
    await expect(rendir(PEDRO, 0)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("cambio (D10)", () => {
  it("sale de la caja y suma a lo que tiene que devolver", async () => {
    await darCambio(LAURA, { usuarioId: 40, monto: 20_000 });
    expect(m.tx.rendicionCalle.update.mock.calls[0][0].data).toEqual({ CambioRecibido: { increment: 20_000 } });
    expect(m.tx.movimientoRendicion.create.mock.calls[0][0].data).toMatchObject({ Tipo: "CAMBIO", CajaId: 60n, UsuarioCajaId: 90n });
    expect(m.flujos.mock.calls[0][1].flujos).toEqual([{ tipoPago: EFECTIVO, monto: 20_000, esSalida: true }]);
  });

  it("con una rendición abierta de otra sucursal, 409", async () => {
    abierta(3n);
    await expect(darCambio(LAURA, { usuarioId: 40, monto: 1 })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.flujos).not.toHaveBeenCalled();
  });
});

describe("recibir (D12, D15, PQ2, PQ3, R3, R8)", () => {
  const recibir = (extra: object = {}) =>
    recibirRendicion(LAURA, {
      id: 1, accion: "RECIBIR", efectivoRecibido: 0, efectivoEsperado: 0, medios: [],
      observacion: undefined, motivoSinRendir: undefined, ...extra,
    });
  /** Lo que sube o baja un medio en la caja. */
  const neto = (tipoPago: number) =>
    m.flujos.mock.calls[0][1].flujos
      .filter((f: { tipoPago: number }) => f.tipoPago === tipoPago)
      .reduce((s: number, f: { monto: number; esSalida: boolean }) => s + (f.esSalida ? -f.monto : f.monto), 0);
  const movimientos = () => m.tx.movimientoRendicion.createMany.mock.calls[0][0].data;

  it("el ejemplo de la spec: la caja sube lo recibido y queda un faltante de $630", async () => {
    contiene({ cambio: 20_000, nafta: 8000, cobros: [cobroLeido(801, [[1, EFECTIVO, 624_630]])] });
    await expect(recibir({ efectivoEsperado: 636_630, efectivoRecibido: 636_000 })).resolves.toMatchObject({ diferencia: -630 });
    expect(neto(EFECTIVO)).toBe(636_000);
    expect(movimientos()).toEqual([
      expect.objectContaining({ Tipo: "DEVOLUCION_CAMBIO", Monto: 20_000 }),
      expect.objectContaining({ Tipo: "FALTANTE", TipoPago: EFECTIVO, Monto: 630 }),
    ]);
    // A nombre de quien estuvo en la calle, no del cajero
    expect(m.ingresar.mock.calls[0][1]).toMatchObject({ usuarioId: 40n, cajaId: 60n, recibos: [{ id: 801n, monto: 624_630 }] });
    expect(m.tx.gasto.createManyAndReturn.mock.calls[0][0].data[0]).toMatchObject({
      UsuarioId: 40n, CajaId: 60n, ConceptoGastoId: 3n, Descripcion: "Nafta (rendición N.º 5)",
    });
    expect(m.tx.rendicionCalle.updateMany.mock.calls[0][0].data).toMatchObject({
      Estado: "RECIBIDA", EfectivoEsperado: 636_630, EfectivoRecibido: 636_000, Diferencia: -630, CajaId: 60n, UsuarioRecepcionId: 90n,
    });
  });

  it("un sobrante entra a la caja", async () => {
    contiene({ cobros: [cobroLeido(801, [[1, EFECTIVO, 100]])] });
    await recibir({ efectivoEsperado: 100, efectivoRecibido: 150 });
    expect(neto(EFECTIVO)).toBe(150);
    expect(movimientos()).toEqual([expect.objectContaining({ Tipo: "SOBRANTE", Monto: 50 })]);
  });

  it("un cheque que no entregó es faltante de la persona: el recibo queda", async () => {
    contiene({ cobros: [cobroLeido(801, [[1, CHEQUE, 1000], [2, CHEQUE, 500]])] });
    const r = await recibir({ medios: [{ formaPagoId: 1, confirmado: true }, { formaPagoId: 2, confirmado: false }] });
    expect(r.diferencia).toBe(-500);
    expect(neto(CHEQUE)).toBe(1000);
    expect(m.tx.comprobante.updateMany).not.toHaveBeenCalled();
    expect(m.ingresar.mock.calls[0][1].recibos).toHaveLength(1);
  });

  it("una transferencia que no llegó anula el recibo, lo rehace con los otros medios y avisa a los dos", async () => {
    contiene({ cobros: [cobroLeido(800, [[1, EFECTIVO, 300], [2, TRANSFERENCIA, 700]], { PedidoB2BId: 55n })] });
    const r = await recibir({ efectivoEsperado: 300, efectivoRecibido: 300, medios: [{ formaPagoId: 2, confirmado: false }] });
    expect(r).toMatchObject({ diferencia: 0, noAcreditadas: 1 });
    expect(m.tx.comprobante.updateMany.mock.calls[0][0].where.Id.in).toEqual([800n]);
    expect(m.emitir.mock.calls[0][1]).toMatchObject({
      monto: 300, formasPago: [{ tipoPago: EFECTIVO, monto: 300 }], facturaImputadaId: 500n, pedidoId: 55n, usuarioId: 40n,
    });
    expect(m.tx.paradaReparto.updateMany.mock.calls[0][0]).toEqual({ where: { CobroId: 800n, TenantId: 7n }, data: { CobroId: 801n } });
    expect(m.ingresar.mock.calls[0][1].recibos).toEqual([{ id: 801n, numero: 100, clienteId: 9n, monto: 300 }]);
    expect(neto(TRANSFERENCIA)).toBe(0);
    expect(m.notificar.mock.calls[0][1]).toEqual([40n]);
    expect(m.notificar.mock.calls[0][2].mensaje).toContain("700");
    expect(m.notificarAdmins.mock.calls[0][0]).toBe(30n);
  });

  it("con la caja compartida, otra persona no la recibe", async () => {
    sesion("COMPARTIDA", false);
    await expect(recibir()).rejects.toMatchObject({
      statusCode: 403, message: "La rendición la recibe laura, que tiene la caja abierta",
    });
    expect(m.flujos).not.toHaveBeenCalled();
  });

  it("sin caja abierta, 409", async () => {
    m.tx.caja.count.mockResolvedValue(0);
    await expect(recibir()).rejects.toMatchObject({ statusCode: 409, message: "Abrí la caja para recibir la rendición" });
  });

  it("sin rendir pide un motivo, y lo guarda", async () => {
    estado("ABIERTA");
    await expect(recibir()).rejects.toMatchObject({ statusCode: 400 });
    await recibir({ motivoSinRendir: "Perdió el teléfono" });
    expect(m.tx.rendicionCalle.updateMany.mock.calls[0][0].data.MotivoSinRendir).toBe("Perdió el teléfono");
  });

  it("dos veces, 409; de otro comercio, 404", async () => {
    estado("RECIBIDA");
    await expect(recibir()).rejects.toMatchObject({ statusCode: 409, message: "La rendición ya se recibió" });
    m.tx.rendicionCalle.findFirst.mockResolvedValue(null);
    await expect(recibir()).rejects.toMatchObject({ statusCode: 404 });
  });

  it.each([
    ["cambió el efectivo", { efectivoEsperado: 99 }],
    ["falta confirmar un medio", { efectivoEsperado: 100 }],
    ["confirma uno que no es", { efectivoEsperado: 100, medios: [{ formaPagoId: 9, confirmado: true }] }],
  ])("si %s, 409 y no entra nada", async (_t, extra) => {
    contiene({ cobros: [cobroLeido(801, [[1, EFECTIVO, 100], [2, CHEQUE, 50]])] });
    await expect(recibir(extra)).rejects.toMatchObject({ statusCode: 409, details: { motivo: "RENDICION_CAMBIO" } });
    expect(m.ingresar).not.toHaveBeenCalled();
    expect(m.flujos).not.toHaveBeenCalled();
  });
});

describe("listado de la oficina (D12, PQ2)", () => {
  const fila = {
    Id: 1n, Numero: 5, Estado: "ENTREGADA", FechaApertura: new Date(), FechaEntrega: new Date(), FechaRecepcion: null,
    EfectivoDeclarado: "1500", EfectivoRecibido: null, Diferencia: null, Observacion: null, MotivoSinRendir: null,
    Usuario: { Id: 40n, Nombre: "pedro", Persona_Empleado: { Persona: { Nombre: "Pedro", Apellido: "" } } }, UsuarioRecepcion: null,
    CambioRecibido: "2000", Cobros: [],
    Gastos: ["7/ticket.webp", null].map((FotoPath, i) => ({
      Id: BigInt(i + 1), ConceptoId: 3n, Monto: "250", Descripcion: null, FotoPath, Fecha: new Date(), Concepto: { Descripcion: "Nafta" },
    })),
  };
  const listar = () => listarRendiciones(LAURA, { sucursalId: 2n, estados: ["ENTREGADA"], page: 1, limit: 20 });
  beforeEach(() => {
    m.tx.rendicionCalle.findMany.mockResolvedValue([fila]);
    m.tx.rendicionCalle.count.mockResolvedValue(1);
    m.firmar.mockResolvedValue({ data: [{ path: "7/ticket.webp", signedUrl: "https://fotos.example/t" }], error: null });
  });

  it("trae lo esperado, el link de cada ticket y quién recibe si no es esta persona", async () => {
    m.consultarSesion.mockResolvedValue({
      caja: { Id: 60n, Usuario_Caja_UsuarioAperturaIdToUsuario: { Nombre: "laura", Persona_Empleado: null } },
      esResponsable: false, capacidades: { operar: true },
    });
    const r = await listar();
    expect(r.caja).toEqual({ abierta: true, puedeRecibir: false, responsable: "laura" });
    expect(r.data[0]).toMatchObject({ persona: "Pedro", efectivoDeclarado: 1500, esperado: { efectivo: 1500, gastado: 500 } });
    expect(r.data[0].gastos.map((g) => g.ticket)).toEqual(["https://fotos.example/t", null]);
    expect(m.tx.rendicionCalle.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 7n, SucursalId: 2n, Estado: { in: ["ENTREGADA"] },
    });
  });
});

describe("anular un cobro (D16)", () => {
  beforeEach(() => {
    m.tx.comprobante_CuentaCorriente.findFirst.mockResolvedValue({
      Id: 801n, ClienteId: 9n, Persona_Cliente: { Persona: { Nombre: "Don", Apellido: "Pepe" } },
      Comprobante: { Numero: 12, Total: "1000" }, RendicionCalle: { Id: 1n, SucursalId: 2n, UsuarioId: 40n },
    });
  });

  it("da de baja el recibo, deja de esperar la factura y avisa", async () => {
    await anularCobroARendir(LAURA, 801, "Monto equivocado");
    expect(m.tx.comprobante.updateMany.mock.calls[0][0]).toMatchObject({ where: { TenantId: 7n, EstaEliminado: false }, data: { EstaEliminado: true } });
    expect(m.tx.comprobante_CuentaCorriente.updateMany.mock.calls[0][0].data).toMatchObject({
      EsperaFactura: false, MotivoAnulacion: "Monto equivocado", UsuarioAnulacionId: 90n,
    });
    expect(m.notificar).toHaveBeenCalledTimes(1);
    expect(m.notificarAdmins).toHaveBeenCalledTimes(1);
  });

  it("con la rendición recibida, 400; un recibo de la oficina, 404; ya anulado, 409", async () => {
    estado("RECIBIDA");
    await expect(anularCobroARendir(LAURA, 801, "x")).rejects.toMatchObject({ statusCode: 400, message: "La rendición ya se recibió" });
    estado("ABIERTA");
    m.tx.comprobante.updateMany.mockResolvedValue({ count: 0 });
    await expect(anularCobroARendir(LAURA, 801, "x")).rejects.toMatchObject({ statusCode: 409 });
    m.tx.comprobante_CuentaCorriente.findFirst.mockResolvedValue(null);
    await expect(anularCobroARendir(LAURA, 801, "x")).rejects.toMatchObject({ statusCode: 404 });
  });
});
