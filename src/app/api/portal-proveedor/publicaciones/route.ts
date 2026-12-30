/**
 * Publicaciones del proveedor (SPEC-PROV-004, §5.2, PD5 a PD7).
 *
 * - GET: listado paginado (`?q=&visibilidad=&aviso=&incluirQuitadas=`) o una
 *   publicación (`?Id=`).
 * - POST `{ articuloIds, configuracion?, avisarSeguidores? }`: publica varios artículos a la vez.
 * - PATCH `{ id, ...campos }` edita una; `{ ids, cambios }` es la acción masiva.
 * - DELETE `?Id=`: alterna la baja lógica (quitar / volver a publicar).
 *
 * El comercio sale siempre de la sesión (R7): todo filtra por `TenantId` y un id
 * ajeno es "no existe". Publicar no modifica artículos, precios ni stock (R8):
 * esta ruta solo escribe en `PublicacionArticulo`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  avisosDePublicacion,
  disponibleEnDeposito,
  listaParaCliente,
  motivoNoPublicable,
  validarCantidades,
} from "@/lib/marketplace";
import {
  detallesDeResolucion,
  estadoCategoriaDeRubro,
  mensajeRubroSinCategoria,
  MENSAJE_CAMBIO_EN_CURSO,
  mensajeRubrosSinCategoria,
  whereArticuloConCategoriaValida,
} from "@/lib/marketplace/categorias";
import { bloquearArticulos, conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";
import { createPaginationResponse } from "@/lib/pagination";
import {
  accionMasivaPublicacionesSchema,
  crearPublicacionesSchema,
  editarPublicacionSchema,
  esPatchMasivo,
  listarPublicacionesQuerySchema,
  type ConfiguracionPublicacionInput,
} from "@/lib/validations/publicacion.schema";

const MENSAJE_PUBLICACION_CAMBIO =
  "La publicación cambió mientras la modificabas; recargá y probá de nuevo";

/** Estados del vínculo cuyas listas de precios controla el aviso "Sin precio" (D15). */
const ESTADOS_VINCULO_VISIBLES = ["APROBADO", "SUSPENDIDO"] as const;

/** Locks para hacer PUBLICA: categorías globales y del comercio, ambos compartidos (plan: Locks). */
const locksParaPublicar = (tenantId: bigint) =>
  ({ global: "compartido", tenant: "compartido", tenantId }) as const;

/** Lo que se lee del rubro para saber si tiene categoría válida. */
const selectRubroConCategoria = (tenantId: bigint) => ({
  Descripcion: true,
  EstaEliminado: true,
  CategoriaMarketplace: {
    where: { TenantId: tenantId },
    select: { Categoria: { select: { EstaEliminado: true } } },
  },
});

type RubroConCategoria = {
  Descripcion: string;
  EstaEliminado: boolean;
  CategoriaMarketplace?: { Categoria: { EstaEliminado: boolean } }[];
};

/** `true` si el rubro tiene una categoría del Marketplace habilitada. */
function rubroConCategoriaValida(rubro: RubroConCategoria): boolean {
  const relacion = rubro.CategoriaMarketplace?.[0];
  return (
    estadoCategoriaDeRubro(
      relacion
        ? { categoriaEliminada: relacion.Categoria.EstaEliminado, rubroEliminado: rubro.EstaEliminado }
        : null,
    ) === "VALIDA"
  );
}

/**
 * Exige categoría válida en los rubros indicados (dentro de los locks). Si alguno no la
 * tiene, 400 con el mensaje y la ruta para completarla: nada se escribe (todo o nada).
 */
async function exigirCategoriaEnRubros(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  rubroIds: bigint[],
): Promise<void> {
  const unicos = [...new Set(rubroIds.map(String))].map(BigInt);
  if (unicos.length === 0) return;
  const rubros = await tx.rubro.findMany({
    where: { Id: { in: unicos }, TenantId: tenantId },
    select: { Id: true, ...selectRubroConCategoria(tenantId) },
  });
  const sinCategoria = rubros.filter((r) => !rubroConCategoriaValida(r));
  if (sinCategoria.length === 0) return;
  const nombres = sinCategoria.map((r) => r.Descripcion);
  throw createError.validation(
    mensajeRubrosSinCategoria(nombres),
    detallesDeResolucion({ rubros: sinCategoria.map((r) => ({ id: Number(r.Id), nombre: r.Descripcion })) }),
  );
}

/** `?Id=` es un entero positivo (misma regla que el `id` del PATCH). */
const idQuerySchema = editarPublicacionSchema.shape.id;

/** Lee `?Id=`: `null` si no viene, 400 si no es un id. */
function idDeLaQuery(req: NextRequest): bigint | null {
  const crudo = req.nextUrl.searchParams.get("Id");
  if (crudo === null || crudo === "") return null;
  const parsed = idQuerySchema.safeParse(crudo);
  if (!parsed.success) throw createError.validation("Id inválido");
  return BigInt(parsed.data);
}

/* ------------------------------ GET ------------------------------ */

type ListaBasica = { Id: bigint; Nombre: string };

/** Lo que hace falta del proveedor para calcular precio, disponible y avisos. */
type ContextoProveedor = {
  /** Depósito de pedidos (`PerfilProveedor.DepositoPedidosId`), `null` si no hay perfil. */
  depositoId: bigint | null;
  /** Hay al menos una lista de precios no eliminada (D12). */
  hayListas: boolean;
  /** Lista que vería una tienda sin lista propia (D12), `null` si no hay ninguna. */
  listaPorDefecto: ListaBasica | null;
  /** La lista por defecto y las de los clientes con vínculo visible (D15). */
  listasControladas: ListaBasica[];
};

/** Lee el perfil, las listas y los vínculos del proveedor y arma el contexto (D12, D15). */
async function cargarContexto(tenantId: bigint): Promise<ContextoProveedor> {
  const [perfil, listas, vinculos] = await Promise.all([
    prisma.perfilProveedor.findUnique({
      where: { TenantId: tenantId },
      select: { DepositoPedidosId: true },
    }),
    prisma.listaPrecio.findMany({
      where: { TenantId: tenantId, EstaEliminado: false },
      select: { Id: true, Nombre: true, PorDefecto: true, EstaEliminado: true },
    }),
    prisma.vinculoComercial.findMany({
      where: {
        ProveedorTenantId: tenantId,
        Estado: { in: [...ESTADOS_VINCULO_VISIBLES] },
        PersonaClienteId: { not: null },
      },
      select: { PersonaCliente: { select: { ListaPrecioId: true } } },
    }),
  ]);

  const porDefecto = listaParaCliente({ listaCliente: null, listas });
  const controladas = new Map<string, ListaBasica>();
  if (porDefecto) controladas.set(String(porDefecto.Id), porDefecto);

  // La lista de un cliente dada de baja no está en `listas`: ese cliente ve la por defecto
  for (const vinculo of vinculos) {
    const listaId = vinculo.PersonaCliente?.ListaPrecioId;
    if (listaId === null || listaId === undefined) continue;
    const lista = listas.find((l) => l.Id === listaId);
    if (lista) controladas.set(String(lista.Id), lista);
  }

  const resto = [...controladas.values()]
    .filter((l) => l.Id !== porDefecto?.Id)
    .sort((a, b) => a.Nombre.localeCompare(b.Nombre, "es", { sensitivity: "base" }));

  return {
    depositoId: perfil?.DepositoPedidosId ?? null,
    hayListas: listas.length > 0,
    listaPorDefecto: porDefecto ? { Id: porDefecto.Id, Nombre: porDefecto.Nombre } : null,
    listasControladas: porDefecto
      ? [{ Id: porDefecto.Id, Nombre: porDefecto.Nombre }, ...resto]
      : resto,
  };
}

/** `select` explícito de una publicación con lo que se muestra del artículo (nunca el costo). */
function selectPublicacion(tenantId: bigint, ctx: ContextoProveedor) {
  return {
    Id: true,
    Visibilidad: true,
    NombreUnidadVenta: true,
    UnidadesPorBulto: true,
    CantidadMinima: true,
    MultiploVenta: true,
    MostrarStock: true,
    PermitePedirSinStock: true,
    DescripcionLarga: true,
    FechaPublicacion: true,
    EstaEliminado: true,
    Articulo: {
      select: {
        Id: true,
        Codigo: true,
        CodigoBarra: true,
        Descripcion: true,
        Foto: true,
        DescuentaStock: true,
        EstaEliminado: true,
        TipoVenta: true,
        EsCombo: true,
        Marca: { select: { Descripcion: true } },
        Rubro: { select: selectRubroConCategoria(tenantId) },
        // Solo los precios de las listas controladas (D15)
        Precios: {
          where: { ListaPrecioId: { in: ctx.listasControladas.map((l) => l.Id) } },
          select: { ListaPrecioId: true, PrecioFinal: true },
        },
        // Solo el depósito de pedidos (R6): sin perfil, ninguna sucursal
        ArticuloStock: {
          where: {
            TenantId: tenantId,
            SucursalId: { in: ctx.depositoId !== null ? [ctx.depositoId] : [] },
          },
          select: { Stock: true, CantidadReservada: true, CantidadEnCalle: true },
        },
      },
    },
  };
}

type PublicacionLeida = Prisma.PublicacionArticuloGetPayload<{
  select: ReturnType<typeof selectPublicacion>;
}>;

/**
 * Fila que ve el proveedor:
 * `{ id, articulo: { id, codigo, codigoBarra, descripcion, foto, marca, rubro,
 * descuentaStock, dadoDeBaja }, visibilidad, nombreUnidadVenta, unidadesPorBulto,
 * cantidadMinima, multiploVenta, mostrarStock, permitePedirSinStock,
 * descripcionLarga, quitada, fechaPublicacion, disponible, precio, lista, avisos }`.
 *
 * `disponible`: stock del depósito de pedidos (`null` si no hay perfil). `precio` y
 * `lista`: los de la lista que vería una tienda sin lista propia (`null` si no hay
 * lista o el artículo no tiene precio en ella). `avisos`: `[{ tipo, texto, listaId? }]`.
 */
function filaPublicacion(p: PublicacionLeida, ctx: ContextoProveedor) {
  const articulo = p.Articulo;
  const precioDefecto = ctx.listaPorDefecto
    ? articulo.Precios.find((x) => x.ListaPrecioId === ctx.listaPorDefecto?.Id)
    : undefined;

  const avisos = avisosDePublicacion({
    articulo,
    listasControladas: ctx.listasControladas,
    listasConPrecio: articulo.Precios.map((x) => x.ListaPrecioId),
    hayListas: ctx.hayListas,
  }).map((a) => ({
    tipo: a.tipo,
    texto: a.texto,
    ...(a.listaId !== undefined ? { listaId: Number(a.listaId) } : {}),
  }));
  // SIN_CATEGORIA lo agrega la ruta: una PUBLICA activa cuyo rubro perdió la categoría válida
  if (p.Visibilidad === "PUBLICA" && !rubroConCategoriaValida(articulo.Rubro)) {
    avisos.push({
      tipo: "SIN_CATEGORIA",
      texto: mensajeRubroSinCategoria(articulo.Rubro.Descripcion),
    });
  }

  return {
    id: Number(p.Id),
    articulo: {
      id: Number(articulo.Id),
      codigo: articulo.Codigo,
      codigoBarra: articulo.CodigoBarra,
      descripcion: articulo.Descripcion,
      foto: articulo.Foto,
      marca: articulo.Marca.Descripcion,
      rubro: articulo.Rubro.Descripcion,
      descuentaStock: articulo.DescuentaStock,
      dadoDeBaja: articulo.EstaEliminado,
    },
    visibilidad: p.Visibilidad,
    nombreUnidadVenta: p.NombreUnidadVenta,
    unidadesPorBulto: p.UnidadesPorBulto,
    cantidadMinima: p.CantidadMinima,
    multiploVenta: p.MultiploVenta,
    mostrarStock: p.MostrarStock,
    permitePedirSinStock: p.PermitePedirSinStock,
    descripcionLarga: p.DescripcionLarga,
    quitada: p.EstaEliminado,
    fechaPublicacion: p.FechaPublicacion,
    disponible:
      ctx.depositoId === null ? null : disponibleEnDeposito(articulo.ArticuloStock[0]),
    precio: precioDefecto ? Number(precioDefecto.PrecioFinal) : null,
    lista: ctx.listaPorDefecto
      ? { id: Number(ctx.listaPorDefecto.Id), nombre: ctx.listaPorDefecto.Nombre }
      : null,
    avisos,
  };
}

/**
 * Filtro "Con avisos" en la consulta (PD7): artículo dado de baja, por peso, combo
 * o sin precio en alguna lista controlada, o pública sin categoría válida. Sin listas, todas las publicaciones
 * tienen aviso ("No tenés listas de precios"), así que no se filtra nada.
 */
function filtroConAvisos(
  ctx: ContextoProveedor,
  tenantId: bigint,
): Prisma.PublicacionArticuloWhereInput {
  if (!ctx.hayListas) return {};
  return {
    OR: [
      { Articulo: { EstaEliminado: true } },
      { Articulo: { TipoVenta: "PESO" } },
      { Articulo: { EsCombo: true } },
      // SIN_CATEGORIA: pública cuyo rubro no tiene categoría válida
      { Visibilidad: "PUBLICA", Articulo: { NOT: whereArticuloConCategoriaValida(tenantId) } },
      ...ctx.listasControladas.map((lista) => ({
        Articulo: { Precios: { none: { ListaPrecioId: lista.Id } } },
      })),
    ],
  };
}

/**
 * GET: sin `Id`, `{ data, pagination }` con las filas de `filaPublicacion`; con
 * `?Id=`, esa publicación sola (404 si no es del comercio; una quitada se devuelve con
 * `quitada: true`). El listado excluye las quitadas salvo con `?incluirQuitadas=true`.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const id = idDeLaQuery(req);
    const ctx = await cargarContexto(TenantId);
    const select = selectPublicacion(TenantId, ctx);

    if (id !== null) {
      const publicacion = await prisma.publicacionArticulo.findFirst({
        where: { Id: id, TenantId },
        select,
      });
      if (!publicacion) throw createError.notFound("Publicación no encontrada");
      return NextResponse.json(filaPublicacion(publicacion, ctx));
    }

    const query = listarPublicacionesQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    const { page, limit } = query;

    const condiciones: Prisma.PublicacionArticuloWhereInput[] = [];
    if (query.q) {
      condiciones.push({
        Articulo: {
          OR: [
            { Descripcion: { contains: query.q, mode: "insensitive" } },
            { CodigoBarra: { contains: query.q, mode: "insensitive" } },
          ],
        },
      });
    }
    if (query.aviso === "con_avisos") condiciones.push(filtroConAvisos(ctx, TenantId));

    const where: Prisma.PublicacionArticuloWhereInput = {
      TenantId,
      ...(query.incluirQuitadas ? {} : { EstaEliminado: false }),
      ...(query.visibilidad ? { Visibilidad: query.visibilidad } : {}),
      ...(condiciones.length > 0 ? { AND: condiciones } : {}),
    };

    const params = { page, limit, skip: (page - 1) * limit };
    const [total, publicaciones] = await Promise.all([
      prisma.publicacionArticulo.count({ where }),
      prisma.publicacionArticulo.findMany({
        where,
        orderBy: [{ FechaPublicacion: "desc" }, { Id: "desc" }],
        skip: params.skip,
        take: params.limit,
        select,
      }),
    ]);

    const data = publicaciones.map((p) => filaPublicacion(p, ctx));
    return NextResponse.json(createPaginationResponse(data, total, params));
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ POST ------------------------------ */

/** Campos de la publicación a partir de la configuración común (con sus valores por defecto). */
function datosDeConfiguracion(c: ConfiguracionPublicacionInput) {
  return {
    Visibilidad: c.visibilidad,
    NombreUnidadVenta: c.nombreUnidadVenta,
    UnidadesPorBulto: c.unidadesPorBulto,
    CantidadMinima: c.cantidadMinima,
    MultiploVenta: c.multiploVenta,
    MostrarStock: c.mostrarStock,
    PermitePedirSinStock: c.permitePedirSinStock,
    DescripcionLarga: c.descripcionLarga ?? null,
  };
}

/**
 * POST `{ articuloIds, configuracion?, avisarSeguidores? }` → 201
 * `{ publicadas, republicadas, yaPublicadas, rechazadas }`.
 *
 * - `publicadas`: publicaciones nuevas más las republicadas (`republicadas` es cuántas
 *   de ellas eran publicaciones quitadas que volvieron con la configuración nueva).
 * - `yaPublicadas`: ya tenían una publicación activa; no se tocan.
 * - `rechazadas`: `[{ articuloId, descripcion | null, motivo }]` (R4). Un artículo de
 *   otro comercio es "El artículo no existe" y no revela nada (R7).
 *
 * Con `avisarSeguidores`, lo que se publica en esta llamada entra en el próximo comunicado de
 * productos nuevos (SPEC-PROV-012 D9).
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const { articuloIds, configuracion, avisarSeguidores } = crearPublicacionesSchema.parse(
      await req.json().catch(() => null),
    );
    const datos = datosDeConfiguracion(configuracion);

    // PUBLICA exige categoría válida: verificación y escritura bajo los locks de categorías
    const hacePublica = datos.Visibilidad === "PUBLICA";
    const correr = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
      hacePublica
        ? conLocksDeCategorias(locksParaPublicar(TenantId), fn)
        : prisma.$transaction(fn);

    const resultado = await correr(async (tx) => {
      // Filas de los artículos bloqueadas ANTES de leer el rubro: nadie lo cambia mientras se publica
      if (hacePublica) await bloquearArticulos(tx, TenantId, articuloIds.map(BigInt));
      const articulos = await tx.articulo.findMany({
        where: { Id: { in: articuloIds.map(BigInt) }, TenantId },
        select: {
          Id: true,
          Descripcion: true,
          EstaEliminado: true,
          TipoVenta: true,
          EsCombo: true,
          RubroId: true,
        },
      });
      const articuloPorId = new Map(articulos.map((a) => [String(a.Id), a]));

      const existentes = articulos.length
        ? await tx.publicacionArticulo.findMany({
            where: { ArticuloId: { in: articulos.map((a) => a.Id) }, TenantId },
            select: { ArticuloId: true, EstaEliminado: true },
          })
        : [];
      const publicacionPorArticulo = new Map(existentes.map((p) => [String(p.ArticuloId), p]));

      const rechazadas: { articuloId: number; descripcion: string | null; motivo: string }[] = [];
      const nuevos: bigint[] = [];
      const quitados: bigint[] = [];
      let yaPublicadas = 0;

      for (const articuloId of articuloIds) {
        const articulo = articuloPorId.get(String(articuloId));
        const motivo = motivoNoPublicable(articulo);
        if (motivo) {
          rechazadas.push({
            articuloId: Number(articuloId),
            descripcion: articulo?.Descripcion ?? null,
            motivo,
          });
          continue;
        }
        const existente = publicacionPorArticulo.get(String(articuloId));
        if (!existente) nuevos.push(BigInt(articuloId));
        else if (existente.EstaEliminado) quitados.push(BigInt(articuloId));
        else yaPublicadas++;
      }

      // Se rechaza entero (400) si algún rubro de lo que se va a publicar no tiene categoría válida
      if (hacePublica) {
        const aEscribir = new Set([...nuevos, ...quitados].map(String));
        await exigirCategoriaEnRubros(
          tx,
          TenantId,
          articulos.filter((a) => aEscribir.has(String(a.Id))).map((a) => a.RubroId),
        );
      }

      let creadas = 0;
      if (nuevos.length > 0) {
        // `skipDuplicates`: si otra operación publicó el mismo artículo a la vez, cuenta como ya publicado
        const { count } = await tx.publicacionArticulo.createMany({
          data: nuevos.map((ArticuloId) => ({
            TenantId,
            ArticuloId,
            ...datos,
            AvisarNuevoPendiente: avisarSeguidores,
          })),
          skipDuplicates: true,
        });
        creadas = count;
        yaPublicadas += nuevos.length - count;
      }

      // `ArticuloId` es único: la publicación quitada se reutiliza con la configuración nueva
      let republicadas = 0;
      if (quitados.length > 0) {
        const { count } = await tx.publicacionArticulo.updateMany({
          where: { ArticuloId: { in: quitados }, TenantId, EstaEliminado: true },
          data: {
            ...datos,
            EstaEliminado: false,
            FechaPublicacion: new Date(),
            AvisarNuevoPendiente: avisarSeguidores,
          },
        });
        republicadas = count;
        yaPublicadas += quitados.length - count;
      }

      return { publicadas: creadas + republicadas, republicadas, yaPublicadas, rechazadas };
    });

    return NextResponse.json(resultado, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ PATCH ------------------------------ */

/**
 * Valida y guarda la edición de una publicación (404 si no es del comercio). Con
 * `exigirCategoria` (hacerla PUBLICA), antes verifica que el rubro tenga categoría válida;
 * en ese caso `db` es la transacción con los locks de categorías.
 */
async function guardarEdicion(
  db: Prisma.TransactionClient | typeof prisma,
  TenantId: bigint,
  edicion: ReturnType<typeof editarPublicacionSchema.parse>,
  exigirCategoria: boolean,
) {
  const id = BigInt(edicion.id);
  const leer = () =>
    db.publicacionArticulo.findFirst({
      where: { Id: id, TenantId },
      select: {
        Id: true,
        ArticuloId: true,
        CantidadMinima: true,
        MultiploVenta: true,
        Articulo: { select: { RubroId: true } },
      },
    });
  let actual = await leer();
  if (!actual) throw createError.notFound("Publicación no encontrada");
  if (exigirCategoria) {
    const tx = db as Prisma.TransactionClient;
    // Se bloquea la fila del artículo y se relee: el rubro leído antes pudo cambiar
    await bloquearArticulos(tx, TenantId, [actual.ArticuloId]);
    actual = await leer();
    if (!actual) throw createError.notFound("Publicación no encontrada");
    await exigirCategoriaEnRubros(tx, TenantId, [actual.Articulo.RubroId]);
  }

  // R5: el mínimo tiene que ser múltiplo del múltiplo, mezclando con lo guardado
  if (edicion.cantidadMinima !== undefined || edicion.multiploVenta !== undefined) {
    const error = validarCantidades({
      cantidadMinima: edicion.cantidadMinima ?? actual.CantidadMinima,
      multiploVenta: edicion.multiploVenta ?? actual.MultiploVenta,
    });
    if (error) throw createError.validation(error);
  }

  const data: Prisma.PublicacionArticuloUpdateInput = {};
  if (edicion.visibilidad !== undefined) data.Visibilidad = edicion.visibilidad;
  if (edicion.nombreUnidadVenta !== undefined) data.NombreUnidadVenta = edicion.nombreUnidadVenta;
  if (edicion.unidadesPorBulto !== undefined) data.UnidadesPorBulto = edicion.unidadesPorBulto;
  if (edicion.cantidadMinima !== undefined) data.CantidadMinima = edicion.cantidadMinima;
  if (edicion.multiploVenta !== undefined) data.MultiploVenta = edicion.multiploVenta;
  if (edicion.mostrarStock !== undefined) data.MostrarStock = edicion.mostrarStock;
  if (edicion.permitePedirSinStock !== undefined) {
    data.PermitePedirSinStock = edicion.permitePedirSinStock;
  }
  if (edicion.descripcionLarga !== undefined) data.DescripcionLarga = edicion.descripcionLarga;

  return db.publicacionArticulo.update({
    where: { Id: id },
    data,
    select: {
      Id: true,
      Visibilidad: true,
      NombreUnidadVenta: true,
      UnidadesPorBulto: true,
      CantidadMinima: true,
      MultiploVenta: true,
      MostrarStock: true,
      PermitePedirSinStock: true,
      DescripcionLarga: true,
      EstaEliminado: true,
    },
  });
}

/**
 * PATCH masivo `{ ids, cambios }` → `{ actualizadas }`. Alcanza solo las
 * publicaciones activas del comercio: las ajenas o ya quitadas no cuentan.
 *
 * PATCH de una `{ id, ...campos }` → `{ id, visibilidad, nombreUnidadVenta,
 * unidadesPorBulto, cantidadMinima, multiploVenta, mostrarStock,
 * permitePedirSinStock, descripcionLarga, quitada }` con lo que quedó guardado.
 * Si cambia solo el mínimo o solo el múltiplo, se controla contra el valor guardado
 * (R5). Una publicación que no es del comercio es un 404.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);
    const body: unknown = await req.json().catch(() => null);

    if (esPatchMasivo(body)) {
      const { ids, cambios } = accionMasivaPublicacionesSchema.parse(body);

      let data: Prisma.PublicacionArticuloUpdateManyMutationInput;
      switch (cambios.tipo) {
        case "VISIBILIDAD":
          data = { Visibilidad: cambios.visibilidad };
          break;
        case "CANTIDADES":
          data = { CantidadMinima: cambios.cantidadMinima, MultiploVenta: cambios.multiploVenta };
          break;
        case "UNIDAD":
          data = {
            NombreUnidadVenta: cambios.nombreUnidadVenta,
            UnidadesPorBulto: cambios.unidadesPorBulto,
          };
          break;
        case "QUITAR":
          data = { EstaEliminado: true, AvisarNuevoPendiente: false };
          break;
      }

      const where = { Id: { in: ids.map(BigInt) }, TenantId, EstaEliminado: false };

      if (cambios.tipo === "VISIBILIDAD" && cambios.visibilidad === "PUBLICA") {
        // Todo o nada: si algún rubro no tiene categoría válida no se cambia ninguna
        const count = await conLocksDeCategorias(locksParaPublicar(TenantId), async (tx) => {
          // Se bloquean las filas de los artículos y se relee hasta que el conjunto no traiga
          // ninguno sin bloquear: lo último leído ya es firme (el rubro no puede cambiar).
          const bloqueados = new Set<string>();
          let alcanzadas: { ArticuloId: bigint; Articulo: { RubroId: bigint } }[] = [];
          let estable = false;
          for (let intento = 0; intento < 3 && !estable; intento++) {
            alcanzadas = await tx.publicacionArticulo.findMany({
              where,
              select: { ArticuloId: true, Articulo: { select: { RubroId: true } } },
            });
            const faltan = alcanzadas.filter((p) => !bloqueados.has(String(p.ArticuloId)));
            if (faltan.length === 0) {
              estable = true;
              break;
            }
            await bloquearArticulos(tx, TenantId, faltan.map((p) => p.ArticuloId));
            faltan.forEach((p) => bloqueados.add(String(p.ArticuloId)));
          }
          if (!estable) throw createError.conflict(MENSAJE_CAMBIO_EN_CURSO, { motivo: "CONCURRENCIA" });
          await exigirCategoriaEnRubros(
            tx,
            TenantId,
            alcanzadas.map((p) => p.Articulo.RubroId),
          );
          return (await tx.publicacionArticulo.updateMany({ where, data })).count;
        });
        return NextResponse.json({ actualizadas: count });
      }

      const { count } = await prisma.publicacionArticulo.updateMany({ where, data });
      return NextResponse.json({ actualizadas: count });
    }

    const edicion = editarPublicacionSchema.parse(body);
    const exigirCategoria = edicion.visibilidad === "PUBLICA";

    const guardada = exigirCategoria
      ? await conLocksDeCategorias(locksParaPublicar(TenantId), (tx) =>
          guardarEdicion(tx, TenantId, edicion, true),
        )
      : await guardarEdicion(prisma, TenantId, edicion, false);

    return NextResponse.json({
      id: Number(guardada.Id),
      visibilidad: guardada.Visibilidad,
      nombreUnidadVenta: guardada.NombreUnidadVenta,
      unidadesPorBulto: guardada.UnidadesPorBulto,
      cantidadMinima: guardada.CantidadMinima,
      multiploVenta: guardada.MultiploVenta,
      mostrarStock: guardada.MostrarStock,
      permitePedirSinStock: guardada.PermitePedirSinStock,
      descripcionLarga: guardada.DescripcionLarga,
      quitada: guardada.EstaEliminado,
    });
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ DELETE ------------------------------ */

/**
 * DELETE `?Id=`: alterna la baja lógica → `{ success: true, id, quitada }`.
 * Una publicación activa se quita (`quitada: true`); una quitada vuelve a publicarse
 * (`quitada: false`) con su configuración, siempre que el artículo todavía se pueda
 * publicar: si no, 400 con el motivo (R4). Una publicación ajena es un 404.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const id = idDeLaQuery(req);
    if (id === null) throw createError.validation("Id inválido");

    const leer = (db: Prisma.TransactionClient | typeof prisma) =>
      db.publicacionArticulo.findFirst({
        where: { Id: id, TenantId },
        select: {
          Id: true,
          ArticuloId: true,
          EstaEliminado: true,
          Visibilidad: true,
          Articulo: { select: { EstaEliminado: true, TipoVenta: true, EsCombo: true, RubroId: true } },
        },
      });
    const publicacion = await leer(prisma);
    if (!publicacion) throw createError.notFound("Publicación no encontrada");

    const quitar = !publicacion.EstaEliminado;

    // Quitar no exige nada ni toma locks. Reponer una PUBLICA exige categoría válida, bajo los
    // locks y con la fila del artículo bloqueada (el rubro no puede cambiar mientras tanto).
    const reponerPublica = !quitar && publicacion.Visibilidad === "PUBLICA";

    /** Repone (o quita) con el estado leído; condicional: si otra operación la cambió, 409. */
    const aplicar = async (db: Prisma.TransactionClient | typeof prisma, leida: typeof publicacion) => {
      if (!quitar) {
        const motivo = motivoNoPublicable(leida.Articulo);
        if (motivo) throw createError.validation(motivo);
        if (leida.Visibilidad === "PUBLICA") {
          await exigirCategoriaEnRubros(db as Prisma.TransactionClient, TenantId, [leida.Articulo.RubroId]);
        }
      }
      const { count } = await db.publicacionArticulo.updateMany({
        // La visibilidad leída va en la condición: si pasó a PUBLICA entre medio, no se repone sin validar
        where: quitar
          ? { Id: id, TenantId, EstaEliminado: false }
          : { Id: id, TenantId, EstaEliminado: true, Visibilidad: leida.Visibilidad },
        // Quitarla la saca del aviso de productos nuevos; reponerla no la vuelve a sumar
        data: quitar
          ? { EstaEliminado: true, AvisarNuevoPendiente: false }
          : { EstaEliminado: false, FechaPublicacion: new Date() },
      });
      if (count === 0) throw createError.conflict(MENSAJE_PUBLICACION_CAMBIO);
    };

    if (reponerPublica) {
      await conLocksDeCategorias(locksParaPublicar(TenantId), async (tx) => {
        await bloquearArticulos(tx, TenantId, [publicacion.ArticuloId]);
        const releida = await leer(tx);
        if (!releida) throw createError.notFound("Publicación no encontrada");
        if (!releida.EstaEliminado) throw createError.conflict(MENSAJE_PUBLICACION_CAMBIO);
        await aplicar(tx, releida);
      });
    } else {
      await aplicar(prisma, publicacion);
    }

    return NextResponse.json({ success: true, id: Number(id), quitada: quitar });
  } catch (error) {
    return handleError(error);
  }
}
