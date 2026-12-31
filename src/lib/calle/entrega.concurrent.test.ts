/**
 * SPEC-CALLE-002 parte 2, T12 (R9, R12, D9, D16, D17, D19) y SPEC-CALLE-004 T10: cargas, entregas y
 * ventas en el momento a la vez,
 * contra PostgreSQL de prueba y con las funciones reales, también la venta del POS. Solo se simulan
 * los avisos y ARCA.
 *
 * SE SALTEA salvo que exista `CALLE_DB_TESTS=1`, para que `pnpm test` nunca toque la base. Necesita la
 * migración `20261230200000_autoventa`, autorización y la base por el puerto 5432:
 *
 *   CALLE_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run \
 *     src/lib/calle/entrega.concurrent.test.ts
 *
 * Datos: un proveedor con un preventista y un cliente, con un nombre único por corrida. Al terminar se
 * borran, también si algo falla, siempre por el id de ese comercio.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { fechaStringADb } from "@/lib/utils/rangoFechas";
import type { ContextoCalle } from "./contexto";

const ACTIVO = process.env.CALLE_DB_TESTS === "1";
const TIMEOUT = 90_000;
/** Las carreras se repiten: una sola vuelta puede no cruzarse. */
const RONDAS = [1, 2, 3];

vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.CALLE_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=10&pool_timeout=30`;
  }
});
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
  notificarUsuarios: vi.fn(async () => undefined),
}));
vi.mock("@/lib/supabase/serviceClient", () => ({ getSupabaseServiceClient: vi.fn(() => ({})) }));
// Ninguna venta de prueba pide CAE a ARCA
vi.mock("@/lib/services/facturacion.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/facturacion.service")>()),
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
}));

let prisma: typeof import("@/DB/prisma").default;
const M = {} as {
  cargas: typeof import("./cargaPreventista");
  entrega: typeof import("./entrega");
  autoventa: typeof import("./autoventa");
  pedido: typeof import("./pedido");
  pedidos: typeof import("@/lib/pedidos/crearPedido");
  facturar: typeof import("@/lib/pedidos/facturarPedido");
  venta: typeof import("@/lib/ventas/crearVenta");
  comprobantes: typeof import("@/lib/services/comprobantes");
  handler: typeof import("@/lib/errors/handler");
};

/** Único por corrida: identifica lo que se borra al final. */
const COMERCIO = `CALLE-002 entregas ${Date.now().toString(36)}`;
const PRECIO = 100;
const COSTO = 60;

const F = { tenant: 0n, deposito: 0n, preventista: 0n, cajero: 0n, empleadoCajero: 0n, cliente: 0n, articulo: 0n };
const ctx = (): ContextoCalle => ({
  tenantId: F.tenant,
  usuarioId: F.preventista,
  deposito: { id: F.deposito, nombre: "Central" },
  isAdministrador: false,
  permissions: ["calle_preventa:set", "calle_autoventa:set"],
});
const oficina = () => ({ tenantId: F.tenant, usuarioId: F.cajero, sucursalId: F.deposito });

/* ------------------------------ Datos ------------------------------ */

async function crearDatos() {
  const [plan, localidad, iva, condicionIva, perfiles] = await Promise.all([
    prisma.planSaaS.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.iva.findFirstOrThrow({ where: { EstaEliminado: false }, orderBy: { Id: "asc" } }),
    prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    import("@/lib/preventa/perfiles"),
  ]);
  await prisma.$transaction(
    async (tx) => {
      const { Id: TenantId } = await tx.tenant.create({
        data: { Nombre: COMERCIO, Tipo: "PROVEEDOR", PlanId: plan.Id, OnboardingCompleto: true },
      });
      const { Id: DepositoPedidosId } = await tx.sucursal.create({
        data: { TenantId, Nombre: "Central", EsPrincipal: true },
      });
      F.tenant = TenantId;
      F.deposito = DepositoPedidosId;
      await tx.perfilProveedor.create({
        data: {
          TenantId, DepositoPedidosId, ModuloPreventaActivo: true, AceptaContraEntrega: true, EntregaEnCalle: true,
          PreventistaCobra: true, Autoventa: true,
        },
      });
      await tx.configuracion.create({
        data: {
          TenantId, RazonSocial: "CALLE-002 SRL", Cuit: "20111111112", Direccion: "Prueba 123",
          LocalidadId: localidad.Id, FacturaDescuentaStock: true, PresupuestoDescuentaStock: false,
          RemitoDescuentaStock: false, ActualizaCostoDesdeCompra: false, ModificaPrecioVentaDesdeCompra: false,
          Imprimir: false, TipoFormaPagoPorDefectoVenta: 1, TipoFormaPagoPorDefectoCompra: 1,
          UnificarRenglonesIngresarMismoProducto: false, IngresoManualCajaInicial: true, PuestoCajaSeparado: false,
          ActivarRetiroDeCaja: false, MontoMaximoRetiroCaja: 0, ActivarBascula: false, EtiquetaPorPeso: false,
          EstaEliminado: false, NotificacionesStockBajo: false,
        },
      });
      const comun = { TenantId, EstaEliminado: false };
      const persona = (Nombre: string) =>
        tx.persona.create({
          data: { ...comun, Nombre, Apellido: "CALLE-002", Direccion: "Prueba", LocalidadId: localidad.Id },
        });
      const empleado = async (nombre: string, Legajo: number) => {
        const { Id: EmpleadoId } = await persona(nombre);
        await tx.persona_Empleado.create({ data: { Id: EmpleadoId, Legajo } });
        const usuario = await tx.usuario.create({
          data: {
            ...comun, EmpleadoId, Nombre: `calle002e${Legajo}_${Date.now().toString(36)}`, EstaBloqueado: false,
            AuthUserId: randomUUID(),
          },
        });
        return { usuario: usuario.Id, empleado: EmpleadoId };
      };
      F.preventista = (await empleado("Preventista", 1)).usuario;
      // El preventista no opera la caja: vende y factura otra persona
      ({ usuario: F.cajero, empleado: F.empleadoCajero } = await empleado("Cajero", 2));
      const administrador = await tx.perfiles.create({
        data: { ...comun, Descripcion: "Administrador", Tipo: "ADMINISTRADOR" },
      });
      await tx.perfilUsuario.create({ data: { TenantId, Perfil_Id: administrador.Id, Usuario_Id: F.cajero } });
      await perfiles.asegurarPerfilesPreventa(tx, TenantId);
      const perfil = await tx.perfiles.findFirstOrThrow({ where: { TenantId, Clave: "PREVENTISTA" } });
      await tx.perfilUsuario.create({ data: { Usuario_Id: F.preventista, Perfil_Id: perfil.Id, TenantId } });

      const lista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Lista", PorDefecto: true } });
      F.cliente = (await persona("Cliente")).Id;
      await tx.persona_Cliente.create({
        data: {
          Id: F.cliente, CondicionIvaId: condicionIva.Id, ActivarCtaCte: false, TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0, ListaPrecioId: lista.Id,
        },
      });
      await tx.carteraCliente.create({
        data: {
          PersonaClienteId: F.cliente, TenantId, PreventistaUsuarioId: F.preventista,
          DiasVisita: [1, 2, 3, 4, 5, 6, 7], FechaReferencia: fechaStringADb(hoyArgentina()),
        },
      });
      const catalogo = { ...comun, Descripcion: "CALLE-002" };
      const marca = await tx.marca.create({ data: catalogo });
      const rubro = await tx.rubro.create({ data: catalogo });
      const unidad = await tx.unidadMedida.create({ data: catalogo });
      F.articulo = (
        await tx.articulo.create({
          data: {
            ...comun, MarcaId: marca.Id, RubroId: rubro.Id, UnidadMedidaId: unidad.Id, IvaId: iva.Id, Codigo: 1,
            CodigoBarra: "CALLE002E-1", Descripcion: "Artículo CALLE-002", ActivarLimiteVenta: false, LimiteVenta: 0,
            ActivarHoraVenta: false, HoraLimiteVentaDesde: new Date(0), HoraLimiteVentaHasta: new Date(0),
            PermiteStockNegativo: false, DescuentaStock: true, StockMinimo: 0, VencimientoDias: 0, PrecioCosto: COSTO,
          },
        })
      ).Id;
      await tx.precioLista.create({
        data: {
          TenantId, ArticuloId: F.articulo, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: PRECIO,
        },
      });
      await tx.articuloStock.create({
        data: { TenantId, ArticuloId: F.articulo, SucursalId: DepositoPedidosId, Stock: 0 },
      });
      await tx.publicacionArticulo.create({
        data: { TenantId, ArticuloId: F.articulo, PermitePedirSinStock: false },
      });
      const caja = Object.fromEntries(
        ["Efectivo", "Tarjeta", "Cheque", "CtaCte", "Transf"].flatMap((m) => [
          [`TotalEntrada${m}`, 0], [`TotalSalida${m}`, 0],
        ]),
      );
      await tx.caja.create({
        data: {
          ...caja, UsuarioAperturaId: F.cajero, MontoInicial: 0, FechaApertura: new Date(), EstaEliminado: false,
          TenantId, SucursalId: DepositoPedidosId, ModalidadCaja: "TURNO_UNICO",
        } as never,
      });
    },
    { timeout: 60_000, maxWait: 20_000 },
  );
}

/** Deja el depósito con ese stock, sin cargas, pedidos ni comprobantes. La caja queda abierta. */
async function limpiar(Stock: number) {
  if (!F.tenant) throw new Error("Falta el comercio de prueba");
  const TenantId = F.tenant;
  const where = { TenantId };
  const ProveedorTenantId = TenantId;
  await prisma.operacionCalle.deleteMany({ where });
  await prisma.visita.deleteMany({ where });
  await prisma.pedidoB2BEvento.deleteMany({ where: { Pedido: { ProveedorTenantId } } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId } } });
  const comprobante = { Comprobante: where };
  await prisma.formaPago_CtaCte.deleteMany({ where: { FormaPago: where } });
  await prisma.comprobante_CuentaCorriente.deleteMany({ where: comprobante });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId } });
  await prisma.cargaPreventista.deleteMany({ where });
  await prisma.rendicionCalle.deleteMany({ where });
  await prisma.movimiento_CuentaCorriente.deleteMany({ where: { Movimiento: where } });
  await prisma.formaPago.deleteMany({ where });
  await prisma.movimiento.deleteMany({ where });
  await prisma.detalleCaja.deleteMany({ where });
  await prisma.detalleComprobante.deleteMany({ where });
  await prisma.enlaceComprobante.deleteMany({ where });
  await prisma.comprobante_Factura.deleteMany({ where: comprobante });
  await prisma.comprobante_Presupuesto.deleteMany({ where: comprobante });
  await prisma.comprobante_Remito.deleteMany({ where: comprobante });
  await prisma.comprobante.deleteMany({ where });
  await prisma.bajaArticulo.deleteMany({ where });
  await prisma.articuloStock.updateMany({
    where, data: { Stock, CantidadReservada: 0, CantidadEnCalle: 0 },
  });
}

async function borrarDatos() {
  // Por el nombre único: también sirve si la creación falló a la mitad (es una sola transacción)
  const comercio = await prisma.tenant.findFirst({ where: { Nombre: COMERCIO }, select: { Id: true } });
  if (!comercio) return;
  const where = { TenantId: comercio.Id };
  F.tenant = comercio.Id;
  await limpiar(0);
  await prisma.caja.deleteMany({ where });
  await prisma.contador.deleteMany({ where });
  await prisma.motivoBajas.deleteMany({ where });
  await prisma.notificacion.deleteMany({ where });
  await prisma.carteraCliente.deleteMany({ where });
  await prisma.publicacionArticulo.deleteMany({ where });
  await prisma.precioLista.deleteMany({ where });
  await prisma.articuloStock.deleteMany({ where });
  await prisma.articulo.deleteMany({ where });
  await prisma.marca.deleteMany({ where });
  await prisma.rubro.deleteMany({ where });
  await prisma.unidadMedida.deleteMany({ where });
  await prisma.configuracion.deleteMany({ where });
  await prisma.perfilProveedor.deleteMany({ where });
  await prisma.perfilUsuario.deleteMany({ where });
  await prisma.perfilPermiso.deleteMany({ where });
  await prisma.usuario.deleteMany({ where });
  await prisma.perfiles.deleteMany({ where });
  await prisma.persona_Empleado.deleteMany({ where: { Persona: where } });
  await prisma.persona_Cliente.deleteMany({ where: { Persona: where } });
  await prisma.persona.deleteMany({ where });
  await prisma.listaPrecio.deleteMany({ where });
  await prisma.sucursal.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { Id: comercio.Id, Nombre: COMERCIO } });
  expect(await prisma.tenant.count({ where: { Nombre: COMERCIO } }), "quedaron datos de prueba").toBe(0);
}

/* ------------------------------ Acciones ------------------------------ */

interface Resultado<T> {
  status: number;
  message?: string;
  valor?: T;
}

/** Responde como la ruta. Si venció la espera de un lock no se guardó nada: reintenta, como la persona. */
async function correr<T>(fn: () => Promise<T>, reintentos = 2): Promise<Resultado<T>> {
  try {
    return { status: 200, valor: await fn() };
  } catch (error) {
    const texto = `${(error as { code?: string }).code} ${String(error)}`;
    expect(texto, "deadlock").not.toMatch(/P2034|40P01|deadlock/i);
    const res = M.handler.handleError(error);
    const { message, details } = (await res.json()).error;
    if (details?.motivo === "CONCURRENCIA" && reintentos > 0) return correr(fn, reintentos - 1);
    expect(res.status, `error inesperado: ${texto}`).toBeLessThan(500);
    // Sin permiso no hay carrera: la prueba pasaría sin probar nada
    expect(res.status, message).not.toBe(403);
    return { status: res.status, message };
  }
}

const articuloId = () => Number(F.articulo);
const salida = (cantidad: number, clave: string = randomUUID()) =>
  correr(() =>
    M.cargas.registrarSalida(oficina(), {
      clave, preventistaUsuarioId: Number(F.preventista), renglones: [{ articuloId: articuloId(), cantidad }],
    }),
  );
const vuelta = (id: number, cantidadVuelta: number) =>
  correr(() =>
    M.cargas.registrarVuelta(oficina(), {
      id, accion: "VUELTA", renglones: [{ articuloId: articuloId(), cantidadVuelta }],
    }),
  );
const entregar = (id: number, detalleId: number, cantidad: number, clave: string, cobrado = 0) =>
  correr(() =>
    M.entrega.entregarPedido(ctx(), id, {
      accion: "ENTREGAR", clave, renglones: [{ detalleId, cantidad }], quierePapeles: false,
      cobro: cobrado > 0
        ? ({ monto: cobrado, formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: cobrado }] } as never)
        : undefined,
    }),
  );
const deshacer = (id: number, pedidoId: number) =>
  correr(() => M.entrega.deshacerEntrega(oficina(), { id, pedidoId }));

/** Vende `cantidad` de la carga: al contado, cobrando todo, o a cuenta corriente. */
const autoventa = (cantidad: number, clave: string, condicion: "CONTADO" | "CTA_CTE" = "CONTADO") =>
  correr(() => {
    const total = PRECIO * cantidad;
    return M.autoventa.registrarAutoventa(ctx(), {
      clave, clienteId: Number(F.cliente), renglones: [{ articuloId: articuloId(), cantidad }], condicion,
      cobro: condicion === "CONTADO"
        ? ({ monto: total, formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }] } as never)
        : undefined,
      quierePapeles: false, totalVisto: total,
    });
  });

function datosVenta(cantidad: number, tipoPago: number) {
  const total = PRECIO * cantidad;
  return M.comprobantes.createComprobanteBaseSchema.parse({
    tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    clienteId: Number(F.cliente),
    descuento: 0,
    detalles: [
      {
        articuloId: articuloId(), codigo: "1", descripcion: "Artículo CALLE-002", cantidad, precio: PRECIO, iva: 21,
        subtotal: total, costo: 0,
      },
    ],
    formasPago: [{ tipoPago, monto: total }],
  });
}
const vender = (cantidad: number) =>
  correr(() =>
    M.venta.crearVenta({
      tenantId: F.tenant, usuarioId: F.cajero, empleadoId: F.empleadoCajero, sucursalId: F.deposito,
      datos: datosVenta(cantidad, TIPO_PAGO.EFECTIVO), opciones: { descuentaStock: true },
    }),
  );
/** Como `POST /api/comprobantes` con `pedidoB2BId`, sin la ruta. */
const facturar = (pedidoId: number, cantidad: number) =>
  correr(async () => {
    const datos = datosVenta(cantidad, TIPO_PAGO.CUENTA_CORRIENTE);
    const { opciones, alConfirmar } = await M.facturar.prepararVentaPedido(prisma, {
      tenantId: F.tenant, usuarioId: F.cajero, sucursalId: F.deposito, pedidoId, datosVenta: datos,
    });
    return M.venta.crearVenta({
      tenantId: F.tenant, usuarioId: F.cajero, empleadoId: F.empleadoCajero, sucursalId: F.deposito, datos, opciones,
      alConfirmar,
    });
  });

/** Sale una carga de `enCarga` y se toma un pedido de `cantidad`, sin entregar. */
async function preparar(stock: number, enCarga: number, cantidad: number) {
  await limpiar(stock);
  const carga = await salida(enCarga);
  expect(carga.status, carga.message).toBe(200);
  const envio = await correr(() =>
    M.pedido.enviarPedidoCalle(ctx(), {
      clave: randomUUID(), clienteId: Number(F.cliente), renglones: [{ articuloId: articuloId(), cantidad }],
      condicionPago: "CONTRA_ENTREGA", formaEntrega: "REPARTO", notas: undefined,
    }),
  );
  expect(envio.status, envio.message).toBe(200);
  const id = envio.valor!.id;
  const { Id } = await prisma.detallePedidoB2B.findFirstOrThrow({ where: { PedidoId: BigInt(id) } });
  return { cargaId: carga.valor!.id, id, detalleId: Number(Id) };
}

/* ------------------------------ Lecturas ------------------------------ */

const pedidoDe = (id: number) => prisma.pedidoB2B.findUniqueOrThrow({ where: { Id: BigInt(id) } });
const remitos = () =>
  prisma.comprobante.count({
    where: { TenantId: F.tenant, TipoComprobante: TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA, EstaEliminado: false },
  });

/** Stock, reservado y en la calle. Nada negativo, y cada cosa coincide con los pedidos y las cargas. */
async function existencias() {
  const [fila, reservado, renglones] = await Promise.all([
    prisma.articuloStock.findFirstOrThrow({ where: { TenantId: F.tenant } }),
    prisma.detallePedidoB2B.aggregate({
      _sum: { CantidadReservada: true }, where: { Pedido: { ProveedorTenantId: F.tenant } },
    }),
    prisma.cargaPreventistaRenglon.findMany({ where: { Carga: { TenantId: F.tenant, Estado: "ABIERTA" } } }),
  ]);
  const stock = Number(fila.Stock);
  const reservada = Number(fila.CantidadReservada);
  const enCalle = Number(fila.CantidadEnCalle);
  expect(Math.min(stock, reservada, enCalle, stock - reservada - enCalle), "algo quedó negativo").toBeGreaterThanOrEqual(0);
  expect(reservada, "la reserva no coincide con los pedidos").toBe(Number(reservado._sum.CantidadReservada ?? 0));
  expect(enCalle, "lo que está en la calle no coincide con las cargas").toBe(
    renglones.reduce((s, r) => s + Number(r.CantidadSalida) - Number(r.CantidadEntregada), 0),
  );
  return { stock, reservada, enCalle };
}

/* ------------------------------ Casos ------------------------------ */

describe.skipIf(!ACTIVO)("SPEC-CALLE-002 parte 2: a la vez, en PostgreSQL", () => {
  beforeAll(async () => {
    prisma = (await import("@/DB/prisma")).default;
    M.cargas = await import("./cargaPreventista");
    M.entrega = await import("./entrega");
    M.autoventa = await import("./autoventa");
    M.pedido = await import("./pedido");
    M.pedidos = await import("@/lib/pedidos/crearPedido");
    M.facturar = await import("@/lib/pedidos/facturarPedido");
    M.venta = await import("@/lib/ventas/crearVenta");
    M.comprobantes = await import("@/lib/services/comprobantes");
    M.handler = await import("@/lib/errors/handler");
    await crearDatos();
  }, TIMEOUT);
  beforeEach(() => limpiar(20), TIMEOUT);
  afterAll(async () => {
    await borrarDatos();
    await prisma.$disconnect();
  }, TIMEOUT);

  it("dos salidas por el último stock: sale una, y queda una sola carga abierta", async () => {
    const res = await Promise.all([salida(15), salida(15)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 400]);
    expect(await existencias()).toEqual({ stock: 20, reservada: 0, enCalle: 15 });
    expect(await prisma.cargaPreventista.count({ where: { TenantId: F.tenant } })).toBe(1);
  }, TIMEOUT);

  it("dos salidas que entran las dos van a la misma carga", async () => {
    const res = await Promise.all([salida(8), salida(8)]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200]);
    expect(new Set(res.map((r) => r.valor!.id)).size).toBe(1);
    expect((await existencias()).enCalle).toBe(16);
  }, TIMEOUT);

  it("la misma salida enviada dos veces sale una sola vez", async () => {
    const res = await Promise.all([salida(8, "salida-repetida"), salida(8, "salida-repetida")]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200]);
    expect((await existencias()).enCalle).toBe(8);
  }, TIMEOUT);

  it("una salida contra una venta del POS por lo mismo: gana una sola", async () => {
    for (const ronda of RONDAS) {
      await limpiar(20);
      const [carga, venta] = await Promise.all([salida(15), vender(15)]);
      const ok = [carga, venta].filter((r) => r.status === 200);
      expect(ok, `ronda ${ronda}: ${carga.message} / ${venta.message}`).toHaveLength(1);
      expect(await existencias()).toEqual(
        carga.status === 200 ? { stock: 20, reservada: 0, enCalle: 15 } : { stock: 5, reservada: 0, enCalle: 0 },
      );
    }
  }, TIMEOUT);

  it("la misma entrega dos veces: un remito y un cobro; con otra clave, 'Ya estaba entregado'", async () => {
    const { id, detalleId } = await preparar(20, 10, 6);
    const res = await Promise.all([
      entregar(id, detalleId, 6, "entrega-igual", 600),
      entregar(id, detalleId, 6, "entrega-igual", 600),
    ]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200]);
    const otra = await entregar(id, detalleId, 6, "entrega-distinta", 600);
    expect(otra).toMatchObject({ status: 409, message: expect.stringContaining("Ya estaba entregado") });
    expect(await remitos()).toBe(1);
    expect(
      await prisma.comprobante_CuentaCorriente.count({ where: { PedidoB2BId: BigInt(id) } }),
    ).toBe(1);
    expect(await existencias()).toEqual({ stock: 20, reservada: 6, enCalle: 4 });
  }, TIMEOUT);

  it("dos claves distintas a la vez: entra una sola entrega", async () => {
    const { id, detalleId } = await preparar(20, 10, 6);
    const res = await Promise.all([
      entregar(id, detalleId, 6, "entrega-uno"),
      entregar(id, detalleId, 6, "entrega-dos"),
    ]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 409]);
    expect(await remitos()).toBe(1);
    expect((await existencias()).enCalle).toBe(4);
  }, TIMEOUT);

  it("entregar y facturar a la vez: el stock baja una sola vez y el estado cierra", async () => {
    for (const ronda of RONDAS) {
      const { id, detalleId } = await preparar(20, 10, 6);
      const [entrega, factura] = await Promise.all([
        entregar(id, detalleId, 6, `con-factura-${ronda}`),
        facturar(id, 6),
      ]);
      const detalle = `ronda ${ronda}: ${entrega.message} / ${factura.message}`;
      const pedido = await pedidoDe(id);
      const existe = await existencias();
      if (entrega.status === 200) {
        expect(pedido.EntregadoEnCalle, detalle).toBe(true);
        expect(existe.enCalle, detalle).toBe(4);
        // Si la caja lo leyó antes de la entrega, tiene que volver a abrirlo
        expect([200, 409], detalle).toContain(factura.status);
        expect(pedido.Estado, detalle).toBe(factura.status === 200 ? "ENTREGADO" : "PENDIENTE");
      } else {
        expect([entrega.status, factura.status], detalle).toEqual([409, 200]);
        expect(pedido.Estado, detalle).toBe("FACTURADO");
        expect(existe.enCalle, detalle).toBe(10);
      }
      expect([existe.stock, existe.reservada], detalle).toEqual(factura.status === 200 ? [14, 0] : [20, 6]);
    }
  }, TIMEOUT);

  it("entregar y rechazar a la vez: gana uno solo", async () => {
    for (const ronda of RONDAS) {
      const { id, detalleId } = await preparar(20, 10, 6);
      const [entrega, rechazo] = await Promise.all([
        entregar(id, detalleId, 6, `con-rechazo-${ronda}`),
        correr(() =>
          M.pedidos.rechazarPedido(prisma, {
            proveedorTenantId: F.tenant, pedidoId: id, usuarioId: F.preventista, motivo: "Prueba",
          }),
        ),
      ]);
      const detalle = `ronda ${ronda}: ${entrega.message} / ${rechazo.message}`;
      expect([entrega, rechazo].filter((r) => r.status === 200), detalle).toHaveLength(1);
      expect((await pedidoDe(id)).Estado, detalle).toBe(entrega.status === 200 ? "PENDIENTE" : "RECHAZADO");
      expect(await existencias(), detalle).toEqual(
        entrega.status === 200
          ? { stock: 20, reservada: 6, enCalle: 4 }
          : { stock: 20, reservada: 0, enCalle: 10 },
      );
    }
  }, TIMEOUT);

  it("entregar mientras se registra la vuelta: no se pierde ni se inventa mercadería", async () => {
    for (const ronda of RONDAS) {
      const { cargaId, id, detalleId } = await preparar(20, 10, 6);
      // La oficina cuenta las 10 que salieron
      const [entrega, regreso] = await Promise.all([
        entregar(id, detalleId, 6, `con-vuelta-${ronda}`),
        vuelta(cargaId, 10),
      ]);
      const detalle = `ronda ${ronda}: ${entrega.message} / ${regreso.message}`;
      // Con la entrega adentro, contar 10 es "vuelve de más" y se avisa
      expect([entrega, regreso].filter((r) => r.status === 200), detalle).toHaveLength(1);
      expect(await existencias(), detalle).toEqual(
        entrega.status === 200
          ? { stock: 20, reservada: 6, enCalle: 4 }
          : { stock: 20, reservada: 6, enCalle: 0 },
      );
    }
  }, TIMEOUT);

  it("dos vueltas a la vez con un faltante: una sola baja", async () => {
    const { valor } = await salida(10);
    const res = await Promise.all([vuelta(valor!.id, 9), vuelta(valor!.id, 9)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 409]);
    expect(await prisma.bajaArticulo.count({ where: { TenantId: F.tenant } })).toBe(1);
    expect(await existencias()).toEqual({ stock: 19, reservada: 0, enCalle: 0 });
  }, TIMEOUT);

  it("deshacer y facturar a la vez: gana uno solo", async () => {
    for (const ronda of RONDAS) {
      const { cargaId, id, detalleId } = await preparar(20, 10, 6);
      const previa = await entregar(id, detalleId, 6, `por-deshacer-${ronda}`, 600);
      expect(previa.status, previa.message).toBe(200);
      const [atras, factura] = await Promise.all([deshacer(cargaId, id), facturar(id, 6)]);
      const detalle = `ronda ${ronda}: ${atras.message} / ${factura.message}`;
      expect([atras, factura].filter((r) => r.status === 200), detalle).toHaveLength(1);
      const pedido = await pedidoDe(id);
      expect([pedido.Estado, pedido.EntregadoEnCalle], detalle).toEqual(
        factura.status === 200 ? ["ENTREGADO", true] : ["PENDIENTE", false],
      );
      expect(await remitos(), detalle).toBe(factura.status === 200 ? 1 : 0);
      expect(await existencias(), detalle).toEqual(
        factura.status === 200
          ? { stock: 14, reservada: 0, enCalle: 4 }
          : { stock: 20, reservada: 6, enCalle: 10 },
      );
    }
  }, TIMEOUT);

  /* ------------------------------ Autoventa (SPEC-CALLE-004) ------------------------------ */

  const ventas = () =>
    prisma.pedidoB2B.count({ where: { ProveedorTenantId: F.tenant, Origen: "AUTOVENTA", Estado: "PENDIENTE" } });

  it("la misma autoventa dos veces a la vez: una venta, un remito y un recibo (R7)", async () => {
    await salida(10);
    const res = await Promise.all([autoventa(6, "autoventa-igual"), autoventa(6, "autoventa-igual")]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200]);
    expect(new Set(res.map((r) => r.valor!.pedidoId)).size).toBe(1);
    expect([await ventas(), await remitos()]).toEqual([1, 1]);
    expect(await prisma.comprobante_CuentaCorriente.count({ where: { Comprobante: { TenantId: F.tenant } } })).toBe(1);
    expect(await existencias()).toEqual({ stock: 20, reservada: 6, enCalle: 4 });
  }, TIMEOUT);

  it("vender y entregar a la vez las últimas unidades: gana una sola", async () => {
    for (const ronda of RONDAS) {
      const { id, detalleId } = await preparar(20, 10, 6);
      const [venta, entrega] = await Promise.all([
        autoventa(6, `venta-ultimas-${ronda}`),
        entregar(id, detalleId, 6, `entrega-ultimas-${ronda}`),
      ]);
      const detalle = `ronda ${ronda}: ${venta.message} / ${entrega.message}`;
      expect([venta, entrega].filter((r) => r.status === 200), detalle).toHaveLength(1);
      // El pedido conserva su reserva; si ganó la venta, se suma la suya
      expect(await existencias(), detalle).toEqual({
        stock: 20, reservada: venta.status === 200 ? 12 : 6, enCalle: 4,
      });
    }
  }, TIMEOUT);

  it("dos ventas a cuenta corriente que juntas pasan el crédito: entra una", async () => {
    const credito = (data: object) => prisma.persona_Cliente.update({ where: { Id: F.cliente }, data });
    await credito({ ActivarCtaCte: true, TieneLimiteCompra: true, MontoMaximoCtaCte: 1000 });
    try {
      for (const ronda of RONDAS) {
        await limpiar(20);
        await salida(15);
        const res = await Promise.all([
          autoventa(6, `credito-uno-${ronda}`, "CTA_CTE"), autoventa(6, `credito-dos-${ronda}`, "CTA_CTE"),
        ]);
        expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 400]);
        expect(res.find((r) => r.status === 400)!.message).toContain("Solo al contado");
        expect(await existencias()).toEqual({ stock: 20, reservada: 6, enCalle: 9 });
      }
    } finally {
      await credito({ ActivarCtaCte: false, TieneLimiteCompra: false, MontoMaximoCtaCte: 0 });
    }
  }, TIMEOUT);

  it("vender mientras se registra la vuelta: gana una sola y el stock cuadra", async () => {
    for (const ronda of RONDAS) {
      await limpiar(20);
      const { valor } = await salida(10);
      const [venta, regreso] = await Promise.all([autoventa(6, `venta-vuelta-${ronda}`), vuelta(valor!.id, 10)]);
      const detalle = `ronda ${ronda}: ${venta.message} / ${regreso.message}`;
      expect([venta, regreso].filter((r) => r.status === 200), detalle).toHaveLength(1);
      expect(await existencias(), detalle).toEqual(
        venta.status === 200 ? { stock: 20, reservada: 6, enCalle: 4 } : { stock: 20, reservada: 0, enCalle: 0 },
      );
    }
  }, TIMEOUT);

  it("deshacer y facturar una autoventa a la vez: gana uno solo; deshecha, queda cancelada", async () => {
    for (const ronda of RONDAS) {
      await limpiar(20);
      const carga = await salida(10);
      const venta = await autoventa(6, `venta-deshacer-${ronda}`);
      expect(venta.status, venta.message).toBe(200);
      const id = venta.valor!.pedidoId;
      const [atras, factura] = await Promise.all([deshacer(carga.valor!.id, id), facturar(id, 6)]);
      const detalle = `ronda ${ronda}: ${atras.message} / ${factura.message}`;
      expect([atras, factura].filter((r) => r.status === 200), detalle).toHaveLength(1);
      expect((await pedidoDe(id)).Estado, detalle).toBe(factura.status === 200 ? "ENTREGADO" : "CANCELADO");
      expect(await remitos(), detalle).toBe(factura.status === 200 ? 1 : 0);
      expect(await existencias(), detalle).toEqual(
        factura.status === 200
          ? { stock: 14, reservada: 0, enCalle: 4 }
          : { stock: 20, reservada: 0, enCalle: 10 },
      );
    }
  }, TIMEOUT);
});
