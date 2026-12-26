/**
 * SPEC-PROV-011 T19: concurrencia de la baja de productos contra las reservas de pedidos B2B,
 * en una base PostgreSQL de PRUEBA.
 *
 * Usa Prisma REAL y las funciones reales (`darDeBajaArticulos`, `enviarPedido`, `aceptarPedido`,
 * `reservar`). Solo se mockean los avisos (`notificarAdministradores`) y el cliente de Supabase.
 *
 * SE SALTEA salvo que exista `BAJA_RESERVAS_DB_TESTS=1`, para que `pnpm test` nunca toque la base.
 * NO LA CORRAS sin coordinar el destino: tiene que ser una base descartable (nunca producción ni
 * la base compartida sin avisar), con las migraciones ya aplicadas por quien administra la base.
 * Correrlo SERIAL y con el `.env` de la base de prueba cargado:
 *
 *   BAJA_RESERVAS_DB_TESTS=1 npx vitest run src/lib/productos/bajaArticulos.concurrent.test.ts
 *
 * Datos: un proveedor y una tienda propios ("PROV-011 baja proveedor" y "PROV-011 baja tienda")
 * con su depósito, perfil, lista, cliente, vínculo APROBADO y tres artículos propios (dos que
 * descuentan stock y uno que no). Se reutilizan si ya existen. Nunca se lee ni modifica otro
 * comercio: todo se filtra por esos ids. Antes de cada escenario se borran los pedidos del
 * proveedor propio y se reinician stock, reservas y `EstaEliminado` de los tres artículos.
 *
 * Invariante que se revisa después de CADA escenario (`afterEach`): ningún renglón de un pedido
 * abierto (EN_REVISION o PENDIENTE) apunta a un artículo dado de baja, y la reserva del stock
 * coincide con la suma de lo reservado en los renglones.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";

const ACTIVO = process.env.BAJA_RESERVAS_DB_TESTS === "1";
const TIMEOUT = 600_000;

vi.hoisted(() => {
  // Con la latencia a una base remota, el pool por defecto se queda corto para los escenarios paralelos
  if (
    process.env.BAJA_RESERVAS_DB_TESTS === "1" &&
    process.env.DATABASE_URL &&
    !process.env.DATABASE_URL.includes("connection_limit")
  ) {
    const sep = process.env.DATABASE_URL.includes("?") ? "&" : "?";
    process.env.DATABASE_URL += `${sep}connection_limit=20&pool_timeout=60`;
  }
});

vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({})),
}));

type PrismaCliente = typeof import("@/DB/prisma").default;
let prisma: PrismaCliente;
const M = {} as {
  baja: typeof import("@/lib/productos/bajaArticulos");
  crear: typeof import("@/lib/pedidos/crearPedido");
  handler: typeof import("@/lib/errors/handler");
};

const NOMBRE_PROVEEDOR = "PROV-011 baja proveedor";
const NOMBRE_TIENDA = "PROV-011 baja tienda";
const LOGIN_ADMIN = "prov011baja_admin";
const PRECIO = 100;

const F = {
  proveedorId: BigInt(0),
  tiendaId: BigInt(0),
  depositoId: BigInt(0),
  sucTiendaId: BigInt(0),
  adminId: BigInt(0),
  /** A1 y A2 descuentan stock; A3 no (sin control de stock). */
  A1: BigInt(0),
  A2: BigInt(0),
  A3: BigInt(0),
};

/** Resultado normalizado: si salió bien y, si no, el estado HTTP y el error crudo (para ver 40P01). */
interface Res {
  ok: boolean;
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  crudo?: unknown;
}

async function correr(fn: () => Promise<unknown>): Promise<Res> {
  try {
    await fn();
    return { ok: true, status: 200, body: null };
  } catch (error) {
    const res = M.handler.handleError(error);
    return { ok: false, status: res.status, body: await res.json(), crudo: error };
  }
}

/** ¿El error es un deadlock de Postgres (`40P01`)? */
function esDeadlock(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const x = e as { code?: unknown; meta?: { code?: unknown; message?: unknown }; message?: unknown };
  return (
    x.code === "40P01" ||
    x.meta?.code === "40P01" ||
    /deadlock/i.test(String(x.message ?? "")) ||
    /40P01|deadlock/i.test(String(x.meta?.message ?? ""))
  );
}

const baja = (ids: bigint[]) => correr(() => M.baja.darDeBajaArticulos(F.proveedorId, ids));

const enviar = (articuloIds: bigint[], cantidad = 1) =>
  correr(() =>
    M.crear.enviarPedido(prisma, {
      tiendaTenantId: F.tiendaId,
      usuarioId: F.adminId,
      proveedorId: F.proveedorId,
      renglones: articuloIds.map((id) => ({ articuloId: Number(id), cantidad })),
      condicionPago: "CONTRA_ENTREGA",
      sucursalEntregaId: F.sucTiendaId,
    }),
  );

const aceptar = (pedidoId: bigint) =>
  correr(() =>
    M.crear.aceptarPedido(prisma, {
      pedidoId,
      proveedorTenantId: F.proveedorId,
      usuarioId: F.adminId,
    }),
  );

// --- lecturas de verificación -----------------------------------------------

const ABIERTOS = ["EN_REVISION", "PENDIENTE"] as const;

const abiertosSobreArticulosDeBaja = () =>
  prisma.detallePedidoB2B.count({
    where: {
      Pedido: { ProveedorTenantId: F.proveedorId, Estado: { in: [...ABIERTOS] } },
      Articulo: { EstaEliminado: true },
    },
  });

const pedidosAbiertos = () =>
  prisma.pedidoB2B.findMany({
    where: { ProveedorTenantId: F.proveedorId, Estado: { in: [...ABIERTOS] } },
    select: { Id: true, Estado: true },
  });

const eliminado = async (id: bigint) =>
  (await prisma.articulo.findUniqueOrThrow({ where: { Id: id }, select: { EstaEliminado: true } })).EstaEliminado;

async function verificarInvariantes() {
  expect(await abiertosSobreArticulosDeBaja(), "pedido abierto sobre un artículo dado de baja").toBe(0);
  for (const id of [F.A1, F.A2]) {
    const fila = await prisma.articuloStock.findUnique({
      where: { ArticuloId_SucursalId: { ArticuloId: id, SucursalId: F.depositoId } },
    });
    const suma = await prisma.detallePedidoB2B.aggregate({
      _sum: { CantidadReservada: true },
      where: { ArticuloId: id, Pedido: { ProveedorTenantId: F.proveedorId } },
    });
    expect(Number(fila?.CantidadReservada ?? 0), "reserva distinta de la de los renglones").toBeCloseTo(
      Number(suma._sum.CantidadReservada ?? 0),
      2,
    );
  }
}

// --- fixture y limpieza (solo filas de los comercios propios) ------------------

async function purgarPedidos() {
  await prisma.pedidoB2BEvento.deleteMany({ where: { TenantId: F.proveedorId } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId: F.proveedorId } } });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId: F.proveedorId } });
}

/** Deja todo como al empezar: sin pedidos, artículos activos, stock 10 y sin reservas. */
async function resetear() {
  await purgarPedidos();
  await prisma.perfilProveedor.update({
    where: { TenantId: F.proveedorId },
    data: { UltimoNumeroPedido: 0, RevisarTodosLosPedidos: false },
  });
  await prisma.articulo.updateMany({
    where: { Id: { in: [F.A1, F.A2, F.A3] }, TenantId: F.proveedorId },
    data: { EstaEliminado: false },
  });
  for (const id of [F.A1, F.A2]) await fijarStock(id, 10, 0);
}

async function fijarStock(articuloId: bigint, stock: number, reservada: number) {
  await prisma.articuloStock.upsert({
    where: { ArticuloId_SucursalId: { ArticuloId: articuloId, SucursalId: F.depositoId } },
    update: { Stock: stock, CantidadReservada: reservada },
    create: {
      ArticuloId: articuloId,
      SucursalId: F.depositoId,
      TenantId: F.proveedorId,
      Stock: stock,
      CantidadReservada: reservada,
    },
  });
}

async function asegurarTenant(nombre: string, tipo: "PROVEEDOR" | "TIENDA", planId: bigint) {
  let tenant = await prisma.tenant.findFirst({ where: { Nombre: nombre, Tipo: tipo } });
  if (!tenant) {
    tenant = await prisma.tenant.create({
      data: { Nombre: nombre, Tipo: tipo, PlanId: planId, EstaActivo: true, OnboardingCompleto: true, EstaEliminado: false },
    });
  } else if (!tenant.EstaActivo || tenant.EstaEliminado || tenant.FechaVencimiento) {
    tenant = await prisma.tenant.update({
      where: { Id: tenant.Id },
      data: { EstaActivo: true, EstaEliminado: false, FechaVencimiento: null },
    });
  }
  // Salvaguarda: este archivo jamás debe trabajar sobre otro comercio
  expect(tenant.Nombre).toBe(nombre);
  return tenant;
}

async function asegurarSucursal(tenantId: bigint, nombre: string, principal: boolean) {
  const existente = await prisma.sucursal.findFirst({ where: { TenantId: tenantId, Nombre: nombre } });
  if (!existente) {
    return prisma.sucursal.create({
      data: { TenantId: tenantId, Nombre: nombre, EsPrincipal: principal, EstaActiva: true, EstaEliminado: false },
    });
  }
  if (!existente.EstaActiva || existente.EstaEliminado) {
    return prisma.sucursal.update({ where: { Id: existente.Id }, data: { EstaActiva: true, EstaEliminado: false } });
  }
  return existente;
}

async function asegurarFixture() {
  const plan =
    (await prisma.planSaaS.findFirst({
      where: { OR: [{ TipoComercio: null }, { TipoComercio: "PROVEEDOR" }] },
      orderBy: { Id: "asc" },
    })) ?? (await prisma.planSaaS.findFirst({ orderBy: { Id: "asc" } }));
  if (!plan) throw new Error("No hay planes SaaS en la base de prueba");
  const localidad = await prisma.localidad.findFirst({ orderBy: { Id: "asc" } });
  if (!localidad) throw new Error("No hay localidades en la base de prueba");
  const condIva = await prisma.condicionIva.findFirst({
    where: { Descripcion: { contains: "Consumidor Final", mode: "insensitive" } },
  });
  if (!condIva) throw new Error("No existe la condición de IVA Consumidor Final");
  const iva21 = await prisma.iva.findFirst({ where: { Porcentaje: 21, EstaEliminado: false } });
  if (!iva21) throw new Error("No existe el IVA 21%");

  const proveedor = await asegurarTenant(NOMBRE_PROVEEDOR, "PROVEEDOR", plan.Id);
  const tienda = await asegurarTenant(NOMBRE_TIENDA, "TIENDA", plan.Id);
  const P = proveedor.Id;
  const T = tienda.Id;
  F.proveedorId = P;
  F.tiendaId = T;
  F.depositoId = (await asegurarSucursal(P, "PROV-011 Depósito", true)).Id;
  F.sucTiendaId = (await asegurarSucursal(T, "PROV-011 Local de la tienda", true)).Id;

  const lista =
    (await prisma.listaPrecio.findFirst({ where: { TenantId: P, Nombre: "PROV-011 lista" } })) ??
    (await prisma.listaPrecio.create({
      data: { TenantId: P, Nombre: "PROV-011 lista", PorDefecto: true, Activa: true, EstaEliminado: false },
    }));
  await prisma.listaPrecio.update({
    where: { Id: lista.Id },
    data: { EstaEliminado: false, Activa: true, PorDefecto: true },
  });

  let cliente = await prisma.persona.findFirst({
    where: { TenantId: P, Apellido: "PROV-011", Nombre: "Cliente baja" },
  });
  if (!cliente) {
    cliente = await prisma.persona.create({
      data: {
        TenantId: P,
        Apellido: "PROV-011",
        Nombre: "Cliente baja",
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidad.Id,
        EstaEliminado: false,
      },
    });
    await prisma.persona_Cliente.create({
      data: {
        Id: cliente.Id,
        CondicionIvaId: condIva.Id,
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        ListaPrecioId: lista.Id,
      },
    });
  } else {
    if (cliente.EstaEliminado) await prisma.persona.update({ where: { Id: cliente.Id }, data: { EstaEliminado: false } });
    await prisma.persona_Cliente.update({
      where: { Id: cliente.Id },
      data: { ListaPrecioId: lista.Id, ActivarCtaCte: false, TieneLimiteCompra: false },
    });
  }

  const buscarOCrear = async <R extends { Id: bigint }>(buscar: () => Promise<R | null>, crear: () => Promise<R>) =>
    (await buscar()) ?? (await crear());
  const marca = await buscarOCrear(
    () => prisma.marca.findFirst({ where: { TenantId: P, Descripcion: "PROV-011 marca" } }),
    () => prisma.marca.create({ data: { TenantId: P, Descripcion: "PROV-011 marca", EstaEliminado: false } }),
  );
  const rubro = await buscarOCrear(
    () => prisma.rubro.findFirst({ where: { TenantId: P, Descripcion: "PROV-011 rubro" } }),
    () => prisma.rubro.create({ data: { TenantId: P, Descripcion: "PROV-011 rubro", EstaEliminado: false } }),
  );
  const unidad = await buscarOCrear(
    () => prisma.unidadMedida.findFirst({ where: { TenantId: P, Descripcion: "PROV-011 unidad" } }),
    () => prisma.unidadMedida.create({ data: { TenantId: P, Descripcion: "PROV-011 unidad", EstaEliminado: false } }),
  );

  const articuloPropio = async (codigo: number, descuentaStock: boolean) => {
    const descripcion = `Artículo PROV-011 #${codigo}`;
    const a = await buscarOCrear(
      () => prisma.articulo.findFirst({ where: { TenantId: P, Descripcion: descripcion } }),
      () =>
        prisma.articulo.create({
          data: {
            TenantId: P,
            MarcaId: marca.Id,
            RubroId: rubro.Id,
            UnidadMedidaId: unidad.Id,
            IvaId: iva21.Id,
            Codigo: codigo,
            CodigoBarra: `PROV011-${codigo}`,
            Descripcion: descripcion,
            PrecioCosto: 0,
            ActivarLimiteVenta: false,
            LimiteVenta: 0,
            ActivarHoraVenta: false,
            HoraLimiteVentaDesde: new Date(0),
            HoraLimiteVentaHasta: new Date(0),
            PermiteStockNegativo: false,
            DescuentaStock: descuentaStock,
            StockMinimo: 0,
            VencimientoDias: 0,
            EstaEliminado: false,
          },
        }),
    );
    await prisma.articulo.update({
      where: { Id: a.Id },
      data: { DescuentaStock: descuentaStock, PermiteStockNegativo: false, EstaEliminado: false, EsCombo: false, TipoVenta: "UNIDAD" },
    });
    await prisma.precioLista.upsert({
      where: { ArticuloId_ListaPrecioId: { ArticuloId: a.Id, ListaPrecioId: lista.Id } },
      update: { PrecioFinal: PRECIO, PorcentajeGanancia: 0 },
      create: { TenantId: P, ArticuloId: a.Id, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: PRECIO },
    });
    const publicacion = {
      Visibilidad: "SOLO_CLIENTES" as const,
      NombreUnidadVenta: "Caja",
      UnidadesPorBulto: 6,
      CantidadMinima: 1,
      MultiploVenta: 1,
      MostrarStock: "EXACTO" as const,
      PermitePedirSinStock: false,
      EstaEliminado: false,
    };
    await prisma.publicacionArticulo.upsert({
      where: { ArticuloId: a.Id },
      update: publicacion,
      create: { TenantId: P, ArticuloId: a.Id, ...publicacion },
    });
    return a.Id;
  };
  F.A1 = await articuloPropio(9111, true);
  F.A2 = await articuloPropio(9112, true);
  F.A3 = await articuloPropio(9113, false);

  const perfil = {
    DepositoPedidosId: F.depositoId,
    MontoMinimoPedido: 0,
    AceptaContraEntrega: true,
    AceptaAnticipado: false,
    DiasToleranciaDeudaVencida: 0,
    RevisarTodosLosPedidos: false,
    PermiteRetiro: false,
    UltimoNumeroPedido: 0,
  };
  await prisma.perfilProveedor.upsert({ where: { TenantId: P }, update: perfil, create: { TenantId: P, ...perfil } });
  await prisma.vinculoComercial.upsert({
    where: { ProveedorTenantId_TiendaTenantId: { ProveedorTenantId: P, TiendaTenantId: T } },
    update: { PersonaClienteId: cliente.Id, SucursalEntregaId: F.sucTiendaId, Estado: "APROBADO" },
    create: {
      ProveedorTenantId: P,
      TiendaTenantId: T,
      PersonaClienteId: cliente.Id,
      SucursalEntregaId: F.sucTiendaId,
      Estado: "APROBADO",
      Origen: "SOLICITUD",
    },
  });

  // Usuario administrador del proveedor (solo lo anotan los eventos del pedido)
  const rol =
    (await prisma.perfiles.findFirst({ where: { TenantId: P, Descripcion: "PROV-011 Administrador" } })) ??
    (await prisma.perfiles.create({
      data: { TenantId: P, Descripcion: "PROV-011 Administrador", Tipo: "ADMINISTRADOR", EstaEliminado: false },
    }));
  let usuario = await prisma.usuario.findFirst({ where: { Nombre: LOGIN_ADMIN } });
  if (usuario && usuario.TenantId !== P) throw new Error(`El usuario ${LOGIN_ADMIN} existe en otro comercio: no se toca`);
  if (!usuario) {
    const persona = await prisma.persona.create({
      data: {
        TenantId: P,
        Apellido: "PROV-011",
        Nombre: "Admin",
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidad.Id,
        EstaEliminado: false,
      },
    });
    await prisma.persona_Empleado.create({ data: { Id: persona.Id, Legajo: 9111 } });
    usuario = await prisma.usuario.create({
      data: {
        EmpleadoId: persona.Id,
        Nombre: LOGIN_ADMIN,
        EstaBloqueado: false,
        EstaEliminado: false,
        TenantId: P,
        AuthUserId: "prov011-baja-admin",
      },
    });
  } else if (usuario.EstaBloqueado || usuario.EstaEliminado) {
    usuario = await prisma.usuario.update({
      where: { Id: usuario.Id },
      data: { EstaBloqueado: false, EstaEliminado: false },
    });
  }
  F.adminId = usuario.Id;
  await prisma.perfilUsuario.createMany({
    data: [{ Perfil_Id: rol.Id, Usuario_Id: usuario.Id, TenantId: P }],
    skipDuplicates: true,
  });
}

// ---------------------------------------------------------------------------
// Escenarios
// ---------------------------------------------------------------------------

describe.skipIf(!ACTIVO)(
  "PROV-011 T19: baja de productos vs reservas de pedidos (PostgreSQL de prueba)",
  { timeout: TIMEOUT },
  () => {
    beforeAll(async () => {
      if (process.env.DATABASE_URL === "postgresql://test:test@localhost:5432/test") {
        throw new Error(
          "DATABASE_URL es el valor por defecto de los tests: cargá la base de prueba acordada antes de correr BAJA_RESERVAS_DB_TESTS=1",
        );
      }
      ({ default: prisma } = await import("@/DB/prisma"));
      M.baja = await import("@/lib/productos/bajaArticulos");
      M.crear = await import("@/lib/pedidos/crearPedido");
      M.handler = await import("@/lib/errors/handler");

      const previo = await prisma.tenant.findFirst({ where: { Nombre: NOMBRE_PROVEEDOR, Tipo: "PROVEEDOR" } });
      if (previo) {
        F.proveedorId = previo.Id;
        await purgarPedidos();
      }
      await asegurarFixture();
      await resetear();
      console.info(
        `[PROV-011 T19] entorno: ${new URL(process.env.DATABASE_URL ?? "postgresql://?").host}; proveedor Id=${F.proveedorId}, tienda Id=${F.tiendaId}, artículos ${F.A1}, ${F.A2}, ${F.A3}`,
      );
    }, TIMEOUT);

    afterAll(async () => {
      if (prisma && F.proveedorId) await resetear();
    }, TIMEOUT);

    beforeEach(async () => {
      await resetear();
    }, TIMEOUT);

    afterEach(async () => {
      await verificarInvariantes();
    }, TIMEOUT);

    it("0. el entorno es el propio: comercios, artículos y stock del proveedor de prueba", async () => {
      const arts = await prisma.articulo.findMany({ where: { Id: { in: [F.A1, F.A2, F.A3] } } });
      expect(arts).toHaveLength(3);
      for (const a of arts) expect(a.TenantId).toBe(F.proveedorId);
      expect(await pedidosAbiertos()).toHaveLength(0);
    });

    describe("1. baja vs enviarPedido simultáneos sobre el mismo artículo (sin reserva previa)", () => {
      it("uno gana y el otro se rechaza limpio: nunca queda un pedido abierto con el artículo dado de baja", async () => {
        for (let ronda = 1; ronda <= 10; ronda++) {
          if (ronda > 1) await resetear();
          const [b, e] = await Promise.all([baja([F.A1]), enviar([F.A1])]);
          console.info(`[PROV-011 T19] 1a ronda ${ronda}: baja=${b.status}, enviar=${e.status}`);

          // Nadie muere por deadlock
          expect(esDeadlock(b.crudo), "deadlock en la baja").toBe(false);
          expect(esDeadlock(e.crudo), "deadlock en el envío").toBe(false);
          // Exactamente uno de los dos ganó
          expect([b.ok, e.ok].filter(Boolean)).toHaveLength(1);
          if (b.ok) {
            // La baja ganó: el envío ve el artículo de baja (409) o no lo encuentra publicado (400)
            expect([400, 409]).toContain(e.status);
            expect(await eliminado(F.A1)).toBe(true);
            expect(await pedidosAbiertos()).toHaveLength(0);
          } else {
            // El pedido ganó: la baja ve el pedido abierto y responde 409 PRODUCTOS_CON_RESERVAS
            expect(b.status).toBe(409);
            expect(JSON.stringify(b.body)).toContain("PRODUCTOS_CON_RESERVAS");
            expect(await eliminado(F.A1)).toBe(false);
            expect(await pedidosAbiertos()).toHaveLength(1);
          }
          await verificarInvariantes();
        }
      });

      it("con un artículo sin control de stock (no reserva) vale lo mismo", async () => {
        for (let ronda = 1; ronda <= 10; ronda++) {
          if (ronda > 1) await resetear();
          const [b, e] = await Promise.all([baja([F.A3]), enviar([F.A3])]);
          console.info(`[PROV-011 T19] 1b ronda ${ronda}: baja=${b.status}, enviar=${e.status}`);
          expect(esDeadlock(b.crudo)).toBe(false);
          expect(esDeadlock(e.crudo)).toBe(false);
          expect([b.ok, e.ok].filter(Boolean)).toHaveLength(1);
          if (!b.ok) expect(b.status).toBe(409);
          await verificarInvariantes();
        }
      });

      it("con el pedido en revisión (sin reserva) también: la baja no deja un EN_REVISION sobre un artículo de baja", async () => {
        await prisma.perfilProveedor.update({
          where: { TenantId: F.proveedorId },
          data: { RevisarTodosLosPedidos: true },
        });
        for (let ronda = 1; ronda <= 10; ronda++) {
          if (ronda > 1) {
            await resetear();
            await prisma.perfilProveedor.update({
              where: { TenantId: F.proveedorId },
              data: { RevisarTodosLosPedidos: true },
            });
          }
          const [b, e] = await Promise.all([baja([F.A1]), enviar([F.A1])]);
          console.info(`[PROV-011 T19] 1c ronda ${ronda}: baja=${b.status}, enviar=${e.status}`);
          expect(esDeadlock(b.crudo)).toBe(false);
          expect(esDeadlock(e.crudo)).toBe(false);
          expect([b.ok, e.ok].filter(Boolean)).toHaveLength(1);
          await verificarInvariantes();
        }
      });
    });

    describe("2. baja de varios artículos vs aceptarPedido, sin deadlock", () => {
      it("la baja de A1, A2 y A3 espera o se rechaza con 409; el pedido se acepta; sin 40P01", async () => {
        for (let ronda = 1; ronda <= 10; ronda++) {
          if (ronda > 1) await resetear();
          // Un pedido EN_REVISION con renglones en orden descendente (el peor caso para el orden de locks)
          await prisma.perfilProveedor.update({
            where: { TenantId: F.proveedorId },
            data: { RevisarTodosLosPedidos: true },
          });
          const creado = await enviar([F.A3, F.A2, F.A1]);
          expect(creado.ok, JSON.stringify(creado.body)).toBe(true);
          await prisma.perfilProveedor.update({
            where: { TenantId: F.proveedorId },
            data: { RevisarTodosLosPedidos: false },
          });
          const [pedido] = await pedidosAbiertos();
          expect(pedido.Estado).toBe("EN_REVISION");

          const [b, a] = await Promise.all([baja([F.A1, F.A2, F.A3]), aceptar(pedido.Id)]);
          console.info(`[PROV-011 T19] 2 ronda ${ronda}: baja=${b.status}, aceptar=${a.status}`);

          expect(esDeadlock(b.crudo), "deadlock en la baja").toBe(false);
          expect(esDeadlock(a.crudo), "deadlock en aceptarPedido").toBe(false);
          // Con el pedido abierto la baja SIEMPRE es 409 y no escribe; la aceptación sale bien
          expect(b.ok).toBe(false);
          expect(b.status).toBe(409);
          expect(JSON.stringify(b.body)).toContain("PRODUCTOS_CON_RESERVAS");
          expect(a.ok, JSON.stringify(a.body)).toBe(true);
          for (const id of [F.A1, F.A2, F.A3]) expect(await eliminado(id)).toBe(false);
          await verificarInvariantes();
        }
      });

      it("varias bajas y varios envíos cruzados a la vez: sin deadlock y con el invariante", async () => {
        const acciones: Promise<Res>[] = [];
        for (let i = 0; i < 4; i++) {
          acciones.push(baja([F.A1, F.A2, F.A3]));
          acciones.push(enviar([F.A3, F.A1]));
          acciones.push(enviar([F.A2, F.A1]));
        }
        const res = await Promise.all(acciones);
        console.info(`[PROV-011 T19] 2b: ${res.map((r) => r.status).join(", ")}`);
        for (const r of res) expect(esDeadlock(r.crudo), "deadlock").toBe(false);
        await verificarInvariantes();
      });
    });

    describe("3. baja individual con stock reservado", () => {
      it("CantidadReservada > 0: 409 PRODUCTOS_CON_RESERVAS y el artículo sigue activo", async () => {
        await fijarStock(F.A1, 10, 2);
        const b = await baja([F.A1]);
        expect(b.status).toBe(409);
        expect(JSON.stringify(b.body)).toContain("PRODUCTOS_CON_RESERVAS");
        expect(await eliminado(F.A1)).toBe(false);
        // La reserva "huérfana" de este escenario se limpia para el invariante
        await fijarStock(F.A1, 10, 0);
      });

      it("sin reservas ni pedidos: la baja se hace y un envío posterior no puede pedirlo", async () => {
        const b = await baja([F.A2]);
        expect(b.ok, JSON.stringify(b.body)).toBe(true);
        expect(await eliminado(F.A2)).toBe(true);
        const e = await enviar([F.A2]);
        expect(e.ok).toBe(false);
        expect(await pedidosAbiertos()).toHaveLength(0);
      });
    });
  },
);
