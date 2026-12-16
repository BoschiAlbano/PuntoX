/**
 * Catálogo de la tienda: el ÚNICO lector de artículos de otro comercio
 * (SPEC-PROV-004, D5 a D8, D12, D13, D17, PD1 a PD3, R1 a R6).
 *
 * Ninguna ruta de `/api/marketplace` lee `Articulo`, `PrecioLista` ni `ArticuloStock`
 * del proveedor por fuera de este archivo. La salida es una lista cerrada de campos
 * (hay un test que fija las claves) y todo `select` es explícito: nunca `PrecioCosto`,
 * `Ubicacion`, otras listas ni el stock de otras sucursales.
 *
 * No se re-exporta desde `index.ts`: tiene acceso a la base y lo importan directo
 * las rutas de la tienda.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";
import { perfilPublicoProveedor, type PerfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import { precioPorUnidad, precioSinIva, esResponsableInscripto, redondear2 } from "./importes";
import { listaParaCliente } from "./publicacion";
import { precioDeFila } from "./precioTienda";
import {
  disponibleEnDeposito,
  estadoStock,
  textoStock,
  type TipoEstadoStock,
} from "./stock";

/**
 * Cliente de Prisma (o de una transacción) con solo lo que usa el catálogo.
 * Incluye `sucursal` porque `perfilPublicoProveedor` lo pide en su tipo.
 */
export type Db = Pick<
  Prisma.TransactionClient,
  | "vinculoComercial"
  | "listaPrecio"
  | "configuracion"
  | "perfilProveedor"
  | "sucursal"
  | "publicacionArticulo"
  | "precioLista"
  | "articuloStock"
  | "marca"
  | "rubro"
>;

/** D7: la tienda ve el catálogo con estos estados del vínculo (la suspensión no lo oculta). */
const ESTADOS_VISIBLES = ["APROBADO", "SUSPENDIDO"] as const;

/** Cantidad de resultados por página si no se indica. */
const LIMITE_POR_DEFECTO = 12;

/** Proveedor con vínculo visible para la tienda (D7, D12, D17). */
export interface ProveedorVisible {
  proveedorTenantId: number;
  /** Nombre de fantasía, o razón social, o el nombre del comercio. */
  nombre: string;
  /** Perfil público (logo, localidad, descripción); `null` si no tiene `Configuracion`. */
  perfil: PerfilPublicoProveedor | null;
  estadoVinculo: (typeof ESTADOS_VISIBLES)[number];
  motivoEstado: string | null;
  /**
   * `false` con la suscripción bloqueada, el comercio desactivado o eliminado (D17)
   * o sin depósito de pedidos: en ese caso sus artículos no salen en el catálogo.
   */
  disponible: boolean;
  /** `PerfilProveedor.DepositoPedidosId`: la única sucursal cuyo stock se muestra (R6). */
  depositoId: number | null;
  /** Lista de precios que le corresponde a esta tienda (D12); `null` si el proveedor no tiene listas. */
  lista: { Id: number; Nombre: string } | null;
}

/** Filtros del catálogo (los valida `catalogoQuerySchema`). */
export interface FiltrosCatalogo {
  /** Descripción, marca o código de barras (sin distinguir mayúsculas). */
  q?: string;
  /** Comercio del proveedor. Si la tienda no lo ve, el resultado es vacío (sin error). */
  proveedorId?: number;
  marcaId?: number;
  rubroId?: number;
  /** `az` (por defecto) o `nuevos` (D14). */
  orden?: "az" | "nuevos";
}

/** Un artículo del catálogo tal como lo ve la tienda: lista cerrada de campos (R1). */
export interface ItemCatalogo {
  publicacionId: number;
  /** Id del artículo del proveedor: lo usa el carrito (SPEC-PROV-005) */
  articuloId: number;
  proveedor: { id: number; nombre: string };
  descripcion: string;
  /** `DescripcionLarga` de la publicación o, si no hay, `Articulo.Detalle`. */
  descripcionLarga: string | null;
  foto: string | null;
  codigoBarra: string;
  marca: string;
  rubro: string;
  /** Porcentaje de IVA del artículo (21, 10.5, 0...). */
  alicuotaIva: number;
  unidadVenta: { nombre: string; unidades: number };
  cantidadMinima: number;
  multiploVenta: number;
  /** Precio de la unidad de venta (la caja) en la lista de la tienda, con IVA. */
  precio: number;
  /** `precio` ÷ unidades por bulto. */
  precioPorUnidad: number;
  /** Solo si la tienda es Responsable Inscripta; si no, `null`. */
  precioSinIva: number | null;
  stock: { tipo: TipoEstadoStock; cantidad?: number; texto: string };
}

export interface FiltroProveedor {
  id: number;
  nombre: string;
  disponible: boolean;
}

export interface OpcionFiltro {
  id: number;
  nombre: string;
}

export interface ResultadoCatalogo {
  data: ItemCatalogo[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  filtros: {
    /** Todos los proveedores con vínculo visible (aunque no estén disponibles). */
    proveedores: FiltroProveedor[];
    marcas: OpcionFiltro[];
    rubros: OpcionFiltro[];
  };
  /** `true` si la tienda no tiene ningún vínculo `APROBADO` o `SUSPENDIDO`. */
  sinProveedores: boolean;
}

const texto = (valor: string | null | undefined): string | null => {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
};

/**
 * Proveedores con vínculo `APROBADO` o `SUSPENDIDO` con la tienda (D7, R2), con su
 * perfil, el estado y motivo del vínculo, si están disponibles (D17), su depósito de
 * pedidos y la lista de precios que le toca a esta tienda (D12).
 *
 * Es la única fuente de "qué proveedores ve la tienda": el comercio del proveedor
 * nunca se toma de un dato de confianza sin este vínculo.
 */
export async function proveedoresVisibles(
  db: Db,
  tiendaTenantId: number | bigint,
  ahora: Date = new Date(),
): Promise<ProveedorVisible[]> {
  const vinculos = await db.vinculoComercial.findMany({
    where: {
      TiendaTenantId: BigInt(tiendaTenantId),
      Estado: { in: [...ESTADOS_VISIBLES] },
    },
    orderBy: { Id: "asc" },
    select: {
      ProveedorTenantId: true,
      Estado: true,
      MotivoEstado: true,
      ProveedorTenant: {
        select: {
          Nombre: true,
          EstaActivo: true,
          EstaEliminado: true,
          FechaVencimiento: true,
          PerfilProveedor: { select: { DepositoPedidosId: true } },
        },
      },
      PersonaCliente: {
        select: {
          ListaPrecio: {
            select: { Id: true, Nombre: true, PorDefecto: true, EstaEliminado: true },
          },
        },
      },
    },
  });
  if (vinculos.length === 0) return [];

  const proveedorIds = vinculos.map((v) => v.ProveedorTenantId);
  const [listas, perfiles] = await Promise.all([
    db.listaPrecio.findMany({
      where: { TenantId: { in: proveedorIds }, EstaEliminado: false },
      select: { Id: true, TenantId: true, Nombre: true, PorDefecto: true, EstaEliminado: true },
    }),
    Promise.all(proveedorIds.map((id) => perfilPublicoProveedor(db, id))),
  ]);

  return vinculos.map((v, i) => {
    const tenant = v.ProveedorTenant;
    const perfil = perfiles[i];
    const depositoId = tenant.PerfilProveedor?.DepositoPedidosId ?? null;
    const bloqueada = suscripcionBloqueada(
      estadoSuscripcion(
        { EstaActivo: tenant.EstaActivo, FechaVencimiento: tenant.FechaVencimiento },
        ahora,
      ),
    );
    const lista = listaParaCliente({
      listaCliente: v.PersonaCliente?.ListaPrecio ?? null,
      listas: listas.filter((l) => l.TenantId === v.ProveedorTenantId),
    });
    return {
      proveedorTenantId: Number(v.ProveedorTenantId),
      nombre: texto(perfil?.nombreFantasia) ?? texto(perfil?.razonSocial) ?? tenant.Nombre,
      perfil,
      estadoVinculo: v.Estado as ProveedorVisible["estadoVinculo"],
      motivoEstado: texto(v.MotivoEstado),
      disponible: !bloqueada && !tenant.EstaEliminado && depositoId !== null,
      depositoId: depositoId === null ? null : Number(depositoId),
      lista: lista ? { Id: Number(lista.Id), Nombre: lista.Nombre } : null,
    };
  });
}

/** Proveedor del que se pueden mostrar artículos: disponible, con depósito y con lista. */
type Elegible = {
  proveedorTenantId: number;
  depositoId: number;
  lista: { Id: number; Nombre: string };
};

function comoElegible(p: ProveedorVisible): Elegible | null {
  if (!p.disponible || p.depositoId === null || p.lista === null) return null;
  return { proveedorTenantId: p.proveedorTenantId, depositoId: p.depositoId, lista: p.lista };
}

/**
 * `where` de las publicaciones que ve la tienda (R2 a R4): `SOLO_CLIENTES`, no
 * quitadas, artículo activo, por unidad, no combo, y con precio en la lista de su
 * proveedor (un `OR` por proveedor elegible). Se llama con `OR` vacío si no hay
 * ninguno, que no devuelve nada.
 */
function wherePublicaciones(
  elegibles: readonly Elegible[],
  extra: { q?: string; marcaId?: number; rubroId?: number } = {},
): Prisma.PublicacionArticuloWhereInput {
  const articulo: Prisma.ArticuloWhereInput = {
    EstaEliminado: false,
    TipoVenta: "UNIDAD",
    EsCombo: false,
  };
  if (extra.marcaId !== undefined) articulo.MarcaId = BigInt(extra.marcaId);
  if (extra.rubroId !== undefined) articulo.RubroId = BigInt(extra.rubroId);

  // R2: la publicación y el artículo son del mismo proveedor (defensa extra:
  // la publicación ya se crea solo con artículos del comercio de la sesión).
  const porProveedor: Prisma.PublicacionArticuloWhereInput[] = elegibles.map((e) => ({
    TenantId: BigInt(e.proveedorTenantId),
    Articulo: {
      TenantId: BigInt(e.proveedorTenantId),
      Precios: { some: { ListaPrecioId: BigInt(e.lista.Id) } },
    },
  }));

  const AND: Prisma.PublicacionArticuloWhereInput[] = [{ OR: porProveedor }];
  if (extra.q) {
    const contiene = { contains: extra.q, mode: "insensitive" as const };
    AND.push({
      OR: [
        { Articulo: { Descripcion: contiene } },
        { Articulo: { Marca: { Descripcion: contiene } } },
        { Articulo: { CodigoBarra: contiene } },
      ],
    });
  }

  return {
    Visibilidad: "SOLO_CLIENTES",
    EstaEliminado: false,
    Articulo: articulo,
    AND,
  };
}

const respuestaVacia = (
  page: number,
  limit: number,
  proveedores: FiltroProveedor[],
  sinProveedores: boolean,
): ResultadoCatalogo => ({
  data: [],
  pagination: { total: 0, page, limit, totalPages: 0 },
  filtros: { proveedores, marcas: [], rubros: [] },
  sinProveedores,
});

/**
 * Arma una página del catálogo de la tienda (PD1).
 *
 * 1. Proveedores visibles (R2) y, de ellos, los elegibles: disponibles, con depósito
 *    y con una lista de precios (D12, D17). Con `proveedorId`, solo ese; si la
 *    tienda no lo ve, el resultado es vacío y sin error.
 * 2. Una consulta paginada EN LA BASE sobre `PublicacionArticulo` con buscador,
 *    filtros y orden. Un artículo sin precio en la lista de su proveedor no aparece (R3).
 * 3. Para los artículos de la página: el precio de la lista de cada proveedor y el
 *    stock del depósito de pedidos (solo esa sucursal, R6).
 * 4. Los filtros de marca y rubro salen de los artículos visibles, aplicando el
 *    proveedor pero **no** el buscador ni la marca/rubro elegidos (así las opciones
 *    no se achican mientras se escribe ni al elegir una).
 *
 * Marca y rubro son por comercio: dos proveedores con una marca de igual nombre
 * aparecen como dos opciones, cada una con su id.
 */
export async function armarCatalogo(
  db: Db,
  params: {
    tiendaTenantId: number | bigint;
    filtros?: FiltrosCatalogo;
    page?: number;
    limit?: number;
  },
): Promise<ResultadoCatalogo> {
  const filtros = params.filtros ?? {};
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const limit = Math.max(1, Math.floor(params.limit ?? LIMITE_POR_DEFECTO));

  const visibles = await proveedoresVisibles(db, params.tiendaTenantId);
  const filtroProveedores: FiltroProveedor[] = visibles.map((p) => ({
    id: p.proveedorTenantId,
    nombre: p.nombre,
    disponible: p.disponible,
  }));
  const sinProveedores = visibles.length === 0;

  const elegibles = visibles
    .filter((p) => filtros.proveedorId === undefined || p.proveedorTenantId === filtros.proveedorId)
    .map(comoElegible)
    .filter((e): e is Elegible => e !== null);
  if (elegibles.length === 0) return respuestaVacia(page, limit, filtroProveedores, sinProveedores);

  const where = wherePublicaciones(elegibles, {
    q: filtros.q,
    marcaId: filtros.marcaId,
    rubroId: filtros.rubroId,
  });
  const whereOpciones = wherePublicaciones(elegibles);
  const orderBy: Prisma.PublicacionArticuloOrderByWithRelationInput[] =
    filtros.orden === "nuevos"
      ? [{ FechaPublicacion: "desc" }, { Id: "desc" }]
      : [{ Articulo: { Descripcion: "asc" } }, { Id: "asc" }];

  const [total, publicaciones, marcas, rubros] = await Promise.all([
    db.publicacionArticulo.count({ where }),
    db.publicacionArticulo.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      select: {
        Id: true,
        TenantId: true,
        ArticuloId: true,
        NombreUnidadVenta: true,
        UnidadesPorBulto: true,
        CantidadMinima: true,
        MultiploVenta: true,
        MostrarStock: true,
        DescripcionLarga: true,
        Articulo: {
          select: {
            Descripcion: true,
            Detalle: true,
            Foto: true,
            CodigoBarra: true,
            DescuentaStock: true,
            StockMinimo: true,
            Marca: { select: { Descripcion: true } },
            Rubro: { select: { Descripcion: true } },
            Iva: { select: { Porcentaje: true } },
          },
        },
      },
    }),
    db.marca.findMany({
      where: { Articulo: { some: { Publicacion: { is: whereOpciones } } } },
      orderBy: { Descripcion: "asc" },
      select: { Id: true, Descripcion: true },
    }),
    db.rubro.findMany({
      where: { Articulo: { some: { Publicacion: { is: whereOpciones } } } },
      orderBy: { Descripcion: "asc" },
      select: { Id: true, Descripcion: true },
    }),
  ]);

  const filtrosSalida = {
    proveedores: filtroProveedores,
    marcas: marcas.map((m) => ({ id: Number(m.Id), nombre: m.Descripcion })),
    rubros: rubros.map((r) => ({ id: Number(r.Id), nombre: r.Descripcion })),
  };
  const pagination = { total, page, limit, totalPages: Math.ceil(total / limit) };
  if (publicaciones.length === 0) {
    return { data: [], pagination, filtros: filtrosSalida, sinProveedores };
  }

  // Precio de la lista del proveedor y stock del depósito, solo de los artículos de la página
  const porProveedor = new Map(visibles.map((p) => [BigInt(p.proveedorTenantId), p]));
  const [precios, stocks, configTienda] = await Promise.all([
    db.precioLista.findMany({
      where: {
        OR: publicaciones.map((pub) => ({
          ArticuloId: pub.ArticuloId,
          ListaPrecioId: BigInt(porProveedor.get(pub.TenantId)!.lista!.Id),
        })),
      },
      select: { ArticuloId: true, ListaPrecioId: true, PrecioFinal: true },
    }),
    db.articuloStock.findMany({
      where: {
        OR: publicaciones.map((pub) => ({
          ArticuloId: pub.ArticuloId,
          SucursalId: BigInt(porProveedor.get(pub.TenantId)!.depositoId!),
          TenantId: pub.TenantId,
        })),
      },
      select: {
        ArticuloId: true,
        SucursalId: true,
        Stock: true,
        CantidadReservada: true,
        StockMinimo: true,
      },
    }),
    db.configuracion.findFirst({
      where: { TenantId: BigInt(params.tiendaTenantId), EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { CondicionIva: { select: { Descripcion: true } } },
    }),
  ]);
  const tiendaEsRI = esResponsableInscripto(configTienda?.CondicionIva?.Descripcion);

  const data: ItemCatalogo[] = [];
  for (const pub of publicaciones) {
    const proveedor = porProveedor.get(pub.TenantId)!;
    const listaId = BigInt(proveedor.lista!.Id);
    const depositoId = BigInt(proveedor.depositoId!);
    const precioFila = precios.find((p) => p.ArticuloId === pub.ArticuloId && p.ListaPrecioId === listaId);
    // Si el precio se borró entre las dos consultas, el artículo no se muestra (R3)
    if (!precioFila) continue;
    const stockFila = stocks.find((s) => s.ArticuloId === pub.ArticuloId && s.SucursalId === depositoId);

    const articulo = pub.Articulo;
    const precio = precioDeFila(precioFila);
    const alicuota = Number(articulo.Iva.Porcentaje);
    const estado = estadoStock({
      descuentaStock: articulo.DescuentaStock,
      // R6: Stock - CantidadReservada (lo reservado por otros pedidos no se ofrece)
      disponible: disponibleEnDeposito(stockFila),
      // D13: el mínimo del depósito y, si no tiene, el del artículo
      stockMinimo: Number(stockFila?.StockMinimo ?? articulo.StockMinimo),
      mostrar: pub.MostrarStock,
    });

    data.push({
      publicacionId: Number(pub.Id),
      articuloId: Number(pub.ArticuloId),
      proveedor: { id: proveedor.proveedorTenantId, nombre: proveedor.nombre },
      descripcion: articulo.Descripcion,
      descripcionLarga: texto(pub.DescripcionLarga) ?? texto(articulo.Detalle),
      foto: texto(articulo.Foto),
      codigoBarra: articulo.CodigoBarra,
      marca: articulo.Marca.Descripcion,
      rubro: articulo.Rubro.Descripcion,
      alicuotaIva: alicuota,
      unidadVenta: { nombre: pub.NombreUnidadVenta, unidades: pub.UnidadesPorBulto },
      cantidadMinima: pub.CantidadMinima,
      multiploVenta: pub.MultiploVenta,
      precio,
      precioPorUnidad: precioPorUnidad(precio, pub.UnidadesPorBulto),
      precioSinIva: tiendaEsRI ? precioSinIva(precio, alicuota) : null,
      stock: {
        tipo: estado.tipo,
        ...(estado.cantidad !== undefined ? { cantidad: estado.cantidad } : {}),
        texto: textoStock(estado, pub.NombreUnidadVenta),
      },
    });
  }

  return { data, pagination, filtros: filtrosSalida, sinProveedores };
}
