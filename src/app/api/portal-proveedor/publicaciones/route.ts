/**
 * Publicaciones del proveedor (SPEC-PROV-004, §5.2, PD5 a PD7).
 *
 * - GET: listado paginado (`?q=&visibilidad=&aviso=&incluirQuitadas=`) o una
 *   publicación (`?Id=`).
 * - POST `{ articuloIds, configuracion? }`: publica varios artículos a la vez.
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
        Rubro: { select: { Descripcion: true } },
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
          select: { Stock: true, CantidadReservada: true },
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
 * o sin precio en alguna lista controlada. Sin listas, todas las publicaciones
 * tienen aviso ("No tenés listas de precios"), así que no se filtra nada.
 */
function filtroConAvisos(ctx: ContextoProveedor): Prisma.PublicacionArticuloWhereInput {
  if (!ctx.hayListas) return {};
  return {
    OR: [
      { Articulo: { EstaEliminado: true } },
      { Articulo: { TipoVenta: "PESO" } },
      { Articulo: { EsCombo: true } },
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
    if (query.aviso === "con_avisos") condiciones.push(filtroConAvisos(ctx));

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
 * POST `{ articuloIds, configuracion? }` → 201
 * `{ publicadas, republicadas, yaPublicadas, rechazadas }`.
 *
 * - `publicadas`: publicaciones nuevas más las republicadas (`republicadas` es cuántas
 *   de ellas eran publicaciones quitadas que volvieron con la configuración nueva).
 * - `yaPublicadas`: ya tenían una publicación activa; no se tocan.
 * - `rechazadas`: `[{ articuloId, descripcion | null, motivo }]` (R4). Un artículo de
 *   otro comercio es "El artículo no existe" y no revela nada (R7).
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const { articuloIds, configuracion } = crearPublicacionesSchema.parse(
      await req.json().catch(() => null),
    );
    const datos = datosDeConfiguracion(configuracion);

    const resultado = await prisma.$transaction(async (tx) => {
      const articulos = await tx.articulo.findMany({
        where: { Id: { in: articuloIds.map(BigInt) }, TenantId },
        select: { Id: true, Descripcion: true, EstaEliminado: true, TipoVenta: true, EsCombo: true },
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

      let creadas = 0;
      if (nuevos.length > 0) {
        // `skipDuplicates`: si otra operación publicó el mismo artículo a la vez, cuenta como ya publicado
        const { count } = await tx.publicacionArticulo.createMany({
          data: nuevos.map((ArticuloId) => ({ TenantId, ArticuloId, ...datos })),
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
          data: { ...datos, EstaEliminado: false, FechaPublicacion: new Date() },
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
          data = { EstaEliminado: true };
          break;
      }

      const { count } = await prisma.publicacionArticulo.updateMany({
        where: { Id: { in: ids.map(BigInt) }, TenantId, EstaEliminado: false },
        data,
      });
      return NextResponse.json({ actualizadas: count });
    }

    const edicion = editarPublicacionSchema.parse(body);
    const id = BigInt(edicion.id);

    const actual = await prisma.publicacionArticulo.findFirst({
      where: { Id: id, TenantId },
      select: { Id: true, CantidadMinima: true, MultiploVenta: true },
    });
    if (!actual) throw createError.notFound("Publicación no encontrada");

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

    const guardada = await prisma.publicacionArticulo.update({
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

    const publicacion = await prisma.publicacionArticulo.findFirst({
      where: { Id: id, TenantId },
      select: {
        Id: true,
        EstaEliminado: true,
        Articulo: { select: { EstaEliminado: true, TipoVenta: true, EsCombo: true } },
      },
    });
    if (!publicacion) throw createError.notFound("Publicación no encontrada");

    const quitar = !publicacion.EstaEliminado;
    if (!quitar) {
      const motivo = motivoNoPublicable(publicacion.Articulo);
      if (motivo) throw createError.validation(motivo);
    }

    // Condicional: si otra operación la cambió entre medio, no se pisa
    const { count } = await prisma.publicacionArticulo.updateMany({
      where: { Id: id, TenantId, EstaEliminado: publicacion.EstaEliminado },
      data: quitar
        ? { EstaEliminado: true }
        : { EstaEliminado: false, FechaPublicacion: new Date() },
    });
    if (count === 0) throw createError.conflict(MENSAJE_PUBLICACION_CAMBIO);

    return NextResponse.json({ success: true, id: Number(id), quitada: quitar });
  } catch (error) {
    return handleError(error);
  }
}
