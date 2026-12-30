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
import { whereArticuloConCategoriaValida } from "./categorias";
import { whereProveedoresDelDirectorio } from "./directorio";
import {
  cambiosDeClientes,
  type CambioPrecioItem,
  type DbCambiosDePrecio,
  type ProximoCambio,
} from "./cambiosDePrecio";
import { calcularTramos } from "./promociones";
import {
  promocionesPorProveedor,
  type ClientePromociones,
  type DbPromocionesVigentes,
  type PromocionesDeArticulo,
  type PromocionVigente,
} from "./promocionesVigentes";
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
> &
  DbPromocionesVigentes &
  DbCambiosDePrecio;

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
  /** Interno, para las promociones por zona o localidad: no sale en ninguna respuesta. */
  personaClienteId: number | null;
  /** Interno: `SucursalEntregaId` del vínculo. No sale en ninguna respuesta. */
  sucursalVinculoId: number | null;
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

/** Promoción que baja el precio del ítem para la cantidad mínima (SPEC-PROV-013 D12). */
export interface PromocionItem {
  nombre: string;
  /** Precio final de la unidad de venta, con IVA. */
  precio: number;
  /** `null` con precio especial. */
  porcentaje: number | null;
  /** Último día, incluido: "AAAA-MM-DD". */
  fechaHasta: string;
  /** `null` = sin máximo por pedido. */
  maximoPorPedido: number | null;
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
  /** `null` si ninguna baja el precio. `precio` sigue siendo el de lista. */
  promocion: PromocionItem | null;
  /** "Llevando 6: -10 %", de menor a mayor cantidad. */
  promoCantidad: { cantidad: number; porcentaje: number }[];
  /** Próximo cambio programado de `precio` (SPEC-PREC-001 D11); `null` si no hay. */
  cambioPrecio: CambioPrecioItem | null;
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

const numeroONull = (valor: unknown): number | null => (valor === null ? null : Number(valor));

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
      PersonaClienteId: true,
      SucursalEntregaId: true,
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
      personaClienteId: v.PersonaClienteId === null ? null : Number(v.PersonaClienteId),
      sucursalVinculoId: Number(v.SucursalEntregaId),
    };
  });
}

// ─── Promociones (SPEC-PROV-013: D2, D12, PD10) ──────────────────────────────

/** Datos del cliente con los que se decide qué promociones le tocan. */
const comoClientePromociones = (p: ProveedorVisible): ClientePromociones => ({
  personaClienteId: p.personaClienteId,
  listaId: p.lista?.Id ?? null,
  sucursalVinculoId: p.sucursalVinculoId,
});

/** Promoción que se aplica al llevar la cantidad mínima, o `null` si ninguna baja el precio. */
function rebajaDe(params: {
  precioLista: number;
  cantidadMinima: number;
  promos: PromocionesDeArticulo | undefined;
}): { promocion: PromocionVigente; precio: number } | null {
  const { precioLista, cantidadMinima, promos } = params;
  if (!promos?.promociones.length) return null;
  const [tramo] = calcularTramos({
    precioLista,
    cantidad: cantidadMinima,
    promociones: promos.promociones,
    promosCantidad: promos.promosCantidad,
  });
  const promocion = promos.promociones.find((p) => p.id === tramo.promocionId);
  return promocion ? { promocion, precio: tramo.precioUnitario } : null;
}

/** Lista por defecto de cada proveedor, por id de comercio. Sin proveedores no consulta. */
async function listasPorDefecto(
  db: Pick<Db, "listaPrecio">,
  tenantIds: readonly number[],
): Promise<Map<number, bigint>> {
  if (tenantIds.length === 0) return new Map();
  const listas = await db.listaPrecio.findMany({
    where: { TenantId: { in: tenantIds.map((id) => BigInt(id)) }, EstaEliminado: false },
    select: { Id: true, TenantId: true, Nombre: true, PorDefecto: true, EstaEliminado: true },
  });
  return new Map(
    tenantIds.flatMap((id) => {
      const lista = listaParaCliente({
        listaCliente: null,
        listas: listas.filter((l) => Number(l.TenantId) === id),
      });
      return lista ? [[id, BigInt(lista.Id)] as const] : [];
    }),
  );
}

type ArticuloRebajado = { promocion: PromocionVigente; precioLista: number; precio: number };

/**
 * Artículos que de verdad bajan de precio, por proveedor y por artículo. No mira si la tienda
 * puede ver la publicación: eso lo suma quien llama. La cantidad de consultas es fija.
 */
async function articulosRebajados(
  db: Db,
  proveedores: readonly { proveedorTenantId: number; cliente: ClientePromociones | null }[],
  ahora: Date,
): Promise<Map<number, Map<number, ArticuloRebajado>>> {
  const resultado = new Map<number, Map<number, ArticuloRebajado>>();
  const vigentes = await promocionesPorProveedor(db, { proveedores, ahora });
  const conPromos = proveedores.filter((p) => vigentes.get(p.proveedorTenantId)?.size);
  if (conPromos.length === 0) return resultado;

  const articuloIds = conPromos.flatMap((p) => [...vigentes.get(p.proveedorTenantId)!.keys()]);
  const [promos, listas] = await Promise.all([
    // Con los artículos, suma las promociones por cantidad: compiten por el menor precio (D6)
    promocionesPorProveedor(db, { proveedores: conPromos, articuloIds, ahora }),
    listasPorDefecto(db, conPromos.filter((p) => !p.cliente).map((p) => p.proveedorTenantId)),
  ]);
  const consultas = conPromos.flatMap((p) => {
    const lista = p.cliente ? p.cliente.listaId : listas.get(p.proveedorTenantId);
    if (lista === null || lista === undefined) return [];
    return [
      {
        TenantId: BigInt(p.proveedorTenantId),
        ListaPrecioId: BigInt(lista),
        ArticuloId: { in: [...vigentes.get(p.proveedorTenantId)!.keys()].map((id) => BigInt(id)) },
      },
    ];
  });
  if (consultas.length === 0) return resultado;

  const precios = await db.precioLista.findMany({
    where: { OR: consultas },
    select: {
      TenantId: true,
      ArticuloId: true,
      PrecioFinal: true,
      Articulo: { select: { Publicacion: { select: { CantidadMinima: true } } } },
    },
  });
  for (const fila of precios) {
    if (!fila.Articulo.Publicacion) continue;
    const tenantId = Number(fila.TenantId);
    const articuloId = Number(fila.ArticuloId);
    const precioLista = precioDeFila(fila);
    const rebaja = rebajaDe({
      precioLista,
      cantidadMinima: fila.Articulo.Publicacion.CantidadMinima,
      promos: promos.get(tenantId)?.get(articuloId),
    });
    if (!rebaja) continue;
    const delProveedor = resultado.get(tenantId) ?? new Map<number, ArticuloRebajado>();
    resultado.set(tenantId, delProveedor.set(articuloId, { ...rebaja, precioLista }));
  }
  return resultado;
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
 * `where` de las publicaciones que ve la tienda (R2 a R4): `SOLO_CLIENTES` o `PUBLICA`, no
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
    Visibilidad: { in: ["SOLO_CLIENTES", "PUBLICA"] },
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
  const [precios, stocks, configTienda, promos, proximoCambio] = await Promise.all([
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
        CantidadEnCalle: true,
        StockMinimo: true,
      },
    }),
    db.configuracion.findFirst({
      where: { TenantId: BigInt(params.tiendaTenantId), EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { CondicionIva: { select: { Descripcion: true } } },
    }),
    promocionesPorProveedor(db, {
      proveedores: [...new Set(publicaciones.map((pub) => pub.TenantId))].map((id) => ({
        proveedorTenantId: id,
        cliente: comoClientePromociones(porProveedor.get(id)!),
      })),
      articuloIds: publicaciones.map((pub) => pub.ArticuloId),
    }),
    cambiosDeClientes(db, consultasDeCambios(publicaciones, porProveedor)),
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

    data.push(
      itemDeCliente({
        pub,
        proveedor,
        precioFila,
        stockFila,
        tiendaEsRI,
        promos: promos.get(proveedor.proveedorTenantId)?.get(Number(pub.ArticuloId)),
        proximoCambio,
      }),
    );
  }

  return { data, pagination, filtros: filtrosSalida, sinProveedores };
}

/** Artículos de la página por proveedor del que es cliente, con su lista. Los demás no entran. */
function consultasDeCambios(
  publicaciones: readonly { TenantId: bigint; ArticuloId: bigint }[],
  clientes: ReadonlyMap<bigint, ProveedorVisible>,
) {
  return [...clientes].map(([id, proveedor]) => ({
    proveedorTenantId: id,
    listaId: proveedor.lista?.Id ?? null,
    articuloIds: publicaciones.filter((pub) => pub.TenantId === id).map((pub) => pub.ArticuloId),
  }));
}

/** Fila de publicación con lo mínimo que usan los armadores de ítem (`select` de arriba). */
type PublicacionFila = {
  Id: bigint;
  ArticuloId: bigint;
  NombreUnidadVenta: string;
  UnidadesPorBulto: number;
  CantidadMinima: number;
  MultiploVenta: number;
  MostrarStock: "EXACTO" | "RANGO";
  DescripcionLarga: string | null;
  Articulo: {
    Descripcion: string;
    Detalle: string | null;
    Foto: string | null;
    CodigoBarra: string;
    DescuentaStock: boolean;
    StockMinimo: unknown;
    Marca: { Descripcion: string };
    Rubro: { Descripcion: string };
    Iva: { Porcentaje: unknown };
  };
};

type StockFila =
  | { Stock: unknown; CantidadReservada?: unknown; CantidadEnCalle: unknown; StockMinimo: unknown }
  | undefined;

/** Estado de stock del depósito de pedidos para una publicación (R6, D13). */
function estadoDeLaFila(
  pub: Pick<PublicacionFila, "MostrarStock" | "Articulo">,
  stockFila: StockFila,
  mostrar: "EXACTO" | "RANGO",
) {
  return estadoStock({
    descuentaStock: pub.Articulo.DescuentaStock,
    // R6, STOCK-1: lo reservado por otros pedidos y lo que está en la calle no se ofrece
    disponible: disponibleEnDeposito(stockFila as Parameters<typeof disponibleEnDeposito>[0]),
    // D13: el mínimo del depósito y, si no tiene, el del artículo
    stockMinimo: Number(stockFila?.StockMinimo ?? pub.Articulo.StockMinimo),
    mostrar,
  });
}

/** Ítem de un proveedor del que la tienda es cliente: el de siempre (lo comparten ambos catálogos). */
function itemDeCliente(params: {
  pub: PublicacionFila & { TenantId: bigint };
  proveedor: ProveedorVisible;
  precioFila: Parameters<typeof precioDeFila>[0];
  stockFila: StockFila;
  tiendaEsRI: boolean;
  promos: PromocionesDeArticulo | undefined;
  proximoCambio: ProximoCambio;
}): ItemCatalogo {
  const { pub, proveedor, precioFila, stockFila, tiendaEsRI, promos, proximoCambio } = params;
  const articulo = pub.Articulo;
  const precio = precioDeFila(precioFila);
  const alicuota = Number(articulo.Iva.Porcentaje);
  const estado = estadoDeLaFila(pub, stockFila, pub.MostrarStock);
  const rebaja = rebajaDe({ precioLista: precio, cantidadMinima: pub.CantidadMinima, promos });
  return {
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
    // Campo por campo: `PromocionVigente` trae `unidadesRestantes`, que la tienda no ve
    promocion: rebaja
      ? {
          nombre: rebaja.promocion.nombre,
          precio: rebaja.precio,
          porcentaje: numeroONull(rebaja.promocion.porcentaje),
          fechaHasta: rebaja.promocion.fechaHasta,
          maximoPorPedido: numeroONull(rebaja.promocion.topePorPedido),
        }
      : null,
    promoCantidad: (promos?.promosCantidad ?? [])
      .map((p) => ({ cantidad: Number(p.cantidad), porcentaje: Number(p.porcentaje) }))
      .filter((p) => p.porcentaje > 0)
      .sort((a, b) => a.cantidad - b.cantidad),
    cambioPrecio: proximoCambio(pub.ArticuloId, precio),
    stock: {
      tipo: estado.tipo,
      ...(estado.cantidad !== undefined ? { cantidad: estado.cantidad } : {}),
      texto: textoStock(estado, pub.NombreUnidadVenta),
    },
  };
}

// ─── Catálogo general (SPEC-PROV-011: D12, F2, F3, R3, TIENDA-1) ─────────────

/** Tope de cada página del catálogo general y valor por defecto (D12). */
const LIMITE_GENERAL_POR_DEFECTO = 24;

/** Cliente de Prisma con lo que suma el catálogo general (proveedores del directorio y zonas). */
export type DbGeneral = Db &
  Pick<Prisma.TransactionClient, "tenant" | "zonaReparto" | "categoriaMarketplace">;

/** Ítem de un proveedor del que la tienda es cliente: `ItemCatalogo` más la marca de relación. */
export type ItemCatalogoCliente = ItemCatalogo & { relacion: "CLIENTE" };

/**
 * Ítem de un proveedor del directorio sin vínculo (R3): lista CERRADA de campos. Nunca lleva
 * `precio*` (salvo `precioReferencia` con `LISTA_POR_DEFECTO`), ni `cantidad`, ni ids internos
 * del artículo, código de barras, IVA, mínimos o múltiplos.
 */
export interface ItemCatalogoNoCliente {
  relacion: "NO_CLIENTE";
  publicacionId: number;
  proveedor: { id: number; nombre: string };
  descripcion: string;
  descripcionLarga: string | null;
  foto: string | null;
  marca: string;
  rubro: string;
  categoria: { id: number; nombre: string } | null;
  unidadVenta: { nombre: string; unidades: number };
  /** Solo con `PreciosPublicos = LISTA_POR_DEFECTO` y precio en esa lista: precio de la unidad de venta. */
  precioReferencia?: number;
  /** Solo sin `precioReferencia`: el proveedor oculta sus precios, o no cargó el de este producto. */
  motivoSinReferencia?: "OCULTOS" | "NO_CARGADO";
  /** Una promoción para todos los clientes baja su precio (SPEC-PROV-013 D2). */
  enPromocion: boolean;
  /** Solo junto a `precioReferencia` y si la promoción lo baja. */
  precioPromocion?: number;
  /** Binario: "poca cantidad" se muestra como disponible y nunca hay cantidad. */
  stock: { tipo: "DISPONIBLE" | "SIN_STOCK"; texto: string };
}

export type ItemCatalogoGeneral = ItemCatalogoCliente | ItemCatalogoNoCliente;

export interface FiltrosCatalogoGeneral {
  /** Descripción, marca o código de barras. */
  q?: string;
  categoriaId?: number;
  proveedorId?: number;
  /** Nombre de la marca (es por comercio: se compara por texto, sin distinguir mayúsculas). */
  marca?: string;
  /** Solo proveedores de los que la tienda es cliente. */
  soloMisProveedores?: boolean;
  /** Solo los que reparten en la localidad de la tienda (se ignora sin `localidadId`, F4). */
  entreganEnMiZona?: boolean;
  /** Solo los que bajan de precio con una promoción (SPEC-PROV-013 D12). */
  enPromocion?: boolean;
  orden?: "az" | "nuevos";
  /**
   * Solo estos artículos (SPEC-PROV-012): los de una novedad y los avisos de reposición. Es interno:
   * la ruta del catálogo no lo recibe. Vacío = ninguno.
   */
  articuloIds?: (number | bigint)[];
}

export interface ResultadoCatalogoGeneral {
  data: ItemCatalogoGeneral[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  filtros: {
    proveedores: { id: number; nombre: string; relacion: "CLIENTE" | "NO_CLIENTE" }[];
    categorias: OpcionFiltro[];
  };
  /** `false` si la tienda no tiene localidad: el filtro de zona no se puede aplicar (F4). */
  zonaDisponible: boolean;
}

/** Artículos cuyo rubro está relacionado con esa categoría habilitada del proveedor. */
function whereArticuloEnCategoria(
  proveedorTenantId: bigint,
  categoriaId: number,
): Prisma.ArticuloWhereInput {
  return {
    Rubro: {
      is: {
        EstaEliminado: false,
        CategoriaMarketplace: {
          some: {
            TenantId: proveedorTenantId,
            CategoriaMarketplaceId: BigInt(categoriaId),
            Categoria: { is: { EstaEliminado: false } },
          },
        },
      },
    },
  };
}

/**
 * Catálogo general del Marketplace (D12): lo que ve la tienda de sus proveedores y de los del
 * directorio, en una sola lista paginada en la base.
 *
 * - **CLIENTE** (vínculo `APROBADO`/`SUSPENDIDO`): el `ItemCatalogo` de siempre, `SOLO_CLIENTES`
 *   o `PUBLICA`, con precio en su lista y SIN exigir categoría (F3).
 * - **NO_CLIENTE**: proveedores visibles por R1 (`whereProveedoresDelDirectorio`, que excluye a
 *   quien bloqueó a la tienda, F2), solo `PUBLICA` y CON categoría válida. Ítem cerrado (R3).
 *
 * El comercio sale siempre de `tiendaTenantId` (la sesión). `localidadId` es la de la tienda
 * (ver `zonaDeLaTienda`) o `null`.
 */
export async function armarCatalogoGeneral(
  db: DbGeneral,
  params: {
    tiendaTenantId: number | bigint;
    localidadId?: number | null;
    filtros?: FiltrosCatalogoGeneral;
    page?: number;
    limit?: number;
    ahora?: Date;
  },
): Promise<ResultadoCatalogoGeneral> {
  const filtros = params.filtros ?? {};
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const limit = Math.max(1, Math.floor(params.limit ?? LIMITE_GENERAL_POR_DEFECTO));
  const localidadId = params.localidadId ?? null;
  const tienda = BigInt(params.tiendaTenantId);
  const ahora = params.ahora ?? new Date();

  // Proveedores de los que es cliente (con su lista y depósito)
  const visibles = await proveedoresVisibles(db, tienda, ahora);
  const idsClientes = visibles.map((p) => BigInt(p.proveedorTenantId));

  // Proveedores del directorio (R1) que no son sus clientes. Solo si no pidió "mis proveedores".
  const directorio = filtros.soloMisProveedores
    ? []
    : await db.tenant.findMany({
        where: {
          AND: [
            whereProveedoresDelDirectorio({ tiendaTenantId: tienda, ahora }),
            { Id: { notIn: idsClientes } },
          ],
        },
        select: {
          Id: true,
          Nombre: true,
          PerfilProveedor: { select: { DepositoPedidosId: true, PreciosPublicos: true } },
        },
      });
  const perfilesDirectorio = await Promise.all(directorio.map((t) => perfilPublicoProveedor(db, t.Id)));
  const noClientes = directorio.flatMap((t, i) => {
    const perfil = perfilesDirectorio[i];
    const deposito = t.PerfilProveedor?.DepositoPedidosId;
    if (deposito === undefined || !t.PerfilProveedor) return [];
    return [
      {
        proveedorTenantId: Number(t.Id),
        nombre: texto(perfil?.nombreFantasia) ?? texto(perfil?.razonSocial) ?? t.Nombre,
        depositoId: Number(deposito),
        preciosPublicos: t.PerfilProveedor.PreciosPublicos as "OCULTOS" | "LISTA_POR_DEFECTO",
      },
    ];
  });

  // "Entregan en mi zona": los que tienen la localidad de la tienda en alguna de sus zonas
  const zonaDisponible = localidadId !== null;
  let enZona: Set<number> | null = null;
  if (filtros.entreganEnMiZona && zonaDisponible) {
    const ids = [...idsClientes, ...noClientes.map((n) => BigInt(n.proveedorTenantId))];
    const zonas =
      ids.length === 0
        ? []
        : await db.zonaReparto.findMany({
            where: {
              TenantId: { in: ids },
              EstaEliminado: false,
              Localidades: { some: { LocalidadId: BigInt(localidadId) } },
            },
            select: { TenantId: true },
          });
    enZona = new Set(zonas.map((z) => Number(z.TenantId)));
  }
  const pasaFiltros = (id: number) =>
    (filtros.proveedorId === undefined || id === filtros.proveedorId) && (enZona === null || enZona.has(id));

  const clientes = visibles.filter((p) => pasaFiltros(p.proveedorTenantId));
  const clientesElegibles = clientes.map(comoElegible).filter((e): e is Elegible => e !== null);
  const noClientesElegibles = noClientes.filter((n) => pasaFiltros(n.proveedorTenantId));

  const categorias = (
    await db.categoriaMarketplace.findMany({
      where: { EstaEliminado: false },
      orderBy: [{ Orden: "asc" }, { Nombre: "asc" }],
      select: { Id: true, Nombre: true },
    })
  ).map((c) => ({ id: Number(c.Id), nombre: c.Nombre }));
  const filtrosSalida = {
    proveedores: [
      ...visibles.map((p) => ({ id: p.proveedorTenantId, nombre: p.nombre, relacion: "CLIENTE" as const })),
      ...noClientes.map((n) => ({ id: n.proveedorTenantId, nombre: n.nombre, relacion: "NO_CLIENTE" as const })),
    ],
    categorias,
  };

  const vacio: ResultadoCatalogoGeneral = {
    data: [],
    pagination: { total: 0, page, limit, totalPages: 0 },
    filtros: filtrosSalida,
    zonaDisponible,
  };
  if (clientesElegibles.length === 0 && noClientesElegibles.length === 0) return vacio;

  // "En promoción": los artículos que bajan, cada uno en el bloque de su proveedor (R8)
  const rebajados = filtros.enPromocion
    ? await articulosRebajados(
        db,
        [
          ...clientes
            .filter((p) => comoElegible(p) !== null)
            .map((p) => ({ proveedorTenantId: p.proveedorTenantId, cliente: comoClientePromociones(p) })),
          ...noClientesElegibles.map((n) => ({ proveedorTenantId: n.proveedorTenantId, cliente: null })),
        ],
        ahora,
      )
    : null;
  if (rebajados?.size === 0) return vacio;
  const pasaPromocion = (p: { proveedorTenantId: number }) =>
    rebajados === null || rebajados.has(p.proveedorTenantId);
  const enPromocion = (t: bigint): Prisma.PublicacionArticuloWhereInput =>
    rebajados === null
      ? {}
      : { ArticuloId: { in: [...rebajados.get(Number(t))!.keys()].map((id) => BigInt(id)) } };

  // Un bloque por proveedor: el cliente sin exigir categoría; el que explora, con categoría válida
  const enCategoria = (t: bigint): Prisma.ArticuloWhereInput[] =>
    filtros.categoriaId === undefined ? [] : [whereArticuloEnCategoria(t, filtros.categoriaId)];
  const bloques: Prisma.PublicacionArticuloWhereInput[] = [
    ...clientesElegibles.filter(pasaPromocion).map((e) => {
      const t = BigInt(e.proveedorTenantId);
      return {
        TenantId: t,
        ...enPromocion(t),
        Visibilidad: { in: ["SOLO_CLIENTES", "PUBLICA"] as ("SOLO_CLIENTES" | "PUBLICA")[] },
        Articulo: {
          AND: [
            { TenantId: t, Precios: { some: { ListaPrecioId: BigInt(e.lista.Id) } } },
            ...enCategoria(t),
          ],
        },
      };
    }),
    ...noClientesElegibles.filter(pasaPromocion).map((n) => {
      const t = BigInt(n.proveedorTenantId);
      return {
        TenantId: t,
        ...enPromocion(t),
        Visibilidad: "PUBLICA" as const,
        // F3: sin categoría válida, el producto no aparece para quien explora
        Articulo: { AND: [{ TenantId: t }, whereArticuloConCategoriaValida(t), ...enCategoria(t)] },
      };
    }),
  ];

  const articulo: Prisma.ArticuloWhereInput = { EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false };
  if (filtros.marca?.trim()) {
    articulo.Marca = { is: { Descripcion: { equals: filtros.marca.trim(), mode: "insensitive" } } };
  }
  const AND: Prisma.PublicacionArticuloWhereInput[] = [{ OR: bloques }];
  if (filtros.articuloIds) {
    AND.push({ ArticuloId: { in: filtros.articuloIds.map((id) => BigInt(id)) } });
  }
  if (filtros.q) {
    const contiene = { contains: filtros.q, mode: "insensitive" as const };
    AND.push({
      OR: [
        { Articulo: { Descripcion: contiene } },
        { Articulo: { Marca: { Descripcion: contiene } } },
        { Articulo: { CodigoBarra: contiene } },
      ],
    });
  }
  const where: Prisma.PublicacionArticuloWhereInput = { EstaEliminado: false, Articulo: articulo, AND };
  const orderBy: Prisma.PublicacionArticuloOrderByWithRelationInput[] =
    filtros.orden === "nuevos"
      ? [{ FechaPublicacion: "desc" }, { Id: "desc" }]
      : [{ Articulo: { Descripcion: "asc" } }, { Id: "asc" }];

  const [total, publicacionesCrudas] = await Promise.all([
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
            Rubro: {
              select: {
                Descripcion: true,
                CategoriaMarketplace: {
                  where: { Categoria: { is: { EstaEliminado: false } } },
                  take: 1,
                  select: { Categoria: { select: { Id: true, Nombre: true } } },
                },
              },
            },
            Iva: { select: { Porcentaje: true } },
          },
        },
      },
    }),
  ]);
  const pagination = { total, page, limit, totalPages: Math.ceil(total / limit) };

  const clientePorTenant = new Map(visibles.map((p) => [BigInt(p.proveedorTenantId), p]));
  const noClientePorTenant = new Map(noClientes.map((n) => [BigInt(n.proveedorTenantId), n]));
  // Defensa (TIENDA-1): solo publicaciones de un proveedor que esta tienda puede ver
  const publicaciones = publicacionesCrudas.filter(
    (pub) => clientePorTenant.has(pub.TenantId) || noClientePorTenant.has(pub.TenantId),
  );
  if (publicaciones.length === 0) return { ...vacio, pagination };

  // Lista por defecto de los no clientes que muestran precio de referencia, y promociones de la página
  const conReferencia = noClientes
    .filter((n) => n.preciosPublicos === "LISTA_POR_DEFECTO")
    .map((n) => n.proveedorTenantId);
  const [listasReferencia, promos, proximoCambio] = await Promise.all([
    listasPorDefecto(db, conReferencia),
    promocionesPorProveedor(db, {
      proveedores: [...new Set(publicaciones.map((pub) => pub.TenantId))].map((id) => {
        const cliente = clientePorTenant.get(id);
        return { proveedorTenantId: id, cliente: cliente ? comoClientePromociones(cliente) : null };
      }),
      articuloIds: publicaciones.map((pub) => pub.ArticuloId),
      ahora,
    }),
    cambiosDeClientes(db, consultasDeCambios(publicaciones, clientePorTenant)),
  ]);
  const promosDe = (pub: { TenantId: bigint; ArticuloId: bigint }) =>
    promos.get(Number(pub.TenantId))?.get(Number(pub.ArticuloId));
  // Con precios ocultos, la lista se lee solo para saber si la promoción baja el precio
  const listasOcultas = await listasPorDefecto(
    db,
    noClientes
      .filter((n) => n.preciosPublicos === "OCULTOS" && promos.get(n.proveedorTenantId)?.size)
      .map((n) => n.proveedorTenantId),
  );

  /** Lista que se usa para el precio de cada publicación de la página (o `null` si no lleva precio). */
  const listaDe = (pub: { TenantId: bigint; ArticuloId: bigint }): bigint | null => {
    const cliente = clientePorTenant.get(pub.TenantId);
    if (cliente) return cliente.lista ? BigInt(cliente.lista.Id) : null;
    const id = Number(pub.TenantId);
    return listasReferencia.get(id) ?? (promosDe(pub) ? (listasOcultas.get(id) ?? null) : null);
  };
  const depositoDe = (tenantId: bigint): bigint =>
    BigInt(clientePorTenant.get(tenantId)?.depositoId ?? noClientePorTenant.get(tenantId)!.depositoId);

  const consultasPrecio = publicaciones.flatMap((pub) => {
    const lista = listaDe(pub);
    return lista === null ? [] : [{ ArticuloId: pub.ArticuloId, ListaPrecioId: lista }];
  });
  const [precios, stocks, configTienda] = await Promise.all([
    consultasPrecio.length
      ? db.precioLista.findMany({
          where: { OR: consultasPrecio },
          select: { ArticuloId: true, ListaPrecioId: true, PrecioFinal: true },
        })
      : Promise.resolve([]),
    db.articuloStock.findMany({
      where: {
        OR: publicaciones.map((pub) => ({
          ArticuloId: pub.ArticuloId,
          SucursalId: depositoDe(pub.TenantId),
          TenantId: pub.TenantId,
        })),
      },
      select: { ArticuloId: true, SucursalId: true, Stock: true, CantidadReservada: true, CantidadEnCalle: true, StockMinimo: true },
    }),
    db.configuracion.findFirst({
      where: { TenantId: tienda, EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { CondicionIva: { select: { Descripcion: true } } },
    }),
  ]);
  const tiendaEsRI = esResponsableInscripto(configTienda?.CondicionIva?.Descripcion);

  const data: ItemCatalogoGeneral[] = [];
  for (const pub of publicaciones) {
    const lista = listaDe(pub);
    const precioFila =
      lista === null
        ? undefined
        : precios.find((p) => p.ArticuloId === pub.ArticuloId && p.ListaPrecioId === lista);
    const stockFila = stocks.find(
      (s) => s.ArticuloId === pub.ArticuloId && s.SucursalId === depositoDe(pub.TenantId),
    );

    const cliente = clientePorTenant.get(pub.TenantId);
    if (cliente) {
      // R3 del catálogo de clientes: sin precio en su lista, no se muestra
      if (!precioFila) continue;
      data.push({
        relacion: "CLIENTE",
        ...itemDeCliente({
          pub,
          proveedor: cliente,
          precioFila,
          stockFila,
          tiendaEsRI,
          promos: promosDe(pub),
          proximoCambio,
        }),
      });
      continue;
    }

    const proveedor = noClientePorTenant.get(pub.TenantId)!;
    const articulo = pub.Articulo;
    // RANGO: nunca hay cantidad. "Pocas" se muestra como disponible (R3).
    const estado = estadoDeLaFila(pub, stockFila, "RANGO");
    const disponible = estado.tipo !== "SIN_STOCK";
    const precioLista = precioFila ? precioDeFila(precioFila) : null;
    const rebaja =
      precioLista === null
        ? null
        : rebajaDe({ precioLista, cantidadMinima: pub.CantidadMinima, promos: promosDe(pub) });
    const ocultos = proveedor.preciosPublicos === "OCULTOS";
    const categoria = articulo.Rubro.CategoriaMarketplace[0]?.Categoria ?? null;
    data.push({
      relacion: "NO_CLIENTE",
      publicacionId: Number(pub.Id),
      proveedor: { id: proveedor.proveedorTenantId, nombre: proveedor.nombre },
      descripcion: articulo.Descripcion,
      descripcionLarga: texto(pub.DescripcionLarga) ?? texto(articulo.Detalle),
      foto: texto(articulo.Foto),
      marca: articulo.Marca.Descripcion,
      rubro: articulo.Rubro.Descripcion,
      categoria: categoria ? { id: Number(categoria.Id), nombre: categoria.Nombre } : null,
      unidadVenta: { nombre: pub.NombreUnidadVenta, unidades: pub.UnidadesPorBulto },
      ...(precioLista !== null && !ocultos
        ? { precioReferencia: precioLista, ...(rebaja ? { precioPromocion: rebaja.precio } : {}) }
        : { motivoSinReferencia: ocultos ? "OCULTOS" : "NO_CARGADO" }),
      enPromocion: rebaja !== null,
      stock: {
        tipo: disponible ? "DISPONIBLE" : "SIN_STOCK",
        texto: disponible ? "Disponible" : "Sin stock",
      },
    });
  }

  return { data, pagination, filtros: filtrosSalida, zonaDisponible };
}

// ─── Novedad de cambio de precio (SPEC-PREC-001: D10, PD11, C2, C5) ──────────

/** Un artículo que cambia de precio en la lista de la tienda: lista CERRADA de campos. */
export interface ArticuloCambioPrecio {
  publicacionId: number;
  descripcion: string;
  foto: string | null;
  unidadVenta: { nombre: string; unidades: number };
  /** De lista, con IVA, como estaba al cargar el cambio. */
  precioAnterior: number;
  precioNuevo: number;
  sube: boolean;
}

/**
 * Artículos de un cambio de precio que esta tienda ve en el catálogo y que cambian en SU lista,
 * por descripción y paginados en la base. `null` si no es cliente del proveedor.
 */
export async function articulosDeCambioPrecio(
  db: Db,
  params: {
    tiendaTenantId: number | bigint;
    proveedorId: number | bigint;
    cambioId: number | bigint;
    page: number;
    limit: number;
  },
): Promise<{ data: ArticuloCambioPrecio[]; total: number } | null> {
  const proveedor = (await proveedoresVisibles(db, params.tiendaTenantId)).find(
    (p) => p.proveedorTenantId === Number(params.proveedorId),
  );
  if (!proveedor) return null;
  const elegible = comoElegible(proveedor);
  if (!elegible) return { data: [], total: 0 };

  const enSuLista = {
    TenantId: BigInt(elegible.proveedorTenantId),
    CambioId: BigInt(params.cambioId),
    ListaPrecioId: BigInt(elegible.lista.Id),
    // Lo omitido al aplicar no cambió de precio (pendiente = `null`)
    OR: [{ Resultado: null }, { Resultado: { not: "OMITIDO" } }],
    // Con el redondeo puede cambiar solo el margen: para la tienda no es un cambio
    NOT: { PrecioNuevo: { equals: db.cambioPrecioDetalle.fields.PrecioAnterior } },
  } satisfies Prisma.CambioPrecioDetalleWhereInput;
  const where: Prisma.PublicacionArticuloWhereInput = {
    AND: [wherePublicaciones([elegible]), { Articulo: { CambiosPrecio: { some: enSuLista } } }],
  };
  const [total, publicaciones] = await Promise.all([
    db.publicacionArticulo.count({ where }),
    db.publicacionArticulo.findMany({
      where,
      orderBy: [{ Articulo: { Descripcion: "asc" } }, { Id: "asc" }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      select: {
        Id: true,
        NombreUnidadVenta: true,
        UnidadesPorBulto: true,
        Articulo: {
          select: {
            Descripcion: true,
            Foto: true,
            CambiosPrecio: {
              where: enSuLista,
              take: 1,
              select: { PrecioAnterior: true, PrecioNuevo: true },
            },
          },
        },
      },
    }),
  ]);

  const data = publicaciones.flatMap((pub): ArticuloCambioPrecio[] => {
    const [cambio] = pub.Articulo.CambiosPrecio;
    if (!cambio) return [];
    const precioAnterior = redondear2(Number(cambio.PrecioAnterior));
    const precioNuevo = redondear2(Number(cambio.PrecioNuevo));
    return [
      {
        publicacionId: Number(pub.Id),
        descripcion: pub.Articulo.Descripcion,
        foto: texto(pub.Articulo.Foto),
        unidadVenta: { nombre: pub.NombreUnidadVenta, unidades: pub.UnidadesPorBulto },
        precioAnterior,
        precioNuevo,
        sube: precioNuevo > precioAnterior,
      },
    ];
  });
  return { data, total };
}

// ─── Promociones de la tienda (SPEC-PROV-013: D12, R8) ───────────────────────

/** Artículos de muestra de cada promoción. */
const MUESTRA_PROMOCION = 4;

/** Una promoción para la tienda: lista CERRADA, sin audiencia, tope total ni unidades. */
export interface PromocionTienda {
  id: number;
  proveedor: { id: number; nombre: string };
  nombre: string;
  tipo: PromocionVigente["tipo"];
  /** `null` con precio especial. */
  porcentaje: number | null;
  /** Último día, incluido: "AAAA-MM-DD". */
  fechaHasta: string;
  /** Artículos que esta tienda ve y que bajan con esta promoción. */
  cantidadArticulos: number;
  /** Hasta 4, por descripción. */
  articulos: {
    publicacionId: number;
    articuloId: number;
    descripcion: string;
    foto: string | null;
    unidadVenta: { nombre: string; unidades: number };
    /** De lista, con IVA. */
    precio: number;
    precioPromocion: number;
  }[];
}

/**
 * Promociones vigentes de los proveedores de los que la tienda es cliente, primero la que termina
 * antes. Si dos alcanzan el mismo artículo, cuenta en la que se le aplica (D5). Una promoción sin
 * artículos visibles que bajen no sale. Son pocas por tienda: se ordenan y paginan en memoria.
 */
export async function listarPromocionesTienda(
  db: Db,
  params: { tiendaTenantId: number | bigint; page: number; limit: number; ahora?: Date },
): Promise<{ data: PromocionTienda[]; total: number }> {
  const ahora = params.ahora ?? new Date();
  const visibles = (await proveedoresVisibles(db, params.tiendaTenantId, ahora)).filter(
    (p) => comoElegible(p) !== null,
  );
  if (visibles.length === 0) return { data: [], total: 0 };

  const rebajados = await articulosRebajados(
    db,
    visibles.map((p) => ({ proveedorTenantId: p.proveedorTenantId, cliente: comoClientePromociones(p) })),
    ahora,
  );
  const conRebaja = visibles.filter((p) => rebajados.has(p.proveedorTenantId));
  if (conRebaja.length === 0) return { data: [], total: 0 };

  const publicaciones = await db.publicacionArticulo.findMany({
    where: {
      AND: [
        wherePublicaciones(conRebaja.map(comoElegible).filter((e): e is Elegible => e !== null)),
        {
          OR: conRebaja.map((p) => ({
            TenantId: BigInt(p.proveedorTenantId),
            ArticuloId: { in: [...rebajados.get(p.proveedorTenantId)!.keys()].map((id) => BigInt(id)) },
          })),
        },
      ],
    },
    orderBy: [{ Articulo: { Descripcion: "asc" } }, { Id: "asc" }],
    select: {
      Id: true,
      TenantId: true,
      ArticuloId: true,
      NombreUnidadVenta: true,
      UnidadesPorBulto: true,
      Articulo: { select: { Descripcion: true, Foto: true } },
    },
  });

  const proveedores = new Map(conRebaja.map((p) => [p.proveedorTenantId, p]));
  const porPromocion = new Map<number, PromocionTienda>();
  for (const pub of publicaciones) {
    const proveedor = proveedores.get(Number(pub.TenantId));
    const rebaja = rebajados.get(Number(pub.TenantId))?.get(Number(pub.ArticuloId));
    if (!proveedor || !rebaja) continue;
    const { promocion } = rebaja;
    let salida = porPromocion.get(promocion.id);
    if (!salida) {
      salida = {
        id: promocion.id,
        proveedor: { id: proveedor.proveedorTenantId, nombre: proveedor.nombre },
        nombre: promocion.nombre,
        tipo: promocion.tipo,
        porcentaje: numeroONull(promocion.porcentaje),
        fechaHasta: promocion.fechaHasta,
        cantidadArticulos: 0,
        articulos: [],
      };
      porPromocion.set(promocion.id, salida);
    }
    salida.cantidadArticulos += 1;
    if (salida.articulos.length < MUESTRA_PROMOCION) {
      salida.articulos.push({
        publicacionId: Number(pub.Id),
        articuloId: Number(pub.ArticuloId),
        descripcion: pub.Articulo.Descripcion,
        foto: texto(pub.Articulo.Foto),
        unidadVenta: { nombre: pub.NombreUnidadVenta, unidades: pub.UnidadesPorBulto },
        precio: rebaja.precioLista,
        precioPromocion: rebaja.precio,
      });
    }
  }

  const ordenadas = [...porPromocion.values()].sort(
    (a, b) => a.fechaHasta.localeCompare(b.fechaHasta) || a.id - b.id,
  );
  const desde = (params.page - 1) * params.limit;
  return { data: ordenadas.slice(desde, desde + params.limit), total: ordenadas.length };
}
