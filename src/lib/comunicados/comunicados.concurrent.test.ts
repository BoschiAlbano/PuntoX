/**
 * SPEC-PROV-012 T13 (R3, R4, D13, D14, PQ4): comunicados contra PostgreSQL de prueba, con las
 * funciones reales. No se simula ningún resultado: el mock de `notificarComercios` llama al real y
 * solo permite frenar un lote antes de confirmarlo.
 *
 * SE SALTEA salvo que exista `COMUNICADOS_DB_TESTS=1`, para que `pnpm test` nunca toque la base:
 *
 *   COMUNICADOS_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run \
 *     src/lib/comunicados/comunicados.concurrent.test.ts
 *
 * Datos: un proveedor y tres tiendas con un nombre único por corrida; al terminar se borran, también
 * si algo falla. La tarea diaria recorre TODOS los proveedores de la base: antes de cada corrida se
 * comprueba que ningún otro comercio tenga algo pendiente y, si lo tiene, la prueba falla sin correrla.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "../../../prisma/generated/prisma";
import { fechaArgentina, fechaStringADb } from "@/lib/utils/rangoFechas";

const ACTIVO = process.env.COMUNICADOS_DB_TESTS === "1";
const TIMEOUT = 90_000;
const DIA = 24 * 60 * 60_000;

const { lote } = vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.COMUNICADOS_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=10&pool_timeout=30`;
  }
  return { lote: { antesDeConfirmar: null as null | (() => Promise<void>) } };
});
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/notificaciones/notificar")>();
  return {
    ...real,
    notificarComercios: async (...args: Parameters<typeof real.notificarComercios>) => {
      const creadas = await real.notificarComercios(...args);
      await lote.antesDeConfirmar?.();
      return creadas;
    },
  };
});

let prisma: typeof import("@/DB/prisma").default;
let envio: typeof import("./envio");
let correrTareaDiaria: typeof import("./tareaDiaria").correrTareaDiaria;
let invitarASerCliente: typeof import("./seguidores").invitarASerCliente;
let metricasDeComunicados: typeof import("./metricas").metricasDeComunicados;

/** Único por corrida: identifica lo que se borra al final. */
const COMERCIO = `PROV-012 concurrencia ${Date.now().toString(36)}`;
const F = {
  proveedor: 0n,
  /** 0 y 1 son clientes; la 2 solo sigue al proveedor. */
  tiendas: [] as bigint[],
  deposito: 0n,
  clientes: [] as bigint[],
  articulos: [] as bigint[],
  limite: 0,
};
const propios = () => [F.proveedor, ...F.tiendas];

// --- datos --------------------------------------------------------------------

async function crearComercios() {
  const [plan, localidad, iva, condicionIva] = await Promise.all([
    prisma.planSaaS.findFirstOrThrow({
      where: { LimiteComunicadosDiarios: { gt: 0 } },
      orderBy: { LimiteComunicadosDiarios: "asc" },
    }),
    prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.iva.findFirstOrThrow({ where: { EstaEliminado: false }, orderBy: { Id: "asc" } }),
    prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } }),
  ]);
  F.limite = plan.LimiteComunicadosDiarios;

  await prisma.$transaction(
    async (tx) => {
      const crear = async (sufijo: string, Tipo: "PROVEEDOR" | "TIENDA") => {
        const { Id } = await tx.tenant.create({
          data: { Nombre: `${COMERCIO} ${sufijo}`, Tipo, PlanId: plan.Id, OnboardingCompleto: true },
        });
        const sucursal = await tx.sucursal.create({
          data: { TenantId: Id, Nombre: "Central", EsPrincipal: true },
        });
        return { id: Id, sucursal: sucursal.Id };
      };
      const persona = (TenantId: bigint, Nombre: string) =>
        tx.persona.create({
          data: {
            TenantId, Nombre, Apellido: "PROV-012", Direccion: "Prueba",
            LocalidadId: localidad.Id, EstaEliminado: false,
          },
        });

      const proveedor = await crear("proveedor", "PROVEEDOR");
      F.proveedor = proveedor.id;
      F.deposito = proveedor.sucursal;
      const TenantId = proveedor.id;
      const comun = { TenantId, EstaEliminado: false };
      await tx.perfilProveedor.create({ data: { TenantId, DepositoPedidosId: F.deposito } });
      const lista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Lista", PorDefecto: true } });

      for (let i = 0; i < 3; i++) {
        const tienda = await crear(`tienda ${i + 1}`, "TIENDA");
        F.tiendas.push(tienda.id);
        await tx.seguimientoProveedor.create({
          data: { ProveedorTenantId: TenantId, TiendaTenantId: tienda.id },
        });
        const { Id } = await persona(TenantId, `Cliente ${i + 1}`);
        F.clientes.push(Id);
        await tx.persona_Cliente.create({
          data: {
            Id, CondicionIvaId: condicionIva.Id, ActivarCtaCte: false, TieneLimiteCompra: false,
            MontoMaximoCtaCte: 0, ListaPrecioId: lista.Id,
          },
        });
        if (i === 2) continue;
        await tx.vinculoComercial.create({
          data: {
            ProveedorTenantId: TenantId, TiendaTenantId: tienda.id, PersonaClienteId: Id,
            SucursalEntregaId: tienda.sucursal, Estado: "APROBADO", Origen: "SOLICITUD",
          },
        });
      }

      // La invitación avisa a los administradores de la tienda
      const tienda = F.tiendas[2];
      const { Id: EmpleadoId } = await persona(tienda, "Admin");
      await tx.persona_Empleado.create({ data: { Id: EmpleadoId, Legajo: 1 } });
      const clave = COMERCIO.replaceAll(" ", "-").toLowerCase();
      const usuario = await tx.usuario.create({
        data: {
          TenantId: tienda, EmpleadoId, Nombre: clave, AuthUserId: clave,
          EstaBloqueado: false, EstaEliminado: false,
        },
      });
      const rol = await tx.perfiles.create({
        data: { TenantId: tienda, Descripcion: "Administrador", Tipo: "ADMINISTRADOR", EstaEliminado: false },
      });
      await tx.perfilUsuario.create({
        data: { Perfil_Id: rol.Id, Usuario_Id: usuario.Id, TenantId: tienda },
      });

      const catalogo = { ...comun, Descripcion: "PROV-012" };
      const marca = await tx.marca.create({ data: catalogo });
      const rubro = await tx.rubro.create({ data: catalogo });
      const unidad = await tx.unidadMedida.create({ data: catalogo });
      for (let i = 0; i < 4; i++) {
        const { Id: ArticuloId } = await tx.articulo.create({
          data: {
            ...comun, MarcaId: marca.Id, RubroId: rubro.Id, UnidadMedidaId: unidad.Id, IvaId: iva.Id,
            Codigo: i + 1, CodigoBarra: `PROV012-${i + 1}`, Descripcion: `Artículo PROV-012 ${i + 1}`,
            ActivarLimiteVenta: false, LimiteVenta: 0, ActivarHoraVenta: false,
            HoraLimiteVentaDesde: new Date(0), HoraLimiteVentaHasta: new Date(0),
            PermiteStockNegativo: false, DescuentaStock: true, StockMinimo: 0, VencimientoDias: 0,
          },
        });
        F.articulos.push(ArticuloId);
        await tx.precioLista.create({
          data: { TenantId, ArticuloId, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: 100 },
        });
        await tx.articuloStock.create({
          data: { TenantId, ArticuloId, SucursalId: F.deposito, Stock: 10 },
        });
        await tx.publicacionArticulo.create({ data: { TenantId, ArticuloId } });
      }
    },
    { timeout: 60_000, maxWait: 20_000 }
  );
}

/** Deja los comercios propios sin comunicados, avisos ni marcas. */
async function limpiarMovimientos() {
  const ids = propios();
  if (ids.length !== 4 || ids.some((id) => !id)) throw new Error("Faltan los comercios de prueba");
  await prisma.notificacion.deleteMany({ where: { TenantId: { in: ids } } });
  await prisma.comunicadoProveedor.deleteMany({ where: { TenantId: F.proveedor } });
  await prisma.avisoReposicion.deleteMany({ where: { TiendaTenantId: { in: F.tiendas } } });
  await prisma.publicacionArticulo.updateMany({
    where: { TenantId: F.proveedor },
    data: { AvisarNuevoPendiente: false },
  });
}

/** Borra los comercios de ESTA corrida, por su nombre único. */
async function borrarComercios() {
  const deLaCorrida = { Nombre: { startsWith: `${COMERCIO} ` } };
  const ids = (await prisma.tenant.findMany({ where: deLaCorrida, select: { Id: true } })).map((t) => t.Id);
  if (ids.length === 0) return;
  const where = { TenantId: { in: ids } };
  const Persona = where;
  await prisma.notificacion.deleteMany({ where });
  await prisma.comunicadoProveedor.deleteMany({ where });
  await prisma.avisoReposicion.deleteMany({ where: { TiendaTenantId: { in: ids } } });
  await prisma.seguimientoProveedor.deleteMany({ where: { ProveedorTenantId: { in: ids } } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId: { in: ids } } } });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId: { in: ids } } });
  await prisma.vinculoComercial.deleteMany({ where: { ProveedorTenantId: { in: ids } } });
  await prisma.publicacionArticulo.deleteMany({ where });
  await prisma.precioLista.deleteMany({ where });
  await prisma.articuloStock.deleteMany({ where });
  await prisma.articulo.deleteMany({ where });
  await prisma.marca.deleteMany({ where });
  await prisma.rubro.deleteMany({ where });
  await prisma.unidadMedida.deleteMany({ where });
  await prisma.perfilProveedor.deleteMany({ where });
  await prisma.perfilUsuario.deleteMany({ where });
  await prisma.perfiles.deleteMany({ where });
  await prisma.usuario.deleteMany({ where });
  await prisma.persona_Cliente.deleteMany({ where: { Persona } });
  await prisma.persona_Empleado.deleteMany({ where: { Persona } });
  await prisma.persona.deleteMany({ where });
  await prisma.listaPrecio.deleteMany({ where });
  await prisma.sucursal.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { Id: { in: ids }, ...deLaCorrida } });
  expect(await prisma.tenant.count({ where: deLaCorrida }), "quedaron comercios de prueba").toBe(0);
}

// --- acciones y lecturas --------------------------------------------------------

async function crearComunicado(
  datos: Partial<Prisma.ComunicadoProveedorUncheckedCreateInput> = {}
): Promise<bigint> {
  const { Id } = await prisma.comunicadoProveedor.create({
    data: {
      TenantId: F.proveedor, Tipo: "AVISO", Titulo: "Prueba", Mensaje: "Prueba PROV-012",
      Audiencia: "CLIENTES", ...datos,
    },
  });
  return Id;
}

/** Comunicado ya enviado, con sus tiendas sin avisar. */
const crearEnviado = (tiendas: bigint[], datos: Partial<Prisma.ComunicadoProveedorUncheckedCreateInput> = {}) =>
  crearComunicado({
    Estado: "ENVIADO",
    FechaEnvio: new Date(),
    Destinatarios: { create: tiendas.map((TiendaTenantId) => ({ TiendaTenantId })) },
    ...datos,
  });

const contarAvisos = (comunicadoId: bigint) =>
  prisma.notificacion.count({
    where: { EntidadTipo: envio.ENTIDAD_COMUNICADO, EntidadId: String(comunicadoId) },
  });

/** Avisos de las tiendas propias, como "tienda:comunicado", ordenados. */
async function avisosPropios(): Promise<string[]> {
  const filas = await prisma.notificacion.findMany({
    where: { TenantId: { in: propios() }, EntidadTipo: envio.ENTIDAD_COMUNICADO },
    select: { TenantId: true, EntidadId: true },
  });
  return filas.map((n) => `${n.TenantId}:${n.EntidadId}`).sort();
}

/** Corta la prueba si la tarea diaria fuera a tocar a otro comercio. Solo lee. */
async function exigirBaseSinPendientesAjenos() {
  const TenantId = { notIn: propios() };
  const [marcadas, reposiciones, programados, sinAvisar] = await Promise.all([
    prisma.publicacionArticulo.count({ where: { TenantId, AvisarNuevoPendiente: true } }),
    prisma.avisoReposicion.count({ where: { Publicacion: { TenantId } } }),
    prisma.comunicadoProveedor.count({
      where: {
        TenantId,
        Estado: "PROGRAMADO",
        FechaProgramada: { lte: fechaStringADb(fechaArgentina(new Date())) },
      },
    }),
    // Los de un comunicado retirado no se avisan nunca: no son trabajo pendiente
    prisma.comunicadoDestinatario.count({
      where: { Notificado: false, Comunicado: { TenantId, Estado: "ENVIADO" } },
    }),
  ]);
  if (marcadas + reposiciones + programados + sinAvisar > 0) {
    throw new Error(
      "NO se corrió la tarea diaria: otros comercios de la base tienen trabajo pendiente " +
        `(publicaciones marcadas: ${marcadas}, avisos de reposición: ${reposiciones}, ` +
        `programados vencidos: ${programados}, destinatarios sin avisar: ${sinAvisar})`
    );
  }
}

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Separa los que salieron bien de los errores. */
function separar<T>(rs: PromiseSettledResult<T>[]) {
  return {
    bien: rs.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
    mal: rs.flatMap((r) => (r.status === "rejected" ? [r.reason] : [])),
  };
}

// --------------------------------------------------------------------------------

describe.skipIf(!ACTIVO)("PROV-012 T13: comunicados en PostgreSQL de prueba", { timeout: TIMEOUT }, () => {
  let conectado = false;

  beforeAll(async () => {
    if (process.env.DATABASE_URL?.startsWith("postgresql://test:test@localhost:5432/test")) {
      throw new Error("DATABASE_URL es el valor por defecto de los tests: cargá el .env de la base de prueba");
    }
    ({ default: prisma } = await import("@/DB/prisma"));
    conectado = true;
    envio = await import("./envio");
    ({ correrTareaDiaria } = await import("./tareaDiaria"));
    ({ invitarASerCliente } = await import("./seguidores"));
    ({ metricasDeComunicados } = await import("./metricas"));
    await crearComercios();
  }, TIMEOUT);

  beforeEach(async () => {
    lote.antesDeConfirmar = null;
    await limpiarMovimientos();
  }, TIMEOUT);

  afterAll(async () => {
    if (!conectado) return;
    try {
      await borrarComercios();
    } finally {
      await prisma.$disconnect();
    }
  }, TIMEOUT);

  it("con lugar para uno, dos envíos a la vez: sale uno y el otro da 429", async () => {
    for (let i = 1; i < F.limite; i++) await crearEnviado([]);
    const ids = [await crearComunicado({ Titulo: "A" }), await crearComunicado({ Titulo: "B" })];

    const rs = await Promise.allSettled(
      ids.map((comunicadoId) => envio.enviarComunicado({ proveedorTenantId: F.proveedor, comunicadoId }))
    );

    const { bien, mal } = separar(rs);
    expect(bien).toEqual([{ alcanzados: 2, pendientes: 0 }]);
    expect(mal).toHaveLength(1);
    expect(mal[0]).toMatchObject({ statusCode: 429 });

    const ganador = ids[rs.findIndex((r) => r.status === "fulfilled")];
    const perdedor = ids.find((id) => id !== ganador)!;
    expect(await avisosPropios()).toEqual([`${F.tiendas[0]}:${ganador}`, `${F.tiendas[1]}:${ganador}`].sort());
    const quedo = await prisma.comunicadoProveedor.findUniqueOrThrow({
      where: { Id: perdedor },
      select: { Estado: true, FechaEnvio: true, _count: { select: { Destinatarios: true } } },
    });
    expect(quedo).toEqual({ Estado: "BORRADOR", FechaEnvio: null, _count: { Destinatarios: 0 } });
  });

  it("dos tareas diarias a la vez no repiten nada y una tercera no crea nada", async () => {
    const [t1, t2] = F.tiendas;
    const [nuevo1, nuevo2, repuesto] = F.articulos;
    await exigirBaseSinPendientesAjenos();

    const programado = await crearComunicado({
      Estado: "PROGRAMADO",
      FechaProgramada: fechaStringADb(fechaArgentina(new Date())),
    });
    await prisma.publicacionArticulo.updateMany({
      where: { TenantId: F.proveedor, ArticuloId: { in: [nuevo1, nuevo2] } },
      data: { AvisarNuevoPendiente: true },
    });
    const { Id: PublicacionId } = await prisma.publicacionArticulo.findUniqueOrThrow({
      where: { ArticuloId: repuesto },
      select: { Id: true },
    });
    await prisma.avisoReposicion.create({ data: { TiendaTenantId: t1, PublicacionId } });

    const corridas = await Promise.all([correrTareaDiaria(), correrTareaDiaria()]);

    const suma = (clave: "programadosEnviados" | "productosNuevos" | "reposiciones" | "errores") =>
      corridas[0][clave] + corridas[1][clave];
    expect({
      programados: suma("programadosEnviados"),
      nuevos: suma("productosNuevos"),
      reposiciones: suma("reposiciones"),
      errores: suma("errores"),
    }).toEqual({ programados: 1, nuevos: 1, reposiciones: 1, errores: 0 });

    const leer = () =>
      prisma.comunicadoProveedor.findMany({
        where: { TenantId: F.proveedor },
        orderBy: { Id: "asc" },
        select: { Id: true, Tipo: true, Estado: true, ArticuloIds: true },
      });
    const comunicados = await leer();
    expect(comunicados).toHaveLength(3);
    const nuevos = comunicados.find((c) => c.Tipo === "NUEVO_PRODUCTO")!;
    const reposicion = comunicados.find((c) => c.Tipo === "REPOSICION")!;
    expect(comunicados.find((c) => c.Id === programado)).toMatchObject({ Estado: "ENVIADO" });
    expect(nuevos).toMatchObject({ Estado: "ENVIADO", ArticuloIds: [nuevo1, nuevo2] });
    expect(reposicion).toMatchObject({ Estado: "ENVIADO", ArticuloIds: [repuesto] });

    const avisos = await avisosPropios();
    expect(avisos).toEqual(
      [
        `${t1}:${programado}`, `${t2}:${programado}`,
        `${t1}:${nuevos.Id}`, `${t2}:${nuevos.Id}`,
        `${t1}:${reposicion.Id}`,
      ].sort()
    );
    expect(await prisma.avisoReposicion.count({ where: { TiendaTenantId: { in: F.tiendas } } })).toBe(0);

    await exigirBaseSinPendientesAjenos();
    expect(await correrTareaDiaria()).toEqual({
      programadosEnviados: 0, devueltosABorrador: 0, productosNuevos: 0, reposiciones: 0,
      enviosCompletados: 0, errores: 0, cortada: false,
    });
    expect(await leer()).toEqual(comunicados);
    expect(await avisosPropios()).toEqual(avisos);
  });

  it("dos invitaciones a la vez mandan una sola", async () => {
    const tienda = F.tiendas[2];
    // Para invitar hay que estar en el directorio: solo durante esta prueba
    const mostrar = (visible: boolean) =>
      prisma.perfilProveedor.update({
        where: { TenantId: F.proveedor },
        data: { MostrarEnDirectorio: visible, EstadoVerificacion: visible ? "VERIFICADO" : "SIN_SOLICITAR" },
      });
    const { Id: seguimientoId } = await prisma.seguimientoProveedor.findUniqueOrThrow({
      where: { ProveedorTenantId_TiendaTenantId: { ProveedorTenantId: F.proveedor, TiendaTenantId: tienda } },
      select: { Id: true },
    });

    await mostrar(true);
    try {
      const invitar = () => invitarASerCliente(prisma, { proveedorTenantId: F.proveedor, seguimientoId });
      const { bien, mal } = separar(await Promise.allSettled([invitar(), invitar()]));
      expect(bien).toHaveLength(1);
      expect(mal).toHaveLength(1);
      expect(mal[0]).toMatchObject({ statusCode: 409, message: expect.stringContaining("Ya la invitaste") });

      const invitaciones = await prisma.notificacion.count({
        where: { TenantId: tienda, EntidadTipo: "SUGERENCIA_CLIENTE" },
      });
      expect(invitaciones).toBe(1);
      const { FechaSugerenciaCliente } = await prisma.seguimientoProveedor.findUniqueOrThrow({
        where: { Id: seguimientoId },
      });
      expect(FechaSugerenciaCliente).toEqual(bien[0].invitadoEl);
    } finally {
      await mostrar(false);
    }
  });

  describe("retirar mientras se avisa", () => {
    const retirar = (comunicadoId: bigint) =>
      envio.retirarComunicado({ proveedorTenantId: F.proveedor, comunicadoId });

    /** No quedan avisos, y completar un envío pendiente tampoco los crea. */
    async function exigirSinAvisos(comunicadoId: bigint) {
      expect(await contarAvisos(comunicadoId)).toBe(0);
      await prisma.comunicadoDestinatario.create({
        data: { ComunicadoId: comunicadoId, TiendaTenantId: F.tiendas[2] },
      });
      expect(await envio.notificarPendientes({ comunicadoId })).toEqual({ notificados: 0, pendientes: 0 });
      expect(await contarAvisos(comunicadoId)).toBe(0);
    }

    it("con el lote sin confirmar, el retiro lo espera y borra sus avisos", async () => {
      const comunicadoId = await crearEnviado(F.tiendas.slice(0, 2));
      let soltar!: () => void;
      const suelto = new Promise<void>((r) => (soltar = r));
      let avisando!: Promise<{ notificados: number; pendientes: number }>;
      const enLote = new Promise<void>((resolve, reject) => {
        lote.antesDeConfirmar = () => {
          resolve();
          return suelto;
        };
        avisando = envio.notificarPendientes({ comunicadoId });
        avisando.catch(reject);
      });
      await enLote;

      let retirado = false;
      const retiro = retirar(comunicadoId).then(() => void (retirado = true));
      try {
        await esperar(1_500);
        expect(retirado, "el retiro no esperó al lote").toBe(false);
      } finally {
        soltar();
        await Promise.allSettled([avisando, retiro]);
      }
      expect((await avisando).notificados).toBe(2);
      await retiro;
      await exigirSinAvisos(comunicadoId);
    });

    it("sin frenar nada, en cualquier orden, no queda ningún aviso", async () => {
      for (const demora of [0, 100, 250, 400]) {
        const comunicadoId = await crearEnviado(F.tiendas.slice(0, 2));
        await Promise.all([
          envio.notificarPendientes({ comunicadoId }),
          esperar(demora).then(() => retirar(comunicadoId)),
        ]);
        await exigirSinAvisos(comunicadoId);
      }
    });
  });

  it("las métricas cuentan solo los pedidos que corresponden, una vez cada uno", async () => {
    const [t1, t2, t3] = F.tiendas;
    const [a1, a2, otro] = F.articulos;
    const envioEl = new Date(Date.now() - 10 * DIA);
    const comunicadoId = await crearEnviado([t1, t2], { FechaEnvio: envioEl, ArticuloIds: [a1, a2] });
    const sinPedidos = await crearEnviado([t1], { FechaEnvio: envioEl, ArticuloIds: [F.articulos[3]] });
    await prisma.comunicadoDestinatario.updateMany({
      where: { ComunicadoId: comunicadoId, TiendaTenantId: t1 },
      data: { FechaLectura: new Date(), Clics: 3 },
    });

    const casos: { tienda: bigint; dias: number; articulos: bigint[]; Estado?: "CANCELADO" | "RECHAZADO" }[] = [
      { tienda: t1, dias: 1, articulos: [a1, a2] }, // el único que cuenta
      { tienda: t1, dias: 1, articulos: [a1], Estado: "CANCELADO" },
      { tienda: t1, dias: 1, articulos: [a1], Estado: "RECHAZADO" },
      { tienda: t2, dias: 7.01, articulos: [a1] },
      { tienda: t2, dias: -0.01, articulos: [a1] },
      { tienda: t3, dias: 1, articulos: [a1] },
      { tienda: t2, dias: 1, articulos: [otro] },
    ];
    for (const [i, c] of casos.entries()) {
      await prisma.pedidoB2B.create({
        data: {
          ProveedorTenantId: F.proveedor, TiendaTenantId: c.tienda, NumeroPedido: i + 1,
          PersonaClienteId: F.clientes[F.tiendas.indexOf(c.tienda)], DepositoId: F.deposito,
          Origen: "MARKETPLACE", Estado: c.Estado ?? "PENDIENTE", CondicionPago: "CONTRA_ENTREGA",
          Total: 100, MontoMinimoAplicado: 0, UsuarioCreadorId: 0,
          FechaCreacion: new Date(envioEl.getTime() + c.dias * DIA),
          Detalles: {
            create: c.articulos.map((ArticuloId) => ({
              ArticuloId, CodigoSnapshot: 1, DescripcionSnapshot: "PROV-012", CodigoBarraSnapshot: "PROV012",
              NombreUnidadVentaSnapshot: "Unidad", UnidadesPorBultoSnapshot: 1, CantidadPedida: 1,
              PrecioUnitario: 100, Subtotal: 100,
            })),
          },
        },
      });
    }

    const metricas = await metricasDeComunicados(prisma, {
      proveedorTenantId: F.proveedor,
      ids: [comunicadoId, sinPedidos],
    });
    expect(Object.fromEntries(metricas)).toEqual({
      [String(comunicadoId)]: { alcanzados: 2, leidos: 1, clics: 3, pedidos: 1 },
      [String(sinPedidos)]: { alcanzados: 1, leidos: 0, clics: 0, pedidos: 0 },
    });
  });
});
