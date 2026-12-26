import { getAuthContext } from "@/lib/auth/getAuthUser";
import { assertReferenciasDelTenant } from "@/lib/tenant/pertenencia";
import { PERMISSIONS, GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import {
  createProductoSchema,
  updateProductoSchema,
} from "@/lib/validations/producto.schema";
import { ZodError } from "zod";
import {
  parsePaginationParams,
  createPaginationResponse,
} from "@/lib/pagination";
import { handleError } from "@/lib/errors/handler";
import { assertCodigosLibres } from "@/lib/productos/codigos";
import { darDeBajaArticulos, validarBajaArticulos } from "@/lib/productos/bajaArticulos";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass, createError, ErrorCode } from "@/lib/errors/types";
import { comprometido } from "@/lib/stock/disponible";
import { combosPosibles, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { fotoDefault } from "@/utilities/fotoDefault";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { assertDentroDeLimite, notificarSiAlcanzoLimite } from "@/lib/planes/features";
import { guardarEnCacheSiCorresponde } from "@/lib/services/imagenProductoCache";
import { ImagenCacheFuente, type Prisma } from "../../../../prisma/generated/prisma";
import { optimizeImageToWebp } from "@/lib/utils/imageOptimizer";
import {
  detallesDeResolucion,
  estadoCategoriaDeRubro,
  mensajeRubroSinCategoria,
} from "@/lib/marketplace/categorias";
import { bloquearArticulos, conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PRODUCTOS, // Opcional: Requiere permiso de visualización
    });

    const pagination = parsePaginationParams(req);
    const search = req.nextUrl.searchParams.get("q")?.trim() || "";
    const bajoStock =
      req.nextUrl.searchParams.get("bajoStock")?.toLowerCase() === "true";
    const incluirInactivos =
      req.nextUrl.searchParams.get("incluirInactivos") === "true";
    const editIdParam = req.nextUrl.searchParams.get("editId");
    const editId = editIdParam ? Number(editIdParam) : null;

    const tipoParam = req.nextUrl.searchParams.get("tipo");

    // Construir where clause
    const where: {
      TenantId: bigint;
      EsCombo?: boolean;
      EstaEliminado?: boolean;
      OR?: Array<{
        Descripcion?: { contains: string; mode: "insensitive" };
        CodigoBarra?: { contains: string; mode: "insensitive" };
      }>;
    } = {
      TenantId: BigInt(tenantId),
      ...(incluirInactivos ? {} : { EstaEliminado: false }),
    };

    if (tipoParam === "combo") {
      where.EsCombo = true;
    } else if (tipoParam === "articulo") {
      where.EsCombo = false;
    }

    // Agregar búsqueda si existe
    if (search) {
      where.OR = [
        { Descripcion: { contains: search, mode: "insensitive" } },
        { CodigoBarra: { contains: search, mode: "insensitive" } },
      ];
    }

    // Filtro bajo stock: requiere comparar Stock <= StockMinimo en DB (usa raw)
    let articuloIdsBajoStock: bigint[] = [];
    if (bajoStock) {
      const raw =
        sucursalId && sucursalId !== 0
          ? await prisma.$queryRaw<{ Id: bigint }[]>`
              SELECT a."Id"
              FROM "Articulo" a
              LEFT JOIN "ArticuloStock" ast ON ast."ArticuloId" = a."Id" AND ast."SucursalId" = ${BigInt(sucursalId)}
              WHERE a."TenantId" = ${BigInt(tenantId)}
                AND a."EstaEliminado" = false
                AND (COALESCE(ast."StockMinimo", a."StockMinimo") > 0)
                AND (COALESCE(ast."Stock", 0)::numeric <= COALESCE(ast."StockMinimo", a."StockMinimo")::numeric)
            `
          : await prisma.$queryRaw<{ Id: bigint }[]>`
              SELECT a."Id"
              FROM "Articulo" a
              WHERE a."TenantId" = ${BigInt(tenantId)}
                AND a."EstaEliminado" = false
                AND a."StockMinimo" > 0
                AND a."Stock" <= a."StockMinimo"
            `;
      articuloIdsBajoStock = raw.map((r) => r.Id);
      if (articuloIdsBajoStock.length === 0) {
        return NextResponse.json(createPaginationResponse([], 0, pagination), {
          status: 200,
        });
      }
      (where as Record<string, unknown>).Id = { in: articuloIdsBajoStock };
    }

    // Total: con bajoStock ya tenemos el count (ids.length), evitamos un round-trip extra
    const total = bajoStock
      ? articuloIdsBajoStock.length
      : await prisma.articulo.count({ where });

    let exactEditMatch: any[] = [];
    if (editId) {
      exactEditMatch = await prisma.articulo.findMany({
        where: { TenantId: BigInt(tenantId), Id: editId },
        select: {
          Id: true, Codigo: true, CodigoBarra: true, Descripcion: true, EstaEliminado: true, StockMinimo: true, PrecioCosto: true, Foto: true, TipoVenta: true, EsCombo: true,
          Marca: { select: { Descripcion: true } },
          Rubro: { select: { Descripcion: true } },
          Precios: { select: { ListaPrecioId: true, PorcentajeGanancia: true, PrecioFinal: true, ListaPrecio: { select: { Nombre: true } } } },
          PromocionesCantidad: { select: { Id: true, Cantidad: true, DescuentoPorcentaje: true, EstaActiva: true } },
          ArticuloStock: { where: { SucursalId: BigInt(sucursalId) }, take: 1, select: { Stock: true, CantidadReservada: true, StockMinimo: true, Sucursal: { select: { Nombre: true } } } },
          ArticulosCombo: {
            select: {
              CantidadRequerida: true,
              Componente: {
                select: {
                  Descripcion: true,
                  ArticuloStock: {
                    where: { SucursalId: BigInt(sucursalId) },
                    take: 1,
                    select: { Stock: true }
                  }
                }
              }
            }
          }
        },
      });
    }

    const exactIds = exactEditMatch.map(p => p.Id);
    if (exactIds.length > 0) {
      (where as any).AND = [
        ...((where as any).AND || []),
        { Id: { notIn: exactIds } }
      ];
    }

    const restLimit = Math.max(0, (pagination.limit ?? 20) - exactIds.length);

    // Obtener productos paginados
    const restProductos = await prisma.articulo.findMany({
      where,
      select: {
        Id: true,
        Codigo: true,
        CodigoBarra: true,
        Descripcion: true,
        EstaEliminado: true,
        StockMinimo: true,
        PrecioCosto: true,
        Foto: true,
        TipoVenta: true,
        EsCombo: true,

        Marca: { select: { Descripcion: true } },
        Rubro: { select: { Descripcion: true } },

        // Relación Precios
        Precios: {
          select: {
            ListaPrecioId: true,
            PorcentajeGanancia: true,
            PrecioFinal: true,
            ListaPrecio: { select: { Nombre: true } },
          },
        },
        PromocionesCantidad: {
          select: {
            Id: true,
            Cantidad: true,
            DescuentoPorcentaje: true,
            EstaActiva: true,
          },
        },

        // Stock por sucursal para mostrar correcto
        ArticuloStock: {
          where: {
            SucursalId: BigInt(sucursalId),
          },
          take: 1,
          select: {
            Stock: true,
            CantidadReservada: true,
            StockMinimo: true,
            Sucursal: {
              select: {
                Nombre: true,
              },
            },
          },
        },
        ArticulosCombo: {
          select: {
            CantidadRequerida: true,
            Componente: {
              select: {
                Descripcion: true,
                ArticuloStock: {
                  where: { SucursalId: BigInt(sucursalId) },
                  take: 1,
                  select: { Stock: true }
                }
              }
            }
          }
        }
      },
      orderBy: {
        Descripcion: "asc",
      },
      skip: exactIds.length > 0 && pagination.skip === 0 ? 0 : pagination.skip,
      take: restLimit,
    });

    const productos = [...exactEditMatch, ...restProductos];

    // Mapear productos
    const productosConStock = productos.map((producto) => {
      const stockSucursal =
        sucursalId && Array.isArray(producto.ArticuloStock)
          ? producto.ArticuloStock[0]
          : null;

      let stockCalculado = stockSucursal ? Number(stockSucursal.Stock) : Number(0);

      // Si es combo, calcular el stock en base a los componentes
      if (producto.EsCombo && producto.ArticulosCombo && producto.ArticulosCombo.length > 0) {
        let minStock = Infinity;
        for (const item of producto.ArticulosCombo) {
          const compStock = item.Componente?.ArticuloStock?.[0]?.Stock ? Number(item.Componente.ArticuloStock[0].Stock) : 0;
          const req = Number(item.CantidadRequerida);
          if (req > 0) {
            const possible = combosPosibles(compStock, req);
            if (possible < minStock) {
              minStock = possible;
            }
          }
        }
        if (minStock === Infinity) minStock = 0;
        stockCalculado = minStock;
      }

      return {
        // Campos basicos
        Id: Number(producto.Id),
        Codigo: producto.Codigo,
        CodigoBarra: producto.CodigoBarra,
        Descripcion: producto.Descripcion,
        EstaEliminado: producto.EstaEliminado,
        Foto: producto.Foto,
        TipoVenta: producto.TipoVenta,
        EsCombo: producto.EsCombo,

        Marca: producto.Marca
          ? { Descripcion: producto.Marca.Descripcion }
          : null,
        Rubro: producto.Rubro
          ? { Descripcion: producto.Rubro.Descripcion }
          : null,

        // Stock logic (StockMinimo: sucursal o valor global)
        Stock: stockCalculado,
        // Reservado por pedidos B2B en esta sucursal (SPEC-PROV-005); en un combo no aplica
        CantidadReservada:
          producto.EsCombo || !stockSucursal
            ? 0
            : Number(stockSucursal.CantidadReservada ?? 0),
        StockMinimo:
          stockSucursal?.StockMinimo != null
            ? Number(stockSucursal.StockMinimo)
            : Number(producto.StockMinimo ?? 0),
        SucursalNombre: stockSucursal?.Sucursal.Nombre || null,
        // Precios
        PrecioCosto: Number(producto.PrecioCosto || 0),
        PreciosLista: producto.Precios.map((p: any) => ({
          ListaPrecioId: Number(p.ListaPrecioId),
          PorcentajeGanancia: Number(p.PorcentajeGanancia),
          PrecioFinal: Number(p.PrecioFinal),
          ListaPrecio: p.ListaPrecio ? { Nombre: p.ListaPrecio.Nombre } : undefined,
        })),
        PromocionesCantidad: producto.PromocionesCantidad?.map((p: any) => ({
          Id: Number(p.Id),
          Cantidad: Number(p.Cantidad),
          PrecioFinal: Number(p.PrecioFinal),
          EstaActiva: Boolean(p.EstaActiva)
        })) || [],
        ComponentesCombo: producto.ArticulosCombo?.map((c: any) => ({
          CantidadRequerida: Number(c.CantidadRequerida),
          Descripcion: c.Componente?.Descripcion || "",
          Stock: c.Componente?.ArticuloStock?.[0]?.Stock ? Number(c.Componente.ArticuloStock[0].Stock) : 0,
        })) || [],
      };
    });

    const response = createPaginationResponse(
      productosConStock,
      total,
      pagination,
    );

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, sucursalId, isSuperAdmin, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS, // Permiso de escritura
    });

    await assertDentroDeLimite(tenantId, "articulos");

    const body = await req.json();
    const validarProducto = createProductoSchema.parse(body);
    // Marca, rubro, unidad, listas y componentes tienen que ser de este comercio
    await assertReferenciasDelTenant(tenantId, {
      marcaId: validarProducto.MarcaId,
      rubroId: validarProducto.RubroId,
      unidadMedidaId: validarProducto.UnidadMedidaId,
      listaPrecioIds: validarProducto.PreciosLista?.map((pl) => pl.ListaPrecioId) ?? [],
      articuloIds: validarProducto.ComponentesCombo?.map((c) => c.ComponenteId) ?? [],
    });

    await assertCodigosLibres(BigInt(tenantId), {
      codigo: validarProducto.Codigo,
      codigoBarra: validarProducto.CodigoBarra,
    });

    // 1. Subir Foto a Supabase si existe
    let fotoUrl: string | null = null;
    if (typeof validarProducto.Foto === "string" && validarProducto.Foto.length > 0) {
      try {
        const b64Data = validarProducto.Foto.includes("base64,")
          ? validarProducto.Foto.split("base64,")[1]
          : validarProducto.Foto;
        const rawBuffer = Buffer.from(b64Data, "base64");
        const optimized = await optimizeImageToWebp(rawBuffer);
        const supabase = getSupabaseServiceClient();
        const fileName = `${tenantId}/art-${Date.now()}.${optimized.extension}`;

        const { error } = await supabase.storage
          .from("articulos")
          .upload(fileName, optimized.buffer, {
            contentType: optimized.contentType,
            upsert: true,
          });

        if (!error) {
          const { data } = supabase.storage.from("articulos").getPublicUrl(fileName);
          fotoUrl = data.publicUrl;

          await guardarEnCacheSiCorresponde({
            codigoBarra: validarProducto.CodigoBarra,
            codigoBarraGenerado: validarProducto.CodigoBarraGenerado ?? false,
            descripcion: validarProducto.Descripcion,
            imageBuffer: optimized.buffer,
            fuente: ImagenCacheFuente.USUARIO,
            isSuperAdmin,
            tenantId: BigInt(tenantId),
            userId: BigInt(usuarioId),
          });
        } else {
          console.error("Supabase upload error (POST articulo):", error);
        }
      } catch (e) {
        console.error("Error procesando foto (POST articulo):", e);
      }
    }

    // Iniciar transacción para crear Precio y Artículo
    const producto = await prisma.$transaction(async (tx) => {
      // Ya no creamos "Precio", todo va directo en Articulo y PrecioLista
      const nuevoArticulo = await tx.articulo.create({
        data: {
          ActivarHoraVenta: validarProducto.ActivarHoraVenta,
          ActivarLimiteVenta: validarProducto.ActivarLimiteVenta,
          Codigo: validarProducto.Codigo,
          CodigoBarra: validarProducto.CodigoBarra,
          CodigoBarraGenerado: validarProducto.CodigoBarraGenerado ?? false,
          Abreviatura: validarProducto.Abreviatura,
          Descripcion: validarProducto.Descripcion,
          Detalle: validarProducto.Detalle,
          DescuentaStock: validarProducto.DescuentaStock,
          EstaEliminado: validarProducto.EstaEliminado,
          HoraLimiteVentaDesde: parseTime(validarProducto.HoraLimiteVentaDesde),
          HoraLimiteVentaHasta: parseTime(validarProducto.HoraLimiteVentaHasta),
          LimiteVenta: validarProducto.LimiteVenta,
          PermiteStockNegativo: validarProducto.PermiteStockNegativo,
          StockMinimo: validarProducto.StockMinimo,
          VencimientoDias: validarProducto.VencimientoDias,
          TipoVenta: validarProducto.TipoVenta,
          // Redundancia/Costo en Articulo
          PrecioCosto: validarProducto.PrecioCosto,
          Ubicacion: validarProducto.Ubicacion,
          Stock: validarProducto.Stock,
          Tenant: {
            connect: {
              Id: BigInt(tenantId),
            },
          },
          Iva: {
            connect: {
              Id: validarProducto.IvaId,
            },
          },
          EsCombo: validarProducto.EsCombo ?? false,
          ArticulosCombo: {
            create: validarProducto.EsCombo && validarProducto.ComponentesCombo ? validarProducto.ComponentesCombo.map(c => ({
              TenantId: BigInt(tenantId),
              ComponenteId: BigInt(c.ComponenteId),
              CantidadRequerida: c.CantidadRequerida,
            })) : [],
          },
          Foto: fotoUrl,
          Precios: {
            create: validarProducto.PreciosLista.map((pl) => ({
              TenantId: BigInt(tenantId),
              ListaPrecioId: BigInt(pl.ListaPrecioId),
              PorcentajeGanancia: pl.PorcentajeGanancia,
              PrecioFinal: pl.PrecioFinal,
            })),
          },
          PromocionesCantidad: {
            create: validarProducto.PromocionesCantidad?.map((pc) => ({
              TenantId: BigInt(tenantId),
              Cantidad: pc.Cantidad,
              DescuentoPorcentaje: pc.DescuentoPorcentaje,
              EstaActiva: pc.EstaActiva,
            })) || [],
          },
          Marca: {
            connect: {
              Id: validarProducto.MarcaId,
            },
          },
          Rubro: {
            connect: {
              Id: validarProducto.RubroId,
            },
          },
          UnidadMedida: {
            connect: {
              Id: validarProducto.UnidadMedidaId,
            },
          },
        },
        include: {
          Precios: true,
        },
      });

      // Ya no actualizamos el Id de Precio

      // 4. Crear ArticuloStock para la sucursal activa
      if (sucursalId && validarProducto.Stock !== undefined) {
        await tx.articuloStock.upsert({
          where: {
            ArticuloId_SucursalId: {
              ArticuloId: nuevoArticulo.Id,
              SucursalId: BigInt(sucursalId),
            },
          },
          create: {
            ArticuloId: nuevoArticulo.Id,
            SucursalId: BigInt(sucursalId),
            TenantId: BigInt(tenantId),
            Stock: validarProducto.Stock,
            StockMinimo: validarProducto.StockMinimo || null,
            Ubicacion: validarProducto.Ubicacion || null,
          },
          update: {
            Stock: validarProducto.Stock,
            StockMinimo: validarProducto.StockMinimo || null,
            Ubicacion: validarProducto.Ubicacion || null,
          },
        });
      }

      return nuevoArticulo;
    });

    await notificarSiAlcanzoLimite(tenantId, "articulos");

    return NextResponse.json(
      {
        producto: {
          ...producto,
          Id: Number(producto.Id),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: "Datos inválidos",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 },
      );
    }
    return handleError(error);
  }
}

/**
 * D15 (SPEC-PROV-005, PD7): al bajar el stock de una sucursal por debajo de lo
 * reservado por pedidos, avisa y pide confirmación. Sin `confirmarBajoComprometido`
 * lanza 400 `STOCK_BAJO_COMPROMETIDO` con `details.reservado`; con la confirmación
 * los pedidos conservan su reserva (el disponible queda negativo). Solo molesta si
 * el stock baja: tocar otros campos con el stock ya por debajo no vuelve a preguntar.
 * Corre dentro de la transacción y antes de escribir, así no queda nada a medias.
 */
async function controlarStockBajoComprometido(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: bigint;
    sucursalId: bigint;
    articuloId: number;
    stockNuevo: number;
    /** `null` si el stock llega absoluto (sin `StockAnterior`). */
    delta: number | null;
    confirmado: boolean;
  },
): Promise<void> {
  const mapa = await comprometido(tx, {
    tenantId: params.tenantId,
    sucursalId: params.sucursalId,
    articuloIds: [params.articuloId],
  });
  const reservado = mapa.get(params.articuloId) ?? 0;
  if (reservado <= 0) return; // sin reservas, nunca pregunta

  const fila = await tx.articuloStock.findFirst({
    where: {
      ArticuloId: BigInt(params.articuloId),
      SucursalId: params.sucursalId,
      TenantId: params.tenantId,
    },
    select: { Stock: true },
  });
  const actual = Number(fila?.Stock ?? 0);
  const nuevo = params.delta === null ? params.stockNuevo : redondearCantidad(actual + params.delta);
  if (nuevo >= reservado || nuevo >= actual || params.confirmado) return;

  const cuantas = reservado === 1 ? "1 reservada" : `${textoCantidad(reservado)} reservadas`;
  throw new AppErrorClass(
    ErrorCode.STOCK_BAJO_COMPROMETIDO,
    `Hay ${cuantas} para pedidos: el stock quedaría por debajo`,
    400,
    { reservado },
  );
}

/** `true` si el artículo tiene una publicación PUBLICA vigente (no quitada). */
async function tienePublicaVigente(
  db: Prisma.TransactionClient | typeof prisma,
  tenantId: bigint,
  articuloId: bigint | number,
): Promise<boolean> {
  const publicacion = await db.publicacionArticulo.findFirst({
    where: {
      ArticuloId: BigInt(articuloId),
      TenantId: tenantId,
      Visibilidad: "PUBLICA",
      EstaEliminado: false,
    },
    select: { Id: true },
  });
  return publicacion !== null;
}

/** 400 (con la ruta para resolverlo) si el rubro no tiene una categoría del Marketplace válida. */
async function exigirCategoriaEnRubro(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  rubroId: bigint,
): Promise<void> {
  const rubro = await tx.rubro.findFirst({
    where: { Id: rubroId, TenantId: tenantId },
    select: {
      Descripcion: true,
      EstaEliminado: true,
      CategoriaMarketplace: {
        where: { TenantId: tenantId },
        select: { Categoria: { select: { EstaEliminado: true } } },
      },
    },
  });
  if (!rubro) throw createError.validation("El rubro no existe");
  const relacion = rubro.CategoriaMarketplace[0];
  const estado = estadoCategoriaDeRubro(
    relacion
      ? { categoriaEliminada: relacion.Categoria.EstaEliminado, rubroEliminado: rubro.EstaEliminado }
      : null,
  );
  if (estado !== "VALIDA") {
    throw createError.validation(
      mensajeRubroSinCategoria(rubro.Descripcion),
      detallesDeResolucion({ rubro: { id: Number(rubroId), nombre: rubro.Descripcion } }),
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, sucursalId, isSuperAdmin, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS, // Permiso de escritura
    });

    const body = await req.json();
    const validarProducto = updateProductoSchema.parse(body);
    // D15: el cliente confirma que el stock quede por debajo de lo reservado
    const confirmarBajoComprometido = body?.confirmarBajoComprometido === true;
    // Marca, rubro, unidad, listas y componentes tienen que ser de este comercio
    await assertReferenciasDelTenant(tenantId, {
      marcaId: validarProducto.MarcaId,
      rubroId: validarProducto.RubroId,
      unidadMedidaId: validarProducto.UnidadMedidaId,
      listaPrecioIds: validarProducto.PreciosLista?.map((pl) => pl.ListaPrecioId) ?? [],
      articuloIds: validarProducto.ComponentesCombo?.map((c) => c.ComponenteId) ?? [],
    });

    const tenantIdBigInt = BigInt(tenantId);

    // Buscar artículo y validar que pertenece al tenant
    const articulo = await prisma.articulo.findFirst({
      where: {
        Id: BigInt(validarProducto.Id),
        TenantId: tenantIdBigInt,
        // EstaEliminado: false,
      },
      include: {
        Precios: true,
      },
    });

    if (!articulo) {
      throw createError.notFound(
        "Artículo no encontrado o no pertenece a tu tenant",
      );
    }

    // Se verifican los códigos que cambian; al reactivar, también los actuales
    // (otro artículo pudo haberlos tomado mientras estaba desactivado).
    const reactivando =
      articulo.EstaEliminado && validarProducto.EstaEliminado === false;
    const codigoNuevo = validarProducto.Codigo ?? articulo.Codigo;
    const codigoBarraNuevo = validarProducto.CodigoBarra ?? articulo.CodigoBarra;
    await assertCodigosLibres(
      tenantIdBigInt,
      {
        codigo:
          reactivando || codigoNuevo !== articulo.Codigo
            ? codigoNuevo
            : undefined,
        codigoBarra:
          reactivando || codigoBarraNuevo !== articulo.CodigoBarra
            ? codigoBarraNuevo
            : undefined,
      },
      articulo.Id,
    );

    // SPEC-PROV-011 (F3): la invariante "un artículo PUBLICA no queda en un rubro sin categoría
    // válida" solo se puede romper si ESTE PATCH cambia el rubro. Solo en ese caso va bajo los
    // locks de categorías (G + T compartidos) y con la fila del artículo bloqueada, para no cruzarse
    // con "hacer PUBLICA" del mismo artículo; el rubro y la publicación se releen DESPUÉS del
    // bloqueo. Sin cambio de rubro (no viene o es el mismo) no se toma nada: el rubro no cambia, así
    // que no hay nada que proteja la invariante. Además, en ese caso NO se escribe `RubroId` (ver
    // más abajo): así un cambio de rubro concurrente no se pisa con un valor leído viejo. Un pisado
    // concurrente de otros campos es el comportamiento general ya existente del endpoint.
    const tocaRubro =
      validarProducto.RubroId !== undefined &&
      BigInt(validarProducto.RubroId) !== articulo.RubroId;
    // SPEC-PROV-011: desactivar por acá (fila, masiva y formulario) tiene el mismo control que el
    // DELETE. Si el artículo ya estaba dado de baja, `EstaEliminado: true` no es una baja: no se
    // controla ni se escribe (ver más abajo).
    const daDeBaja = validarProducto.EstaEliminado === true && !articulo.EstaEliminado;
    const correrTx = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
      tocaRubro
        ? conLocksDeCategorias({ global: "compartido", tenant: "compartido", tenantId: tenantIdBigInt }, fn)
        : prisma.$transaction(fn);

    // Path de la foto anterior en el bucket: se borra después de que la base confirme (R6)
    let fotoViejaABorrar: string | null = null;

    const producto = await correrTx(async (tx) => {
      // Si la transacción se reintenta, no arrastramos un path de la corrida anterior
      fotoViejaABorrar = null;

      // Antes de escribir nada: 409 PRODUCTOS_CON_RESERVAS o PRODUCTOS_CON_TRANSFERENCIAS. Deja
      // bloqueada la fila del artículo hasta el commit (con cambio de rubro, el timeout ya está puesto).
      if (daDeBaja) {
        if (!tocaRubro) await configurarTimeoutLocks(tx);
        await validarBajaArticulos(tx, tenantIdBigInt, [articulo.Id]);
      }

      if (tocaRubro) {
        await bloquearArticulos(tx, tenantIdBigInt, [articulo.Id]);
        const actual = await tx.articulo.findFirst({
          where: { Id: articulo.Id, TenantId: tenantIdBigInt },
          select: { RubroId: true },
        });
        if (!actual) throw createError.notFound("Artículo no encontrado o no pertenece a tu tenant");
        const rubroNuevo = BigInt(validarProducto.RubroId as number);
        if (rubroNuevo !== actual.RubroId && (await tienePublicaVigente(tx, tenantIdBigInt, articulo.Id))) {
          await exigirCategoriaEnRubro(tx, tenantIdBigInt, rubroNuevo);
        }
      }

      // D15: antes de escribir nada, si el stock baja por debajo de lo reservado
      if (sucursalId && validarProducto.Stock !== undefined) {
        await controlarStockBajoComprometido(tx, {
          tenantId: tenantIdBigInt,
          sucursalId: BigInt(sucursalId),
          articuloId: Number(validarProducto.Id),
          stockNuevo: validarProducto.Stock,
          delta:
            validarProducto.StockAnterior !== undefined
              ? redondearCantidad(validarProducto.Stock - validarProducto.StockAnterior)
              : null,
          confirmado: confirmarBajoComprometido,
        });
      }
      // 1. Update PreciosLista (Only if provided)
      if (validarProducto.PreciosLista && validarProducto.PreciosLista.length > 0) {
        // Eliminar precios anteriores (podrías hacer upsert, pero recrear es más fácil si envían todo)
        await tx.precioLista.deleteMany({
          where: { ArticuloId: articulo.Id, TenantId: tenantIdBigInt },
        });
        
        await tx.precioLista.createMany({
          data: validarProducto.PreciosLista.map(pl => ({
            ArticuloId: articulo.Id,
            TenantId: tenantIdBigInt,
            ListaPrecioId: BigInt(pl.ListaPrecioId),
            PorcentajeGanancia: pl.PorcentajeGanancia,
            PrecioFinal: pl.PrecioFinal,
          }))
        });
      }

      // Update PromocionesCantidad
      if (validarProducto.PromocionesCantidad) {
        await tx.promocionCantidad.deleteMany({
          where: { ArticuloId: articulo.Id, TenantId: tenantIdBigInt },
        });
        
        await tx.promocionCantidad.createMany({
          data: validarProducto.PromocionesCantidad.map(pc => ({
            ArticuloId: articulo.Id,
            TenantId: tenantIdBigInt,
            Cantidad: pc.Cantidad,
            DescuentoPorcentaje: pc.DescuentoPorcentaje,
            EstaActiva: pc.EstaActiva,
          })),
        });
      }

      // Update ArticulosCombo
      if (validarProducto.EsCombo && validarProducto.ComponentesCombo) {
        await tx.articuloComboItem.deleteMany({
          where: { ComboId: articulo.Id, TenantId: tenantIdBigInt },
        });
        await tx.articuloComboItem.createMany({
          data: validarProducto.ComponentesCombo.map((c) => ({
            ComboId: articulo.Id,
            TenantId: tenantIdBigInt,
            ComponenteId: BigInt(c.ComponenteId),
            CantidadRequerida: c.CantidadRequerida,
          })),
        });
      } else if (validarProducto.EsCombo === false) {
        await tx.articuloComboItem.deleteMany({
          where: { ComboId: articulo.Id, TenantId: tenantIdBigInt },
        });
      }

      // 2. Prepare Articulo Update Data
      const articuloData: any = {};

      // Direct fields mapping
      const directFields = [
        "Codigo",
        "CodigoBarra",
        "CodigoBarraGenerado",
        "Abreviatura",
        "Descripcion",
        "Detalle",
        "Ubicacion",
        "ActivarLimiteVenta",
        "LimiteVenta",
        "ActivarHoraVenta",
        "PermiteStockNegativo",
        "DescuentaStock",
        "StockMinimo",
        "VencimientoDias",
        "TipoVenta",
        "EstaEliminado",
        "EsCombo",
      ] as const;

      directFields.forEach((field) => {
        if (validarProducto[field] !== undefined) {
          articuloData[field] = validarProducto[field];
        }
      });

      // Ya estaba dado de baja al leerlo: no se reescribe, así no pisa una reactivación simultánea
      // (que pudo tomar reservas) sin pasar por el control de baja.
      if (validarProducto.EstaEliminado === true && !daDeBaja) delete articuloData.EstaEliminado;

      // Special fields
      if (validarProducto.HoraLimiteVentaDesde !== undefined) {
        articuloData.HoraLimiteVentaDesde = parseTime(
          validarProducto.HoraLimiteVentaDesde,
        );
      }
      if (validarProducto.HoraLimiteVentaHasta !== undefined) {
        articuloData.HoraLimiteVentaHasta = parseTime(
          validarProducto.HoraLimiteVentaHasta,
        );
      }
      // Sync PrecioCosto si cambió
      if (validarProducto.PrecioCosto !== undefined) {
        articuloData.PrecioCosto = validarProducto.PrecioCosto;
      }

      // Foto (base64 o URL actual)
      const b64 = validarProducto.Foto;
      if (typeof b64 === "string" && b64.length > 0) {
        // Si no empieza con http, es un base64 nuevo
        if (!b64.startsWith("http")) {
          try {
            const supabase = getSupabaseServiceClient();

            const b64Data = b64.includes("base64,") ? b64.split("base64,")[1] : b64;
            const rawBuffer = Buffer.from(b64Data, "base64");
            const optimized = await optimizeImageToWebp(rawBuffer);
            const fileName = `${tenantIdBigInt}/art-${Date.now()}.${optimized.extension}`;

            const { error } = await supabase.storage
              .from("articulos")
              .upload(fileName, optimized.buffer, {
                contentType: optimized.contentType,
                upsert: true,
              });

            if (!error) {
              const { data } = supabase.storage.from("articulos").getPublicUrl(fileName);
              articuloData.Foto = data.publicUrl;

              // La foto vieja se borra recién cuando la transacción termine bien
              if (
                articulo.Foto &&
                typeof articulo.Foto === "string" &&
                articulo.Foto.includes("/articulos/")
              ) {
                const urlParts = articulo.Foto.split("/articulos/");
                if (urlParts.length > 1) {
                  fotoViejaABorrar = urlParts[1];
                }
              }

              await guardarEnCacheSiCorresponde({
                codigoBarra: validarProducto.CodigoBarra ?? articulo.CodigoBarra,
                codigoBarraGenerado:
                  validarProducto.CodigoBarraGenerado ?? articulo.CodigoBarraGenerado,
                descripcion: validarProducto.Descripcion ?? articulo.Descripcion,
                imageBuffer: optimized.buffer,
                fuente: ImagenCacheFuente.USUARIO,
                isSuperAdmin,
                tenantId: tenantIdBigInt,
                userId: BigInt(usuarioId),
              });
            } else {
              console.error("Supabase upload error (PATCH articulo):", error);
            }
          } catch (e) {
            console.error("Error subiendo foto update (PATCH articulo):", e);
          }
        }
        // Si empieza con http, significa que el usuario no cambió la foto en el form. No hacemos nada.
      } else {
        // Si enviaron vacío o nulo, podrían querer borrarla
        if (b64 === "" || b64 === null) {
          articuloData.Foto = null;
        }
      }

      // Relationships
      if (validarProducto.MarcaId !== undefined)
        articuloData.Marca = { connect: { Id: validarProducto.MarcaId } };
      // El rubro solo se escribe cuando este PATCH lo cambia (con locks y bloqueo de fila): si no,
      // omitirlo evita pisar un cambio de rubro concurrente con un valor leído viejo.
      if (tocaRubro)
        articuloData.Rubro = { connect: { Id: validarProducto.RubroId } };
      if (validarProducto.UnidadMedidaId !== undefined)
        articuloData.UnidadMedida = {
          connect: { Id: validarProducto.UnidadMedidaId },
        };
      if (validarProducto.IvaId !== undefined)
        articuloData.Iva = { connect: { Id: validarProducto.IvaId } };

      let articuloUpdate = null;

      // Only run update if there is data or force check
      if (Object.keys(articuloData).length > 0) {
        articuloUpdate = await tx.articulo.update({
          where: { Id: Number(validarProducto.Id) },
          data: articuloData,
          select: {
            Id: true,
            Codigo: true,
            CodigoBarra: true,
            Descripcion: true,
            Stock: true, // Select current global stock
          },
        });
      } else {
        // If no update needed, just return the current state or a minimal object
        articuloUpdate = { Id: Number(validarProducto.Id) };
      }

      // 3. Update ArticuloStock (Sucursal Branch Stock)
      // Only if Stock is provided and SucursalId is available
      if (sucursalId && validarProducto.Stock !== undefined) {
        // Con StockAnterior se aplica solo la diferencia (INV-02): si mientras tanto hubo
        // ventas, no se pisan. Sin StockAnterior, valor absoluto como siempre.
        // Se redondea a 3 decimales (productos por peso) para no arrastrar ruido de punto flotante.
        const delta =
          validarProducto.StockAnterior !== undefined
            ? redondearCantidad(validarProducto.Stock - validarProducto.StockAnterior)
            : null;
        const stockUpdate =
          delta === null
            ? { Stock: validarProducto.Stock }
            : delta === 0
              ? {}
              : { Stock: { increment: delta } };

        // Also update StockMinimo/Ubicacion if provided
        await tx.articuloStock.upsert({
          where: {
            ArticuloId_SucursalId: {
              ArticuloId: Number(validarProducto.Id),
              SucursalId: BigInt(sucursalId),
            },
          },
          create: {
            ArticuloId: Number(validarProducto.Id),
            SucursalId: BigInt(sucursalId),
            TenantId: tenantIdBigInt,
            Stock: validarProducto.Stock,
            StockMinimo: validarProducto.StockMinimo ?? null,
            Ubicacion: validarProducto.Ubicacion ?? null,
          },
          update: {
            ...stockUpdate,
            ...(validarProducto.StockMinimo !== undefined && {
              StockMinimo: validarProducto.StockMinimo,
            }),
            ...(validarProducto.Ubicacion !== undefined && {
              Ubicacion: validarProducto.Ubicacion,
            }),
          },
        });
      }

      return articuloUpdate;
    });

    // La base ya confirmó: recién ahora se borra la foto vieja del bucket.
    // Si falla, no rompe la respuesta (queda un archivo huérfano).
    const pathFotoVieja = fotoViejaABorrar as string | null;
    if (pathFotoVieja) {
      try {
        const { error: errorBorrado } = await getSupabaseServiceClient()
          .storage.from("articulos")
          .remove([pathFotoVieja]);
        if (errorBorrado) {
          console.warn("No se pudo borrar la foto vieja del producto:", errorBorrado);
        }
      } catch (e) {
        console.warn("No se pudo borrar la foto vieja del producto:", e);
      }
    }

    // Resolver notificaciones de stock bajo si se actualizó el stock
    if (sucursalId && validarProducto.Stock !== undefined) {
      resolveStockNotifications(
        BigInt(tenantId),
        BigInt(sucursalId),
        [BigInt(validarProducto.Id)],
      ).catch((e) => console.error("resolveStockNotifications error:", e));
    }

    return NextResponse.json(
      {
        producto: {
          ...producto,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: "Datos inválidos",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 },
      );
    }
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS, // Permiso de eliminación
    });

    const params = req.nextUrl.searchParams;
    const Id = params.get("Id");
    const permanente = params.get("permanente") === "true";

    // Obtener estado actual del artículo
    const articuloActual = await prisma.articulo.findUnique({
      where: {
        Id: Number(Id),
        TenantId: BigInt(tenantId),
      },
      select: { EstaEliminado: true, Codigo: true, CodigoBarra: true },
    });

    if (!articuloActual) {
      return NextResponse.json(
        { error: "Artículo no encontrado" },
        { status: 404 },
      );
    }

    if (permanente) {
      if (!articuloActual.EstaEliminado) {
        return NextResponse.json(
          {
            error:
              "Primero tenés que desactivar el producto antes de eliminarlo definitivamente",
          },
          { status: 400 },
        );
      }

      await ejecutarBorradoFisico(async () => {
        await prisma.$transaction(async (tx) => {
          await tx.precioLista.deleteMany({
            where: { ArticuloId: Number(Id), TenantId: BigInt(tenantId) },
          });
          await tx.articulo.delete({
            where: { Id: Number(Id), TenantId: BigInt(tenantId) },
          });
        });
      }, "No se puede eliminar definitivamente: el producto tiene ventas, bajas de stock, transferencias o integra un combo.");

      return NextResponse.json(
        { success: true, Id: Number(Id) },
        { status: 200 },
      );
    }

    // Toggle: invertir el estado. Al reactivar, sus códigos tienen que seguir libres.
    if (articuloActual.EstaEliminado) {
      await assertCodigosLibres(
        BigInt(tenantId),
        {
          codigo: articuloActual.Codigo,
          codigoBarra: articuloActual.CodigoBarra,
        },
        BigInt(Number(Id)),
      );
    }
    let articulo;
    if (articuloActual.EstaEliminado) {
      articulo = await prisma.articulo.update({
        where: {
          Id: Number(Id),
          TenantId: BigInt(tenantId),
        },
        data: { EstaEliminado: false },
      });
    } else {
      // SPEC-PROV-011: desactivar exige sin stock reservado ni pedidos B2B sin facturar (409
      // PRODUCTOS_CON_RESERVAS); el helper bloquea el artículo y baja todo o nada
      await darDeBajaArticulos(BigInt(tenantId), [BigInt(Number(Id))]);
      articulo = await prisma.articulo.findUniqueOrThrow({
        where: { Id: Number(Id), TenantId: BigInt(tenantId) },
      });
    }

    return NextResponse.json(
      {
        producto: {
          ...articulo,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: "Datos inválidos",
          details: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 },
      );
    }
    return handleError(error);
  }
}

function parseTime(timeString?: string | null): Date {
  if (!timeString) return new Date(); // Fecha actual por defecto si no hay hora

  const [hours, minutes] = timeString.split(":").map(Number);
  const date = new Date();
  date.setHours(hours || 0, minutes || 0, 0, 0);
  return date;
}
