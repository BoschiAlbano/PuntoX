/**
 * SPEC-PREC-001 T11 (R1 a R4, R7, D6 a D8, D10, C2, C5, C7 a C9): cambios de precio contra PostgreSQL
 * de prueba, con las funciones reales. No se simula ningún resultado: la sesión de las dos rutas de
 * borrado es fija y el mock de `isConcurrencyError` llama al real y anota los choques, porque la
 * aplicación por lotes los reintenta y un deadlock quedaría escondido.
 *
 * SE SALTEA salvo que exista `PRECIOS_DB_TESTS=1`, para que `pnpm test` nunca toque la base. Con
 * autorización, la migración `cambios_precio` aplicada y la base por el puerto 5432 (por el 6543 la
 * latencia vence los locks):
 *
 *   PRECIOS_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run \
 *     src/lib/precios/cambios.concurrent.test.ts
 *
 * `PRECIOS_DB_RENGLONES` baja el volumen de la medición (por defecto, 30.000 renglones).
 *
 * Datos: comercios con un nombre único por corrida. Al terminar se borran, también si algo falla,
 * siempre por los ids de esos comercios. La tarea diaria recorre TODOS los comercios de la base: acá
 * se corre como si fuera el 10/02/2001, así que solo encuentra los cambios que este archivo pasa a
 * esa fecha. Antes de cada corrida se comprueba que no haya ninguno ajeno.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Prisma } from "../../../prisma/generated/prisma";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { fechaArgentina, fechaStringADb, sumarDias } from "@/lib/utils/rangoFechas";
import {
  actualizarPreciosMasivoSchema,
  type ActualizarPreciosMasivoInput,
} from "@/lib/validations/actualizar-precios.schema";

const ACTIVO = process.env.PRECIOS_DB_TESTS === "1";
const TIMEOUT = 180_000;
const TIMEOUT_VOLUMEN = 900_000;
const RENGLONES_MAX = Math.max(3, Number(process.env.PRECIOS_DB_RENGLONES) || 30_000);

const { choques, sesion } = vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.PRECIOS_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=12&pool_timeout=30`;
  }
  return { choques: [] as string[], sesion: { actual: null as unknown } };
});
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn(async () => sesion.actual) }));
vi.mock("@/lib/supabase/serviceClient", () => ({ getSupabaseServiceClient: vi.fn(() => ({})) }));
// Corre suelta después de la compra: podría quedar en curso al borrar los datos
vi.mock("@/lib/services/notificaciones", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notificaciones")>()),
  resolveStockNotifications: vi.fn(async () => undefined),
}));
vi.mock("@/lib/errors/handler", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/errors/handler")>();
  return {
    ...real,
    isConcurrencyError: (error: unknown) => {
      const esChoque = real.isConcurrencyError(error);
      if (esChoque) choques.push(describir(error));
      return esChoque;
    },
  };
});

function describir(error: unknown): string {
  const { code, message, meta } = error as { code?: string; message?: string; meta?: unknown };
  return `${code} ${message} ${JSON.stringify(meta)}`;
}
const esDeadlock = (texto: string) => /P2034|40P01|deadlock/i.test(texto);

let prisma: typeof import("@/DB/prisma").default;
let C: typeof import("./cambios");
let A: typeof import("./aplicar");
let tareaDiaria: typeof import("./tareaDiaria");
let cambiosDeClientes: typeof import("@/lib/marketplace/cambiosDePrecio").cambiosDeClientes;
let detalleNovedad: typeof import("@/lib/marketplace/novedades").detalleNovedad;
let crearCompra: typeof import("@/lib/compras/crearCompra").crearCompra;
let esquemaCompra: typeof import("@/lib/validations/compra.schema").createCompraSchema;
let handleError: typeof import("@/lib/errors/handler").handleError;
let borrarProducto: (typeof import("@/app/api/productos/route"))["DELETE"];
let borrarTenant: (typeof import("@/app/api/admin/tenants/route"))["DELETE"];

type Tx = Prisma.TransactionClient;

const PREFIJO = "PREC-001 concurrencia";
/** Único por corrida: identifica lo que se borra al final. */
const COMERCIO = `${PREFIJO} ${Date.now().toString(36)}`;
const GANANCIA = { mayorista: 30, minorista: 50 };

interface Comercio {
  id: bigint;
  sucursal: bigint;
  mayorista: bigint;
  minorista: bigint;
  marca: bigint;
  rubro: bigint;
  unidad: bigint;
}
const VACIO: Comercio = {
  id: 0n, sucursal: 0n, mayorista: 0n, minorista: 0n, marca: 0n, rubro: 0n, unidad: 0n,
};
const F = {
  /** Hace los cambios y las compras. */
  proveedor: VACIO,
  /** Cliente del proveedor, con la lista Mayorista. */
  tienda: VACIO,
  usuario: 0n,
  proveedorLocal: 0n,
  plan: 0n,
  limiteComunicados: 0,
  iva: 0n,
};
const propios = () => [F.proveedor.id, F.tienda.id];

// --- datos --------------------------------------------------------------------

async function crearComercio(tx: Tx, sufijo: string, Tipo: "PROVEEDOR" | "TIENDA"): Promise<Comercio> {
  const { Id: TenantId } = await tx.tenant.create({
    data: { Nombre: `${COMERCIO} ${sufijo}`, Tipo, PlanId: F.plan, OnboardingCompleto: true },
  });
  const comun = { TenantId, EstaEliminado: false };
  const catalogo = { ...comun, Descripcion: "PREC-001" };
  const sucursal = await tx.sucursal.create({ data: { TenantId, Nombre: "Central", EsPrincipal: true } });
  const mayorista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Mayorista", PorDefecto: true } });
  const minorista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Minorista" } });
  const marca = await tx.marca.create({ data: catalogo });
  const rubro = await tx.rubro.create({ data: catalogo });
  const unidad = await tx.unidadMedida.create({ data: catalogo });
  return {
    id: TenantId, sucursal: sucursal.Id, mayorista: mayorista.Id, minorista: minorista.Id,
    marca: marca.Id, rubro: rubro.Id, unidad: unidad.Id,
  };
}

async function crearComercios() {
  const [plan, localidad, iva, condicionIva] = await Promise.all([
    prisma.planSaaS.findFirstOrThrow({
      where: { LimiteComunicadosDiarios: { gt: 0 } },
      orderBy: { LimiteComunicadosDiarios: "desc" },
    }),
    prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.iva.findFirstOrThrow({ where: { EstaEliminado: false }, orderBy: { Id: "asc" } }),
    prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } }),
  ]);
  F.plan = plan.Id;
  F.limiteComunicados = plan.LimiteComunicadosDiarios;
  F.iva = iva.Id;

  await prisma.$transaction(
    async (tx) => {
      const proveedor = await crearComercio(tx, "proveedor", "PROVEEDOR");
      const tienda = await crearComercio(tx, "tienda", "TIENDA");
      const TenantId = proveedor.id;
      const comun = { TenantId, EstaEliminado: false };
      const persona = { ...comun, Apellido: "PREC-001", Direccion: "Prueba", LocalidadId: localidad.Id };

      // Cliente con la lista Mayorista, que además sigue al proveedor
      await tx.perfilProveedor.create({ data: { TenantId, DepositoPedidosId: proveedor.sucursal } });
      const cliente = await tx.persona.create({ data: { ...persona, Nombre: "Cliente" } });
      await tx.persona_Cliente.create({
        data: {
          Id: cliente.Id, CondicionIvaId: condicionIva.Id, ActivarCtaCte: false, TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0, ListaPrecioId: proveedor.mayorista,
        },
      });
      await tx.vinculoComercial.create({
        data: {
          ProveedorTenantId: TenantId, TiendaTenantId: tienda.id, PersonaClienteId: cliente.Id,
          SucursalEntregaId: tienda.sucursal, Estado: "APROBADO", Origen: "SOLICITUD",
        },
      });
      await tx.seguimientoProveedor.create({
        data: { ProveedorTenantId: TenantId, TiendaTenantId: tienda.id },
      });

      // Para comprar: administrador con la caja abierta y un proveedor
      const empleado = await tx.persona.create({ data: { ...persona, Nombre: "Admin" } });
      await tx.persona_Empleado.create({ data: { Id: empleado.Id, Legajo: 1 } });
      const clave = COMERCIO.replaceAll(" ", "-").toLowerCase();
      const usuario = await tx.usuario.create({
        data: { ...comun, EmpleadoId: empleado.Id, Nombre: clave, AuthUserId: clave, EstaBloqueado: false },
      });
      const rol = await tx.perfiles.create({
        data: { ...comun, Descripcion: "Administrador", Tipo: "ADMINISTRADOR" },
      });
      await tx.perfilUsuario.create({ data: { Perfil_Id: rol.Id, Usuario_Id: usuario.Id, TenantId } });
      await tx.caja.create({
        data: {
          ...comun, SucursalId: proveedor.sucursal, UsuarioAperturaId: usuario.Id, FechaApertura: new Date(),
          ModalidadCaja: "TURNO_UNICO", MontoInicial: 0,
          TotalEntradaEfectivo: 0, TotalSalidaEfectivo: 0, TotalEntradaTarjeta: 0, TotalSalidaTarjeta: 0,
          TotalEntradaCheque: 0, TotalSalidaCheque: 0, TotalEntradaCtaCte: 0, TotalSalidaCtaCte: 0,
          TotalEntradaTransf: 0, TotalSalidaTransf: 0,
        },
      });
      const local = await tx.proveedor.create({
        data: {
          ...comun, RazonSocial: "PREC-001 proveedor", CUIT: "20111111112", Direccion: "Prueba",
          Mail: "prueba@example.com", LocalidadId: localidad.Id, CondicionIvaId: condicionIva.Id,
        },
      });
      F.usuario = usuario.Id;
      F.proveedorLocal = local.Id;
      F.proveedor = proveedor;
      F.tienda = tienda;
    },
    { timeout: 60_000, maxWait: 20_000 },
  );
}

const dosDecimales = (n: number) => Math.round(n * 100) / 100;
const conGanancia = (costo: number, porcentaje: number) => dosDecimales(costo * (1 + porcentaje / 100));

/** Crea artículos con esos costos y, salvo `sinListas`, su precio en las dos listas. Ids ascendentes. */
async function crearArticulos(
  costos: number[],
  { comercio = F.proveedor, sinListas = false }: { comercio?: Comercio; sinListas?: boolean } = {},
): Promise<bigint[]> {
  const TenantId = comercio.id;
  const LOTE = 1_000;
  for (let i = 0; i < costos.length; i += LOTE) {
    await prisma.articulo.createMany({
      data: costos.slice(i, i + LOTE).map((PrecioCosto, j) => ({
        TenantId, EstaEliminado: false, MarcaId: comercio.marca, RubroId: comercio.rubro,
        UnidadMedidaId: comercio.unidad, IvaId: F.iva, PrecioCosto,
        Codigo: i + j + 1, CodigoBarra: `PREC001-${i + j + 1}`,
        Descripcion: `Artículo ${String(i + j + 1).padStart(5, "0")}`,
        ActivarLimiteVenta: false, LimiteVenta: 0, ActivarHoraVenta: false,
        HoraLimiteVentaDesde: new Date(0), HoraLimiteVentaHasta: new Date(0),
        PermiteStockNegativo: false, DescuentaStock: true, StockMinimo: 0, VencimientoDias: 0,
      })),
    });
  }
  const articulos = await prisma.articulo.findMany({
    where: { TenantId }, orderBy: { Codigo: "asc" }, select: { Id: true, PrecioCosto: true },
  });
  if (!sinListas) {
    for (let i = 0; i < articulos.length; i += LOTE) {
      await prisma.precioLista.createMany({
        data: articulos.slice(i, i + LOTE).flatMap((a) =>
          (["mayorista", "minorista"] as const).map((lista) => ({
            TenantId, ArticuloId: a.Id, ListaPrecioId: comercio[lista], PorcentajeGanancia: GANANCIA[lista],
            PrecioFinal: conGanancia(Number(a.PrecioCosto), GANANCIA[lista]),
          })),
        ),
      });
    }
  }
  return articulos.map((a) => a.Id).sort((a, b) => (a < b ? -1 : 1));
}
const deCien = (cantidad: number) => crearArticulos(Array<number>(cantidad).fill(100));

/** Borra lo que hacen los casos: cambios, avisos, compras y artículos de esos comercios. */
async function borrarMovimientos(ids: bigint[]) {
  if (ids.length === 0 || ids.some((id) => !id)) throw new Error("Faltan los comercios de prueba");
  const where = { TenantId: { in: ids } };
  await prisma.cambioPrecio.deleteMany({ where });
  await prisma.comunicadoProveedor.deleteMany({ where });
  await prisma.notificacion.deleteMany({ where });
  await prisma.formaPago.deleteMany({ where });
  await prisma.movimiento.deleteMany({ where });
  await prisma.detalleCaja.deleteMany({ where });
  await prisma.detalleComprobante.deleteMany({ where });
  await prisma.comprobante_Compra.deleteMany({ where: { Comprobante: where } });
  await prisma.comprobante.deleteMany({ where });
  await prisma.contador.deleteMany({ where });
  await prisma.publicacionArticulo.deleteMany({ where });
  await prisma.precioLista.deleteMany({ where });
  await prisma.articuloStock.deleteMany({ where });
  await prisma.articulo.deleteMany({ where });
}

async function limpiar() {
  await borrarMovimientos(propios());
  await prisma.listaPrecio.updateMany({
    where: { TenantId: { in: propios() } },
    data: { Activa: true, EstaEliminado: false },
  });
}

/** Borra los comercios de ESTA corrida, por su nombre único, y comprueba que no quede nada. */
async function borrarComercios() {
  const deLaCorrida = { Nombre: { startsWith: `${COMERCIO} ` } };
  const ids = (await prisma.tenant.findMany({ where: deLaCorrida, select: { Id: true } })).map((t) => t.Id);
  if (ids.length === 0) return;
  const where = { TenantId: { in: ids } };

  await borrarMovimientos(ids);
  await prisma.seguimientoProveedor.deleteMany({ where: { ProveedorTenantId: { in: ids } } });
  await prisma.vinculoComercial.deleteMany({ where: { ProveedorTenantId: { in: ids } } });
  await prisma.caja.deleteMany({ where });
  await prisma.proveedor.deleteMany({ where });
  await prisma.marca.deleteMany({ where });
  await prisma.rubro.deleteMany({ where });
  await prisma.unidadMedida.deleteMany({ where });
  await prisma.perfilProveedor.deleteMany({ where });
  await prisma.perfilUsuario.deleteMany({ where });
  await prisma.perfiles.deleteMany({ where });
  await prisma.usuario.deleteMany({ where });
  await prisma.persona_Cliente.deleteMany({ where: { Persona: where } });
  await prisma.persona_Empleado.deleteMany({ where: { Persona: where } });
  await prisma.persona.deleteMany({ where });
  await prisma.listaPrecio.deleteMany({ where });
  await prisma.sucursal.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { Id: { in: ids }, ...deLaCorrida } });

  // El TenantId del detalle no tiene clave al comercio: se cuenta aparte
  const restos = {
    comercios: await prisma.tenant.count({ where: deLaCorrida }),
    cambios: await prisma.cambioPrecio.count({ where }),
    renglones: await prisma.cambioPrecioDetalle.count({ where }),
  };
  expect(restos, "quedaron datos de prueba").toEqual({ comercios: 0, cambios: 0, renglones: 0 });
}

// --- acciones -------------------------------------------------------------------

interface Resultado<T = unknown> {
  status: number;
  message?: string;
  valor?: T;
}

/** Lo que sigue corriendo si un caso falla: hay que esperarlo antes de limpiar. */
const enCurso = new Set<Promise<unknown>>();

/** Corre la operación y responde como la ruta (`handleError` real). */
function correr<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  const promesa = (async (): Promise<Resultado<T>> => {
    try {
      return { status: 200, valor: await fn() };
    } catch (error) {
      choques.push(...[describir(error)].filter(esDeadlock));
      const res = handleError(error);
      return { status: res.status, message: (await res.json()).error?.message };
    }
  })();
  enCurso.add(promesa);
  void promesa.finally(() => enCurso.delete(promesa));
  return promesa;
}
const estados = (rs: Resultado[]) => rs.map((r) => r.status).sort();

const ctx = (comercio = F.proveedor) => ({ tenantId: comercio.id, usuarioId: F.usuario });
type Regla = Partial<Omit<ActualizarPreciosMasivoInput, "articuloIds">>;
/** Por defecto, +10 % al costo: 100 / 130 / 150 pasa a 110 / 143 / 165. */
const pedido = (articulos: bigint[], regla: Regla = {}): ActualizarPreciosMasivoInput =>
  actualizarPreciosMasivoSchema.parse({
    articuloIds: articulos.map(Number), objetivo: "costo", tipo: "incremento_porcentaje", valor: 10, ...regla,
  });
const enDias = (dias: number) => sumarDias(fechaArgentina(new Date()), dias);

const pedirProgramar = (articulos: bigint[], regla: Regla = {}, comercio = F.proveedor) =>
  C.programarCambio(ctx(comercio), {
    // La fecha va antes de validar: el aviso la exige
    ...pedido(articulos, { ...regla, vigenteDesde: regla.vigenteDesde ?? enDias(7) }),
    vigenteDesde: regla.vigenteDesde ?? enDias(7),
  });
async function programar(...args: Parameters<typeof pedirProgramar>) {
  const r = await pedirProgramar(...args);
  if (r.motivo !== null) throw new Error(`No se programó: ${JSON.stringify(r)}`);
  return r;
}
const aplicar = (cambioId: number, hasta?: Date) =>
  correr(() => A.aplicarCambio({ tenantId: F.proveedor.id, cambioId, hasta }));
const adelantar = (cambioId: number) => correr(() => C.adelantarCambio(F.proveedor.id, cambioId));
const cancelar = (cambioId: number) => correr(() => C.cancelarCambio(F.proveedor.id, cambioId));
const aplicarAhora = (articulos: bigint[], regla?: Regla) =>
  correr(() => C.aplicarAhora(ctx(), pedido(articulos, regla)));

function comprar(renglones: [articulo: bigint, costo: number][]) {
  const datos = esquemaCompra.parse({
    proveedorId: Number(F.proveedorLocal),
    fecha: new Date().toISOString(),
    detalles: renglones.map(([articulo, costo]) => ({
      articuloId: Number(articulo), codigo: "PREC001", descripcion: "PREC-001",
      cantidad: 1, costoUnitario: costo, subtotal: costo,
    })),
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: renglones.reduce((suma, [, costo]) => suma + costo, 0) }],
  });
  return correr(() =>
    prisma.usuario.findUniqueOrThrow({ where: { Id: F.usuario } }).then((u) =>
      crearCompra({
        tenantId: F.proveedor.id, usuarioId: F.usuario, empleadoId: u.EmpleadoId,
        sucursalId: F.proveedor.sucursal, datos,
      }),
    ),
  );
}

/** Día en el que se corre la tarea: ningún cambio real puede ser tan viejo. */
const DIA_TAREA = "2001-02-10";
const AHORA_TAREA = new Date(`${DIA_TAREA}T15:00:00Z`);

const pasarAFecha = (cambioId: number, fecha: string) =>
  prisma.cambioPrecio.update({
    where: { Id: BigInt(cambioId), TenantId: F.proveedor.id },
    data: { VigenteDesde: fechaStringADb(fecha) },
  });

async function sinCambiosAjenos() {
  const ajenos = await prisma.cambioPrecio.count({
    where: {
      Estado: "PROGRAMADO", VigenteDesde: { lte: fechaStringADb(DIA_TAREA) }, TenantId: { notIn: propios() },
    },
  });
  if (ajenos > 0) throw new Error(`Hay ${ajenos} cambios ajenos con fecha de prueba: no se corre la tarea`);
}
async function correrTarea() {
  await sinCambiosAjenos();
  return tareaDiaria.aplicarCambiosProgramados(AHORA_TAREA);
}

// --- choques provocados -----------------------------------------------------------

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Espera a que haya `cantidad` conexiones frenadas, directa o indirectamente, por `pid`. */
async function esperarFrenadas(pid: number, cantidad: number) {
  const limite = Date.now() + 10_000;
  for (;;) {
    const filas = await prisma.$queryRaw<{ pid: number; bloqueadores: number[] }[]>`
      SELECT pid, pg_blocking_pids(pid) AS bloqueadores FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    const cadena = new Set([pid]);
    for (let antes = 0; antes !== cadena.size; ) {
      antes = cadena.size;
      for (const f of filas) if (f.bloqueadores.some((b) => cadena.has(b))) cadena.add(f.pid);
    }
    if (cadena.size - 1 >= cantidad) return;
    if (Date.now() > limite) {
      throw new Error(`Se esperaban ${cantidad} operaciones frenadas y hay ${cadena.size - 1}`);
    }
    await esperar(50);
  }
}

/** Mantiene un bloqueo mientras corre `durante` y lo suelta siempre. */
const conBloqueo = (
  bloquear: (tx: Tx) => Promise<unknown>,
  durante: (frenadas: (cantidad: number) => Promise<void>) => Promise<void>,
) =>
  prisma.$transaction(
    async (tx) => {
      const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await bloquear(tx);
      await durante((cantidad) => esperarFrenadas(pid, cantidad));
    },
    { timeout: 40_000, maxWait: 10_000 },
  );

/** Frena las operaciones en el mismo bloqueo, en ese orden de llegada, y las suelta juntas. */
async function carrera<T extends Resultado[]>(
  bloquear: (tx: Tx) => Promise<unknown>,
  ...operaciones: { [K in keyof T]: () => Promise<T[K]> }
): Promise<T> {
  const lanzadas: Promise<Resultado>[] = [];
  await conBloqueo(bloquear, async (frenadas) => {
    for (const operacion of operaciones) {
      lanzadas.push(operacion());
      await frenadas(lanzadas.length);
    }
  });
  return (await Promise.all(lanzadas)) as T;
}
const filaDelCambio = (cambioId: number) => (tx: Tx) =>
  tx.$queryRaw`SELECT "Id" FROM "CambioPrecio"
    WHERE "Id" = ${BigInt(cambioId)} AND "TenantId" = ${F.proveedor.id} FOR UPDATE`;
const filaDelArticulo = (articulo: bigint) => (tx: Tx) => A.bloquearArticulos(tx, F.proveedor.id, [articulo]);

// --- lecturas ---------------------------------------------------------------------

type Precios = [costo: number, mayorista: number | null, minorista: number | null];

/** Costo, Mayorista y Minorista de cada artículo, en el orden pedido. */
async function precios(articulos: bigint[], comercio = F.proveedor): Promise<Precios[]> {
  const filas = await prisma.articulo.findMany({
    where: { TenantId: comercio.id, Id: { in: articulos } },
    select: { Id: true, PrecioCosto: true, Precios: { select: { ListaPrecioId: true, PrecioFinal: true } } },
  });
  const porId = new Map(filas.map((f) => [f.Id, f]));
  return articulos.map((id) => {
    const f = porId.get(id)!;
    const en = (lista: bigint) => {
      const precio = f.Precios.find((p) => p.ListaPrecioId === lista);
      return precio ? Number(precio.PrecioFinal) : null;
    };
    return [Number(f.PrecioCosto), en(comercio.mayorista), en(comercio.minorista)];
  });
}
const todos = (articulos: bigint[], p: Precios) => articulos.map(() => p);
const VIEJOS: Precios = [100, 130, 150];
const NUEVOS: Precios = [110, 143, 165];

const leerCambio = (cambioId: number) =>
  prisma.cambioPrecio.findUniqueOrThrow({ where: { Id: BigInt(cambioId), TenantId: F.proveedor.id } });

/** Renglones por resultado; `PENDIENTE` = sin aplicar. */
async function renglones(cambioId: number): Promise<Record<string, number>> {
  const grupos = await prisma.cambioPrecioDetalle.groupBy({
    by: ["Resultado"],
    where: { CambioId: BigInt(cambioId), TenantId: F.proveedor.id },
    _count: { _all: true },
  });
  return Object.fromEntries(grupos.map((g) => [g.Resultado ?? "PENDIENTE", g._count._all]));
}
const avisosDeLaTarea = () =>
  prisma.notificacion.findMany({
    where: { TenantId: F.proveedor.id, EntidadTipo: "CAMBIO_PRECIO" }, orderBy: { Id: "asc" },
  });
const ultimoNumero = async (comercio = F.proveedor) =>
  (await prisma.tenant.findUniqueOrThrow({ where: { Id: comercio.id } })).UltimoNumeroCambioPrecio;

/** Aplicado entero o cancelado entero. Si se aplicó dos veces, algún renglón diría "Había cambiado". */
async function verificarTodoONada(cambioId: number, articulos: bigint[]) {
  const cambio = await leerCambio(cambioId);
  const total = articulos.length * 3;
  if (cambio.Estado === "APLICADO") {
    expect(await renglones(cambioId)).toEqual({ APLICADO: total });
    expect(await precios(articulos)).toEqual(todos(articulos, NUEVOS));
    expect(cambio).toMatchObject({ FechaCancelacion: null, Omitidos: 0, HabiaCambiado: 0 });
    expect(cambio.FechaAplicacion).not.toBeNull();
  } else {
    expect(cambio.Estado).toBe("CANCELADO");
    expect(await renglones(cambioId)).toEqual({ PENDIENTE: total });
    expect(await precios(articulos)).toEqual(todos(articulos, VIEJOS));
    expect(cambio).toMatchObject({ FechaInicioAplicacion: null, FechaAplicacion: null });
    expect(cambio.FechaCancelacion).not.toBeNull();
  }
  return cambio.Estado;
}

/** El costo y sus listas cambiaron juntos (C8), gane quien gane. */
async function verificarMargenes(articulos: bigint[]) {
  for (const [costo, mayorista, minorista] of await precios(articulos)) {
    expect([mayorista, minorista]).toEqual([
      conGanancia(costo, GANANCIA.mayorista), conGanancia(costo, GANANCIA.minorista),
    ]);
  }
}

// ----------------------------------------------------------------------------------

describe.skipIf(!ACTIVO)("PREC-001 T11: cambios de precio en PostgreSQL de prueba", { timeout: TIMEOUT }, () => {
  let conectado = false;

  beforeAll(async () => {
    if (process.env.DATABASE_URL?.startsWith("postgresql://test:test@localhost:5432/test")) {
      throw new Error("DATABASE_URL es el valor por defecto de los tests: cargá el .env de la base de prueba");
    }
    ({ default: prisma } = await import("@/DB/prisma"));
    conectado = true;
    C = await import("./cambios");
    A = await import("./aplicar");
    tareaDiaria = await import("./tareaDiaria");
    ({ cambiosDeClientes } = await import("@/lib/marketplace/cambiosDePrecio"));
    ({ detalleNovedad } = await import("@/lib/marketplace/novedades"));
    ({ crearCompra } = await import("@/lib/compras/crearCompra"));
    ({ createCompraSchema: esquemaCompra } = await import("@/lib/validations/compra.schema"));
    ({ handleError } = await import("@/lib/errors/handler"));
    ({ DELETE: borrarProducto } = await import("@/app/api/productos/route"));
    ({ DELETE: borrarTenant } = await import("@/app/api/admin/tenants/route"));
    const restos = await prisma.tenant.findMany({
      where: { Nombre: { startsWith: `${PREFIJO} ` } },
      select: { Id: true, Nombre: true },
    });
    if (restos.length > 0) console.warn("Restos de una corrida cortada (no se tocan):", restos);
    await crearComercios();
  }, TIMEOUT);

  beforeEach(async () => {
    await Promise.allSettled([...enCurso]);
    choques.length = 0;
    await limpiar();
  }, TIMEOUT_VOLUMEN);

  afterEach(async () => {
    await Promise.allSettled([...enCurso]);
    expect(choques.filter(esDeadlock), "hubo un deadlock").toEqual([]);
  }, TIMEOUT);

  afterAll(async () => {
    if (!conectado) return;
    try {
      await Promise.allSettled([...enCurso]);
      await borrarComercios();
    } finally {
      await prisma.$disconnect();
    }
  }, TIMEOUT_VOLUMEN);

  // --- SQL de aplicar.ts ------------------------------------------------------------

  it("escribe costos y listas con centavos; sin porcentaje conserva el que había y no toca otro comercio (R7)", async () => {
    const [a, b, c] = await crearArticulos([100, 100, 100]);
    const [ajeno] = await crearArticulos([100], { comercio: F.tienda });
    const { id, mayorista, minorista } = F.proveedor;
    const costo = (articuloId: bigint, precioNuevo: number) => ({
      articuloId, listaPrecioId: null, precioNuevo, porcentajeNuevo: null,
    });

    await prisma.$transaction(async (tx) => {
      await A.escribirRenglones(tx, id, []);
      await A.escribirRenglones(tx, id, [
        costo(b, 1234567.89),
        costo(a, 0.07),
        costo(ajeno, 999),
        { articuloId: a, listaPrecioId: mayorista, precioNuevo: 0.1, porcentajeNuevo: 33.33 },
        { articuloId: a, listaPrecioId: minorista, precioNuevo: 1999, porcentajeNuevo: null },
        { articuloId: b, listaPrecioId: mayorista, precioNuevo: 1604938.26, porcentajeNuevo: 0 },
        { articuloId: ajeno, listaPrecioId: F.tienda.mayorista, precioNuevo: 999, porcentajeNuevo: 1 },
      ]);
    });

    expect(await precios([a, b, c])).toEqual([[0.07, 0.1, 1999], [1234567.89, 1604938.26, 150], VIEJOS]);
    expect(await precios([ajeno], F.tienda)).toEqual([VIEJOS]);
    const porcentajes = await prisma.precioLista.findMany({
      where: { TenantId: id, ArticuloId: { in: [a, b] } },
      orderBy: [{ ArticuloId: "asc" }, { ListaPrecioId: "asc" }],
      select: { PorcentajeGanancia: true },
    });
    expect(porcentajes.map((p) => Number(p.PorcentajeGanancia))).toEqual([33.33, 50, 0, 50]);
  });

  it("programar no toca los precios de hoy y aplicar deja los guardados, con el porcentaje de la lista (R1)", async () => {
    const articulos = await deCien(2);
    const alCosto = await programar(articulos);
    const aLaLista = await programar([articulos[0]], {
      objetivo: "lista_especifica", listaPrecioId: Number(F.proveedor.mayorista), valor: 8,
    });

    expect(alCosto).toMatchObject({ articulos: 2, renglones: 6, omitidos: 0 });
    expect(aLaLista).toMatchObject({ articulos: 1, renglones: 1 });
    expect(await precios(articulos)).toEqual(todos(articulos, VIEJOS));

    expect((await aplicar(alCosto.cambioId)).valor).toEqual({
      estado: "APLICADO", terminadoAhora: true, articulosActualizados: 2, habiaCambiado: 0, omitidos: 0,
    });
    expect(await verificarTodoONada(alCosto.cambioId, articulos)).toBe("APLICADO");

    // Se calculó sobre el costo de antes (100, margen 30 % → 32,4 %) y no se recalcula
    expect((await aplicar(aLaLista.cambioId)).valor).toMatchObject({ articulosActualizados: 1, habiaCambiado: 1 });
    expect((await precios([articulos[0]]))[0]).toEqual([110, 132.4, 165]);
    const lista = await prisma.precioLista.findUniqueOrThrow({
      where: {
        ArticuloId_ListaPrecioId: { ArticuloId: articulos[0], ListaPrecioId: F.proveedor.mayorista },
      },
    });
    expect(Number(lista.PorcentajeGanancia)).toBe(32.4);
  });

  it("Aplicar ahora escribe los precios y deja el historial ya aplicado (D3)", async () => {
    const articulos = await deCien(2);
    const r = await aplicarAhora([...articulos].reverse());

    expect(r).toMatchObject({ status: 200, valor: { motivo: null, articulosActualizados: 2, preciosActualizados: 4 } });
    const valor = r.valor!;
    if (valor.motivo !== null) throw new Error("No se aplicó");
    expect(await verificarTodoONada(valor.cambioId!, articulos)).toBe("APLICADO");
  });

  // --- un cambio, varias operaciones a la vez -----------------------------------------

  it("dos aplicaciones a la vez del mismo cambio, con varios lotes: cada renglón se aplica una vez (R2)", async () => {
    const articulos = await deCien(400);
    const { cambioId } = await programar(articulos);

    const rs = await carrera(filaDelCambio(cambioId), () => aplicar(cambioId), () => aplicar(cambioId));

    expect(estados(rs)).toEqual([200, 200]);
    expect(rs.filter((r) => r.valor?.terminadoAhora)).toHaveLength(1);
    for (const r of rs) expect(r.valor).toMatchObject({ estado: "APLICADO", articulosActualizados: 400 });
    expect(await verificarTodoONada(cambioId, articulos)).toBe("APLICADO");
  });

  it("la tarea y Aplicar ahora a la vez: cada renglón se aplica una vez y hay como mucho un aviso", async () => {
    const articulos = await deCien(400);
    const { cambioId } = await programar(articulos);
    await pasarAFecha(cambioId, DIA_TAREA);

    const [tarea, manual] = await carrera(
      filaDelCambio(cambioId), () => correr(correrTarea), () => adelantar(cambioId),
    );

    expect(tarea).toMatchObject({ status: 200, valor: { errores: 0, incompletos: 0, pendientes: 0 } });
    // 409: la tarea lo terminó antes
    expect([200, 409]).toContain(manual.status);
    expect(await verificarTodoONada(cambioId, articulos)).toBe("APLICADO");
    expect(await avisosDeLaTarea()).toHaveLength(tarea.valor!.aplicados);
  });

  it("cancelar y aplicar a la vez, en los dos órdenes: gana uno solo y no queda a medias (D4)", async () => {
    const articulos = await deCien(3);
    for (const aplicarlo of [aplicar, adelantar]) {
      for (const cancelaPrimero of [true, false]) {
        const { cambioId } = await programar(articulos);
        const operaciones = [() => cancelar(cambioId), () => aplicarlo(cambioId)];
        if (!cancelaPrimero) operaciones.reverse();

        const rs = await carrera<Resultado[]>(filaDelCambio(cambioId), ...operaciones);

        expect(estados(rs)).toEqual([200, 409]);
        const [cancelado] = cancelaPrimero ? rs : [...rs].reverse();
        expect(await verificarTodoONada(cambioId, articulos)).toBe(
          cancelado.status === 200 ? "CANCELADO" : "APLICADO",
        );
        // Deja los precios como al empezar para la vuelta siguiente
        await prisma.$transaction((tx) =>
          A.escribirRenglones(tx, F.proveedor.id, articulos.flatMap((articuloId) => [
            { articuloId, listaPrecioId: null, precioNuevo: 100, porcentajeNuevo: null },
            { articuloId, listaPrecioId: F.proveedor.mayorista, precioNuevo: 130, porcentajeNuevo: null },
            { articuloId, listaPrecioId: F.proveedor.minorista, precioNuevo: 150, porcentajeNuevo: null },
          ])),
        );
      }
    }
  });

  it("dos cancelaciones a la vez: una sola vale", async () => {
    const articulos = await deCien(1);
    const { cambioId } = await programar(articulos);
    const rs = await carrera(filaDelCambio(cambioId), () => cancelar(cambioId), () => cancelar(cambioId));
    expect(estados(rs)).toEqual([200, 409]);
    expect(await verificarTodoONada(cambioId, articulos)).toBe("CANCELADO");
  });

  it("si el cambio está ocupado más de 5 segundos, cancelar y adelantar piden probar de nuevo (409)", async () => {
    const articulos = await deCien(1);
    const { cambioId } = await programar(articulos);
    let rs!: Resultado[];
    await conBloqueo(filaDelCambio(cambioId), async () => {
      rs = await Promise.all([cancelar(cambioId), adelantar(cambioId)]);
    });
    expect(estados(rs)).toEqual([409, 409]);
    expect((await leerCambio(cambioId)).Estado).toBe("PROGRAMADO");
    expect(await precios(articulos)).toEqual([VIEJOS]);
  });

  it("otro comercio no puede aplicar ni cancelar el cambio (R7)", async () => {
    const articulos = await deCien(1);
    const { cambioId } = await programar(articulos);
    const tenantId = F.tienda.id;
    const rs = await Promise.all([
      correr(() => A.aplicarCambio({ tenantId, cambioId })),
      correr(() => C.adelantarCambio(tenantId, cambioId)),
      correr(() => C.cancelarCambio(tenantId, cambioId)),
    ]);
    expect(estados(rs)).toEqual([404, 404, 404]);
    expect((await leerCambio(cambioId)).Estado).toBe("PROGRAMADO");
    expect(await precios(articulos)).toEqual([VIEJOS]);
  });

  // --- los mismos artículos -----------------------------------------------------------

  it("dos cambios y un Aplicar ahora sobre los mismos artículos terminan los tres, sin deadlock", async () => {
    const articulos = await deCien(9);
    const alReves = [...articulos].reverse();
    const uno = await programar(articulos, { valor: 10 });
    const dos = await programar(alReves, { valor: 20 });

    // Frenados con parte de los artículos ya bloqueados
    const rs = await carrera<Resultado[]>(
      filaDelArticulo(articulos[4]),
      () => aplicar(dos.cambioId),
      () => aplicar(uno.cambioId),
      () => aplicarAhora(alReves, { valor: 5 }),
    );

    expect(estados(rs)).toEqual([200, 200, 200]);
    for (const { cambioId } of [uno, dos]) {
      expect(await leerCambio(cambioId)).toMatchObject({ Estado: "APLICADO", Omitidos: 0 });
      expect((await renglones(cambioId)).PENDIENTE).toBeUndefined();
    }
    await verificarMargenes(articulos);
    // Todos los artículos quedaron con el mismo ganador
    expect(new Set((await precios(articulos)).map(String)).size).toBe(1);
  });

  it("una compra y un cambio sobre los mismos artículos terminan los dos, en los dos órdenes", async () => {
    const articulos = await deCien(4);
    const [a, b, c, d] = articulos;
    for (const compraPrimero of [true, false]) {
      const { cambioId } = await programar(articulos, { valor: compraPrimero ? 10 : 20 });
      // Renglones desordenados y uno repetido
      const operaciones = [
        () => comprar([[d, 200], [b, 200], [a, 200], [d, 200], [c, 200]]),
        () => aplicar(cambioId),
      ];
      if (!compraPrimero) operaciones.reverse();

      const rs = await carrera<Resultado[]>(filaDelArticulo(b), ...operaciones);

      expect(rs.map((r) => [r.status, r.message])).toEqual([[200, undefined], [200, undefined]]);
      expect((await leerCambio(cambioId)).Estado).toBe("APLICADO");
      await verificarMargenes(articulos);
      expect(new Set((await precios(articulos)).map(String)).size).toBe(1);
    }
    expect(await prisma.comprobante.count({ where: { TenantId: F.proveedor.id } })).toBe(2);
  });

  it("si otra operación tiene un artículo más de 5 segundos, el lote se reintenta y se aplica una vez", async () => {
    const articulos = await deCien(2);
    const { cambioId } = await programar(articulos);
    let aplicado!: ReturnType<typeof aplicar>;

    await conBloqueo(filaDelArticulo(articulos[1]), async () => {
      aplicado = aplicar(cambioId);
      for (let i = 0; i < 100 && choques.length === 0; i++) await esperar(100);
    });

    expect(await aplicado).toMatchObject({ status: 200, valor: { terminadoAhora: true } });
    expect(choques).toHaveLength(1);
    expect(choques[0]).toMatch(/55P03|lock timeout/i);
    expect(await verificarTodoONada(cambioId, articulos)).toBe("APLICADO");
  });

  it("programaciones simultáneas: números seguidos y sin repetir, propios de cada comercio", async () => {
    const articulos = await deCien(3);
    const ajenos = await crearArticulos([100], { comercio: F.tienda });
    const [desde, desdeTienda] = [await ultimoNumero(), await ultimoNumero(F.tienda)];

    const rs = await Promise.all([
      ...Array.from({ length: 5 }, (_, i) => correr(() => pedirProgramar(articulos, { valor: 10 + i }))),
      aplicarAhora(articulos, { valor: 30 }),
      // No cambia nada: no guarda ni gasta un número
      correr(() => pedirProgramar(articulos, { valor: 0 })),
      correr(() => pedirProgramar(ajenos, {}, F.tienda)),
    ]);

    expect(estados(rs)).toEqual(Array(8).fill(200));
    expect(rs[6].valor).toMatchObject({ motivo: "SIN_DIFERENCIAS" });
    const numeros = async (TenantId: bigint) =>
      (await prisma.cambioPrecio.findMany({ where: { TenantId }, orderBy: { Numero: "asc" } })).map((c) => c.Numero);
    expect(await numeros(F.proveedor.id)).toEqual([1, 2, 3, 4, 5, 6].map((n) => desde + n));
    expect(await numeros(F.tienda.id)).toEqual([desdeTienda + 1]);
    expect(await ultimoNumero()).toBe(desde + 6);
  });

  // --- lo que cambió entre medio --------------------------------------------------------

  it("'había cambiado' y omitidos cuentan artículos, no renglones (D7)", async () => {
    const articulos = await deCien(5);
    const [, tocado, deBaja, sinLista, tocadoEnUna] = articulos;
    const { cambioId } = await programar(articulos);
    const { id: TenantId, mayorista, minorista } = F.proveedor;
    const costo = { articuloId: tocado, listaPrecioId: null, precioNuevo: 95, porcentajeNuevo: null };
    await prisma.$transaction((tx) =>
      A.escribirRenglones(tx, TenantId, [
        costo,
        { ...costo, listaPrecioId: mayorista, precioNuevo: 123.5 },
        { ...costo, listaPrecioId: minorista, precioNuevo: 142.5 },
        { ...costo, articuloId: tocadoEnUna, listaPrecioId: mayorista, precioNuevo: 131 },
      ]),
    );
    await prisma.articulo.updateMany({ where: { TenantId, Id: deBaja }, data: { EstaEliminado: true } });
    await prisma.precioLista.deleteMany({ where: { TenantId, ArticuloId: sinLista, ListaPrecioId: minorista } });

    expect((await aplicar(cambioId)).valor).toMatchObject({
      estado: "APLICADO", articulosActualizados: 4, habiaCambiado: 2, omitidos: 2,
    });

    expect(await leerCambio(cambioId)).toMatchObject({ CantidadArticulos: 5, HabiaCambiado: 2, Omitidos: 2 });
    expect(await renglones(cambioId)).toEqual({ APLICADO: 7, HABIA_CAMBIADO: 4, OMITIDO: 4 });
    expect(await precios(articulos)).toEqual([NUEVOS, NUEVOS, VIEJOS, [110, 143, null], NUEVOS]);
    const omitidos = await C.detalleCambio({ tenantId: TenantId, cambioId, resultado: "OMITIDO", limit: 10 });
    expect(omitidos).toMatchObject({ total: 4, cambio: { habiaCambiado: 2, omitidos: 2 } });
    expect(new Set(omitidos.data.map((r) => r.articuloId))).toEqual(new Set([deBaja, sinLista].map(Number)));
  });

  it.each([
    ["desactivada", { Activa: false }],
    ["borrada", { EstaEliminado: true }],
  ])("una lista %s se omite y el resto se aplica", async (_, data) => {
    const articulos = await deCien(3);
    const { cambioId } = await programar(articulos);
    await prisma.listaPrecio.updateMany({ where: { TenantId: F.proveedor.id, Id: F.proveedor.minorista }, data });

    expect((await aplicar(cambioId)).valor).toMatchObject({
      articulosActualizados: 3, habiaCambiado: 0, omitidos: 3,
    });
    expect(await renglones(cambioId)).toEqual({ APLICADO: 6, OMITIDO: 3 });
    expect(await precios(articulos)).toEqual(todos(articulos, [110, 143, 150]));
  });

  it("avisa las superposiciones con lo programado del comercio, en orden de aplicación (D8, C1)", async () => {
    const [a, b, c, d] = await deCien(4);
    const [ajeno] = await crearArticulos([100], { comercio: F.tienda });
    await programar([ajeno], {}, F.tienda);
    const cancelado = await programar([a, b, c, d]);
    expect((await cancelar(cancelado.cambioId)).status).toBe(200);
    expect((await aplicarAhora([d])).status).toBe(200);

    const tarde = await programar([a, b, c], { vigenteDesde: enDias(20) });
    expect(tarde.superposiciones).toEqual({ articulos: 0, cambios: [] });
    const temprano = await programar([c, d], { vigenteDesde: enDias(5) });
    const resumen = (p: typeof tarde, articulos: number) => ({
      id: p.cambioId, numero: p.numero, fecha: p.vigenteDesde, articulos,
    });
    expect(temprano.superposiciones).toEqual({ articulos: 1, cambios: [resumen(tarde, 1)] });

    const esperadas = { articulos: 3, cambios: [resumen(temprano, 2), resumen(tarde, 2)] };
    expect(await C.vistaPreviaCambio(F.proveedor.id, pedido([a, c, d]))).toMatchObject({
      articulos: 3, renglones: 9, superposiciones: esperadas,
    });
    expect((await aplicarAhora([a, c, d], { valor: 3 })).valor).toMatchObject({ superposiciones: esperadas });
  });

  // --- tarea diaria ----------------------------------------------------------------------

  it("un cambio cortado se completa en la corrida siguiente, sin repetir lo aplicado (D6, C7, C8)", async () => {
    const articulos = await deCien(400);
    const { cambioId } = await programar(articulos);
    await pasarAFecha(cambioId, DIA_TAREA);

    // Pasado el límite de tiempo, corta después del primer lote
    expect((await aplicar(cambioId, new Date(0))).valor).toMatchObject({
      estado: "INCOMPLETO", terminadoAhora: false, articulosActualizados: 167,
    });
    expect(await renglones(cambioId)).toEqual({ APLICADO: 501, PENDIENTE: 699 });
    expect(await precios(articulos)).toEqual([
      ...todos(articulos.slice(0, 167), NUEVOS), ...todos(articulos.slice(167), VIEJOS),
    ]);
    expect(await cancelar(cambioId)).toMatchObject({ status: 409, message: expect.stringContaining("ya se empezó") });
    const previa = await C.vistaPreviaCambio(F.proveedor.id, pedido(articulos));
    expect(previa.superposiciones.articulos).toBe(233);

    // Un precio ya aplicado y tocado después no se vuelve a escribir
    await prisma.articulo.updateMany({
      where: { TenantId: F.proveedor.id, Id: articulos[0] }, data: { PrecioCosto: 999 },
    });

    expect(await correrTarea()).toEqual({ aplicados: 1, incompletos: 0, errores: 0, pendientes: 0 });
    expect(await leerCambio(cambioId)).toMatchObject({ Estado: "APLICADO", HabiaCambiado: 0, Omitidos: 0 });
    expect(await renglones(cambioId)).toEqual({ APLICADO: 1200 });
    const finales = [[999, 143, 165], ...todos(articulos.slice(1), NUEVOS)];
    expect(await precios(articulos)).toEqual(finales);
    const [aviso] = await avisosDeLaTarea();
    expect(aviso).toMatchObject({
      EntidadId: String(cambioId), Tipo: "SUCCESS", Mensaje: "Se actualizaron los precios de 400 artículos.",
    });

    // Correrla otra vez no cambia nada
    expect(await correrTarea()).toEqual({ aplicados: 0, incompletos: 0, errores: 0, pendientes: 0 });
    expect(await precios(articulos)).toEqual(finales);
    expect(await avisosDeLaTarea()).toHaveLength(1);
  });

  it("aplica por fecha y número, gana el último y no toca los que todavía no vencen (R4, Q8)", async () => {
    const articulos = await deCien(2);
    const primero = await programar(articulos, { valor: 10 });
    const segundo = await programar(articulos, { valor: 20 });
    const masViejo = await programar(articulos, { valor: 50 });
    const futuro = await programar(articulos, { valor: 90 });
    await pasarAFecha(primero.cambioId, DIA_TAREA);
    await pasarAFecha(segundo.cambioId, DIA_TAREA);
    await pasarAFecha(masViejo.cambioId, sumarDias(DIA_TAREA, -1));
    await pasarAFecha(futuro.cambioId, sumarDias(DIA_TAREA, 1));

    expect(await correrTarea()).toEqual({ aplicados: 3, incompletos: 0, errores: 0, pendientes: 0 });

    // Sobre el precio original: no se suman
    expect(await precios(articulos)).toEqual(todos(articulos, [120, 156, 180]));
    const habiaCambiado = await Promise.all(
      [masViejo, primero, segundo].map(async (c) => (await leerCambio(c.cambioId)).HabiaCambiado),
    );
    expect(habiaCambiado).toEqual([0, 2, 2]);
    expect((await avisosDeLaTarea()).map((n) => n.EntidadId)).toEqual(
      [masViejo, primero, segundo].map((c) => String(c.cambioId)),
    );
    expect(await renglones(futuro.cambioId)).toEqual({ PENDIENTE: 6 });
  });

  it("dos corridas de la tarea a la vez no repiten nada", async () => {
    const articulos = await deCien(200);
    const { cambioId } = await programar(articulos);
    await pasarAFecha(cambioId, DIA_TAREA);

    const rs = await carrera(filaDelCambio(cambioId), () => correr(correrTarea), () => correr(correrTarea));

    expect(rs.map((r) => r.valor!.aplicados).sort()).toEqual([0, 1]);
    expect(await verificarTodoONada(cambioId, articulos)).toBe("APLICADO");
    expect(await avisosDeLaTarea()).toHaveLength(1);
  });

  // --- lo que ve la tienda -----------------------------------------------------------------

  const avisar = { aviso: { audiencia: "CLIENTES" as const, audienciaRefIds: [] } };
  const publicar = (articulos: bigint[]) =>
    prisma.publicacionArticulo.createMany({
      data: articulos.map((ArticuloId) => ({ TenantId: F.proveedor.id, ArticuloId })),
    });
  const verNovedad = (comunicadoId: number, page = 1, limit = 10) =>
    detalleNovedad(prisma, { tiendaTenantId: F.tienda.id, comunicadoId, page, limit });
  const proximos = (articuloIds: bigint[]) =>
    cambiosDeClientes(prisma, [
      { proveedorTenantId: F.proveedor.id, listaId: F.proveedor.mayorista, articuloIds },
    ]);

  it("la novedad y el catálogo muestran solo lo que cambia de precio en la lista de la tienda (D10, C2, C5)", async () => {
    // El primero, redondeado para abajo, cambia de margen (30 → 30,3 %) pero sigue en 130
    const articulos = await crearArticulos([100, 1000, 2000, 3000]);
    const [soloMargen, mil, dosMil, sinPublicar] = articulos;
    await publicar([soloMargen, mil, dosMil]);
    const cambio = await programar(articulos, {
      objetivo: "todas_las_listas", valor: 1, redondear: true, redondeoTipo: "floor", ...avisar,
    });
    expect(cambio).toMatchObject({ renglones: 8, aviso: { estado: "ENVIADO", alcanzados: 1, problema: null } });
    const comunicadoId = cambio.aviso!.comunicadoId;

    const novedad = await verNovedad(comunicadoId);
    expect(novedad).toMatchObject({
      tipo: "CAMBIO_PRECIO", esCliente: true,
      cambioPrecio: { fecha: cambio.vigenteDesde, estado: "PROGRAMADO", articulos: { pagination: { total: 2 } } },
    });
    const tabla = novedad.cambioPrecio!.articulos!.data;
    expect(tabla.map((a) => [a.precioAnterior, a.precioNuevo, a.sube])).toEqual([
      [1300, 1303, true], [2600, 2606, true],
    ]);
    const segunda = (await verNovedad(comunicadoId, 2, 1)).cambioPrecio!.articulos!;
    expect(segunda).toMatchObject({ pagination: { total: 2 }, data: [{ precioNuevo: 2606 }] });

    const proximo = await proximos(articulos);
    expect(proximo(soloMargen, 130)).toBeNull();
    expect(proximo(mil, 1300)).toEqual({ fecha: cambio.vigenteDesde, precio: 1303, sube: true });
    expect(proximo(sinPublicar, 3900)).toEqual({ fecha: cambio.vigenteDesde, precio: 3909, sube: true });

    // Cancelado: la novedad lo dice, el aviso desaparece y no sale otro comunicado (Q9)
    expect((await cancelar(cambio.cambioId)).status).toBe(200);
    expect((await verNovedad(comunicadoId)).cambioPrecio!.estado).toBe("CANCELADO");
    expect((await proximos(articulos))(mil, 1300)).toBeNull();
    const comunicados = await prisma.comunicadoProveedor.findMany({ where: { TenantId: F.proveedor.id } });
    expect(comunicados.map((c) => c.Estado)).toEqual(["ENVIADO"]);
  });

  it("al aplicarlo, la novedad deja de mostrar lo omitido y el catálogo no anuncia más nada", async () => {
    const articulos = await deCien(2);
    await publicar(articulos);
    const cambio = await programar(articulos, avisar);
    const comunicadoId = cambio.aviso!.comunicadoId;
    // El costo no se muestra: el próximo precio es el de la lista
    expect((await proximos(articulos))(articulos[0], 130)).toMatchObject({ precio: 143 });
    await prisma.precioLista.deleteMany({
      where: { TenantId: F.proveedor.id, ArticuloId: articulos[1], ListaPrecioId: F.proveedor.mayorista },
    });
    expect((await adelantar(cambio.cambioId)).valor).toMatchObject({ articulosActualizados: 2, omitidos: 1 });
    // Vuelve a tener precio, así que lo ve en el catálogo, pero ese cambio no lo tocó
    await prisma.precioLista.create({
      data: {
        TenantId: F.proveedor.id, ArticuloId: articulos[1], ListaPrecioId: F.proveedor.mayorista,
        PorcentajeGanancia: 30, PrecioFinal: 130,
      },
    });

    const { cambioPrecio } = await verNovedad(comunicadoId);
    expect(cambioPrecio).toMatchObject({
      estado: "APLICADO",
      articulos: { pagination: { total: 1 }, data: [{ precioAnterior: 130, precioNuevo: 143 }] },
    });
    expect((await proximos(articulos))(articulos[1], 130)).toBeNull();
  });

  it("programar con aviso mientras se cancela otro avisado: terminan los dos, sin deadlock", async () => {
    const articulos = await deCien(2);
    await publicar(articulos);
    const primero = await programar(articulos, avisar);

    const [cancelado, programado] = await Promise.all([
      cancelar(primero.cambioId),
      correr(() => pedirProgramar(articulos, { valor: 20, ...avisar })),
    ]);

    expect(cancelado.status).toBe(200);
    // Con un plan de un solo comunicado por día, el segundo no tiene cupo y no guarda nada
    const conCupo = F.limiteComunicados >= 2;
    expect(programado.status).toBe(conCupo ? 200 : 429);
    expect(await prisma.cambioPrecio.count({ where: { TenantId: F.proveedor.id } })).toBe(conCupo ? 2 : 1);
  });

  // --- borrados ------------------------------------------------------------------------------

  it("borrar definitivamente un producto se lleva sus renglones y deja los totales (C9)", async () => {
    const articulos = await deCien(3);
    const aplicado = await programar(articulos);
    expect((await aplicar(aplicado.cambioId)).status).toBe(200);
    const pendiente = await programar(articulos);
    const [borrado, ...quedan] = articulos;
    await prisma.articulo.updateMany({
      where: { TenantId: F.proveedor.id, Id: borrado }, data: { EstaEliminado: true },
    });

    sesion.actual = { tenantId: Number(F.proveedor.id) };
    const url = `http://localhost/api/productos?Id=${borrado}&permanente=true`;
    const res = await borrarProducto(new NextRequest(url, { method: "DELETE" }));

    expect(res.status).toBe(200);
    expect(await prisma.articulo.count({ where: { TenantId: F.proveedor.id } })).toBe(2);
    expect(await renglones(aplicado.cambioId)).toEqual({ APLICADO: 6 });
    expect(await renglones(pendiente.cambioId)).toEqual({ PENDIENTE: 6 });
    expect(await leerCambio(aplicado.cambioId)).toMatchObject({ CantidadArticulos: 3 });
    // El que estaba programado se aplica con lo que queda
    expect((await aplicar(pendiente.cambioId)).valor).toMatchObject({ articulosActualizados: 2, omitidos: 0 });
    expect(await precios(quedan)).toEqual(todos(quedan, [121, 157.3, 181.5]));
  });

  it("los cambios de precio no impiden eliminar un comercio desde el panel", async () => {
    // Sin precios de lista ni sucursal: con ellos la ruta ya fallaba antes de esta spec
    const comercio = await prisma.$transaction((tx) => crearComercio(tx, "descartable", "TIENDA"), { timeout: 30_000 });
    const where = { TenantId: comercio.id };
    await prisma.listaPrecio.deleteMany({ where });
    await prisma.sucursal.deleteMany({ where });
    const articulos = await crearArticulos([100], { comercio, sinListas: true });
    await programar(articulos, {}, comercio);

    sesion.actual = { isSuperAdmin: true };
    const url = `http://localhost/api/admin/tenants?id=${comercio.id}`;
    // Son unas 60 consultas seguidas: con la latencia desde acá no entran en los 5 s que da la ruta.
    // Solo se le alarga el tiempo; las consultas son las reales.
    const transaccion = prisma.$transaction.bind(prisma) as (fn: unknown, opciones?: object) => Promise<unknown>;
    const espia = vi
      .spyOn(prisma, "$transaction")
      .mockImplementation(((fn: unknown) => transaccion(fn, { timeout: 60_000 })) as never);
    const res = await borrarTenant(new NextRequest(url, { method: "DELETE" })).finally(() => espia.mockRestore());

    expect(res.status).toBe(200);
    expect(await prisma.tenant.count({ where: { Id: comercio.id } })).toBe(0);
    expect(await prisma.cambioPrecio.count({ where })).toBe(0);
    expect(await prisma.cambioPrecioDetalle.count({ where })).toBe(0);
  });

  it("borrar una lista se lleva sus renglones, y borrar el comercio, el cambio", async () => {
    const comercio = await prisma.$transaction((tx) => crearComercio(tx, "con listas", "TIENDA"), { timeout: 30_000 });
    const where = { TenantId: comercio.id };
    const articulos = await crearArticulos([100, 100], { comercio });
    await programar(articulos, {}, comercio);
    const contar = () => prisma.cambioPrecioDetalle.count({ where });
    expect(await contar()).toBe(6);

    await prisma.precioLista.deleteMany({ where });
    await prisma.listaPrecio.deleteMany({ where });
    expect(await contar()).toBe(2);
    await prisma.articulo.deleteMany({ where });
    await prisma.marca.deleteMany({ where });
    await prisma.rubro.deleteMany({ where });
    await prisma.unidadMedida.deleteMany({ where });
    await prisma.sucursal.deleteMany({ where });
    expect(await prisma.cambioPrecio.count({ where })).toBe(1);
    await prisma.tenant.deleteMany({ where: { Id: comercio.id } });
    expect(await prisma.cambioPrecio.count({ where })).toBe(0);
  });

  // --- volumen ---------------------------------------------------------------------------------

  async function medir<T>(fn: () => Promise<T>): Promise<{ segundos: number; valor: T }> {
    const inicio = performance.now();
    const valor = await fn();
    return { segundos: Math.round((performance.now() - inicio) / 100) / 10, valor };
  }
  /** Datos del cambio y tamaño de toda la tabla con sus índices (también crece por otros comercios). */
  async function espacio(cambioId: number) {
    const [f] = await prisma.$queryRaw<{ datos: number; tabla: number }[]>`
      SELECT COALESCE(SUM(pg_column_size(d.*)), 0)::float8 AS "datos",
        pg_total_relation_size('"CambioPrecioDetalle"')::float8 AS "tabla"
      FROM "CambioPrecioDetalle" AS d
      WHERE d."CambioId" = ${BigInt(cambioId)} AND d."TenantId" = ${F.proveedor.id}`;
    return f;
  }
  const enMB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  /** Renglones del cambio cuyo precio guardado no es el vigente. */
  async function malEscritos(cambioId: number): Promise<number> {
    const [f] = await prisma.$queryRaw<{ total: number }[]>`
      SELECT COUNT(*)::int AS "total"
      FROM "CambioPrecioDetalle" AS d
      JOIN "Articulo" AS a ON a."Id" = d."ArticuloId"
      LEFT JOIN "PrecioLista" AS p ON p."ArticuloId" = d."ArticuloId" AND p."ListaPrecioId" = d."ListaPrecioId"
      WHERE d."CambioId" = ${BigInt(cambioId)} AND d."TenantId" = ${F.proveedor.id}
        AND d."PrecioNuevo" IS DISTINCT FROM
          (CASE WHEN d."ListaPrecioId" IS NULL THEN a."PrecioCosto" ELSE p."PrecioFinal" END)`;
    return f.total;
  }

  const VOLUMENES = [...new Set([Math.min(3_000, RENGLONES_MAX), RENGLONES_MAX])];

  it.each(VOLUMENES)("volumen: programa y aplica %i renglones", { timeout: TIMEOUT_VOLUMEN }, async (pedidos) => {
    const articulos = await crearArticulos(Array.from({ length: Math.ceil(pedidos / 3) }, (_, i) => 100 + i));
    const total = articulos.length * 3;
    const vacio = await espacio(0);

    const alta = await medir(() => programar(articulos));
    const { cambioId } = alta.valor;
    expect(alta.valor.renglones).toBe(total);
    const programado = await espacio(cambioId);

    const aplicado = await medir(() => aplicar(cambioId));
    const final = await espacio(cambioId);
    console.log(
      `[PREC-001] ${total} renglones: programar ${alta.segundos} s, aplicar por lotes ${aplicado.segundos} s ` +
        `(presupuesto de la tarea: ${tareaDiaria.MS_TAREA / 1000} s). Datos ${enMB(final.datos)}; la tabla creció ` +
        `${enMB(programado.tabla - vacio.tabla)} al programar y ${enMB(final.tabla - programado.tabla)} al aplicar`,
    );

    expect(aplicado.valor).toMatchObject({ status: 200, valor: { articulosActualizados: articulos.length } });
    expect(await renglones(cambioId)).toEqual({ APLICADO: total });
    expect(await malEscritos(cambioId)).toBe(0);
  });

  it.each(VOLUMENES)("volumen: Aplicar ahora con %i renglones", { timeout: TIMEOUT_VOLUMEN }, async (pedidos) => {
    const articulos = await crearArticulos(Array.from({ length: Math.ceil(pedidos / 3) }, (_, i) => 100 + i));
    const { segundos, valor: r } = await medir(() => aplicarAhora(articulos));
    console.log(`[PREC-001] ${articulos.length * 3} renglones: Aplicar ahora ${segundos} s (${r.status})`);

    expect(r).toMatchObject({ status: 200, valor: { motivo: null, articulosActualizados: articulos.length } });
    const { cambioId } = r.valor as { cambioId: number };
    expect(await renglones(cambioId)).toEqual({ APLICADO: articulos.length * 3 });
    expect(await malEscritos(cambioId)).toBe(0);
  });
});
