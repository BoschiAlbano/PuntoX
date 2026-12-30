/**
 * Base falsa para los tests de pedidos B2B (SPEC-PROV-005, T05): un cliente de Prisma
 * con solo lo que leen `carrito.ts` y `crearPedido.ts`, armado a partir de un escenario.
 * Cada método es un `vi.fn()` para poder mirar con qué filtros se llamó.
 */
import { vi } from "vitest";
import type { DbPedidos } from "@/lib/pedidos/crearPedido";

export interface ArticuloFalso {
  Id: number;
  Codigo?: number;
  CodigoBarra?: string;
  CodigoBarraGenerado?: boolean;
  Descripcion?: string;
  DescuentaStock?: boolean;
  Foto?: string | null;
  Publicacion?: {
    EstaEliminado?: boolean;
    Visibilidad?: "SOLO_CLIENTES" | "PUBLICA" | "PAUSADA";
    NombreUnidadVenta?: string;
    UnidadesPorBulto?: number;
    CantidadMinima?: number;
    MultiploVenta?: number;
    MostrarStock?: "EXACTO" | "RANGO";
    PermitePedirSinStock?: boolean;
  } | null;
}

export interface Escenario {
  /** `null`: no hay vínculo. */
  vinculo?: Record<string, unknown> | null;
  perfil?: Record<string, unknown> | null;
  cliente?: Record<string, unknown> | null;
  listas?: Array<Record<string, unknown>>;
  articulos?: ArticuloFalso[];
  /** Precio por id de artículo en la lista del cliente. */
  precios?: Record<number, number>;
  /** `null`: la sucursal de entrega no es de la tienda. */
  sucursal?: Record<string, unknown> | null;
  /** Suma de los pedidos PENDIENTE a cuenta corriente. */
  enCurso?: number;
  /** Zonas de reparto activas del proveedor (SPEC-PROV-007); sin ellas, no hay fecha (R6). */
  zonas?: ZonaFalsa[];
  /** Configuración de reparto del perfil; sin ella, sin corte y 1 día de preparación. */
  reparto?: { HorarioCorte?: string | null; DiasPreparacion?: number; DiasEntregaFueraZona?: number | null } | null;
  /** Fechas sin reparto del proveedor, como las devuelve una columna `@db.Date`. */
  fechasSinReparto?: Date[];
  /** Localidad del cliente en el proveedor (`Persona.LocalidadId`). */
  localidadCliente?: bigint | null;
  /** Promociones vigentes del proveedor (SPEC-PROV-013). */
  promociones?: PromocionFalsa[];
  /** Promociones por cantidad ("llevando 6, 10 %"). */
  promosCantidad?: { Id: number; ArticuloId: number; Cantidad: string; DescuentoPorcentaje: string }[];
}

export interface PromocionFalsa {
  Id: number;
  Nombre?: string;
  /** Con `PORCENTAJE`; si no viene, 20. */
  Porcentaje?: string;
  Audiencia?: string;
  AudienciaRefIds?: bigint[];
  TopeUnidadesPorPedido?: string | null;
  TopeUnidadesTotal?: string | null;
  UnidadesUsadas?: string;
  /** Por defecto, el artículo 10. */
  articulos?: number[];
}

export interface ZonaFalsa {
  Id: bigint;
  Nombre: string;
  /** 1 = lunes … 7 = domingo */
  DiasReparto: number[];
  LocalidadIds: bigint[];
}

const FUTURO = new Date("2030-01-01T00:00:00Z");

/** Vínculo APROBADO de la tienda 3 con el proveedor 7 (cliente 9). */
export const VINCULO_APROBADO = {
  Id: 1n,
  Estado: "APROBADO",
  PersonaClienteId: 9n,
  SucursalEntregaId: 4n,
  TiendaTenantId: 3n,
  ProveedorTenant: {
    Nombre: "Distribuidora Norte SA",
    EstaActivo: true,
    EstaEliminado: false,
    FechaVencimiento: FUTURO,
  },
};

export const PERFIL_BASE = {
  DepositoPedidosId: 2n,
  MontoMinimoPedido: "0",
  AceptaContraEntrega: true,
  AceptaAnticipado: false,
  DiasToleranciaDeudaVencida: 0,
  RevisarTodosLosPedidos: false,
  PermiteRetiro: false,
  DiasVigenciaReserva: 3,
};

export const CLIENTE_BASE = {
  ActivarCtaCte: true,
  TieneLimiteCompra: false,
  MontoMaximoCtaCte: "0",
  ListaPrecio: { Id: 1n, Nombre: "General", PorDefecto: true, EstaEliminado: false },
  Persona: { Nombre: "Almacén Don Pepe", Apellido: "-" },
};

const LISTA_BASE = { Id: 1n, Nombre: "General", PorDefecto: true, EstaEliminado: false };

/** Coca-Cola (artículo 10): publicada de a cajas de 6, mínimo 1, múltiplo 1. */
export function articulo(id: number, cambios: Partial<ArticuloFalso> = {}): ArticuloFalso {
  return {
    Id: id,
    Codigo: id * 100,
    CodigoBarra: `779${id}`,
    CodigoBarraGenerado: false,
    Descripcion: id === 10 ? "Coca-Cola" : `Artículo ${id}`,
    DescuentaStock: true,
    Foto: null,
    Publicacion: {
      EstaEliminado: false,
      Visibilidad: "SOLO_CLIENTES",
      NombreUnidadVenta: "Caja",
      UnidadesPorBulto: 6,
      CantidadMinima: 1,
      MultiploVenta: 1,
      MostrarStock: "EXACTO",
      PermitePedirSinStock: false,
    },
    ...cambios,
  };
}

export function crearDbFalsa(e: Escenario = {}) {
  const articulos = e.articulos ?? [articulo(10)];
  const precios = e.precios ?? Object.fromEntries(articulos.map((a) => [a.Id, 10_000]));

  const db = {
    vinculoComercial: {
      findFirst: vi.fn().mockResolvedValue(e.vinculo === undefined ? VINCULO_APROBADO : e.vinculo),
    },
    perfilProveedor: {
      findFirst: vi.fn().mockResolvedValue(e.perfil === undefined ? PERFIL_BASE : e.perfil),
      // Lo que lee la fecha de entrega (SPEC-PROV-007)
      findUnique: vi.fn().mockResolvedValue(
        e.reparto === null
          ? null
          : { HorarioCorte: null, DiasPreparacion: 1, DiasEntregaFueraZona: null, ...e.reparto },
      ),
    },
    promocionProveedor: {
      findMany: vi.fn().mockResolvedValue(
        (e.promociones ?? []).map(({ articulos: ids = [10], ...p }) => ({
          TenantId: 7n,
          Nombre: "Semana de la galletita",
          Tipo: "PORCENTAJE",
          Porcentaje: "20",
          FechaDesde: new Date("2020-01-01T00:00:00Z"),
          FechaHasta: new Date("2099-12-31T00:00:00Z"),
          Audiencia: "CLIENTES",
          AudienciaRefIds: [],
          TopeUnidadesPorPedido: null,
          TopeUnidadesTotal: null,
          UnidadesUsadas: "0",
          EstaActiva: true,
          ...p,
          Id: BigInt(p.Id),
          Articulos: ids.map((id) => ({
            TenantId: 7n,
            ArticuloId: BigInt(id),
            PrecioEspecial: null,
            Articulo: { TenantId: 7n },
          })),
        })),
      ),
    },
    promocionCantidad: {
      findMany: vi.fn().mockResolvedValue(
        (e.promosCantidad ?? []).map((p) => ({
          ...p,
          Id: BigInt(p.Id),
          TenantId: 7n,
          ArticuloId: BigInt(p.ArticuloId),
          Articulo: { TenantId: 7n },
        })),
      ),
    },
    cambioPrecioDetalle: { findMany: vi.fn().mockResolvedValue([]) },
    zonaRepartoLocalidad: { findMany: vi.fn().mockResolvedValue([]) },
    persona: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue({
        LocalidadId: e.localidadCliente === undefined ? 100n : e.localidadCliente,
      }),
    },
    zonaReparto: {
      findMany: vi.fn().mockResolvedValue(
        (e.zonas ?? []).map((z) => ({
          Id: z.Id,
          Nombre: z.Nombre,
          DiasReparto: z.DiasReparto,
          Localidades: z.LocalidadIds.map((LocalidadId) => ({ LocalidadId })),
        })),
      ),
    },
    fechaSinReparto: {
      findMany: vi.fn().mockResolvedValue((e.fechasSinReparto ?? []).map((Fecha) => ({ Fecha }))),
    },
    persona_Cliente: {
      findFirst: vi.fn().mockResolvedValue(e.cliente === undefined ? CLIENTE_BASE : e.cliente),
    },
    listaPrecio: { findMany: vi.fn().mockResolvedValue(e.listas ?? [LISTA_BASE]) },
    precioLista: {
      findMany: vi.fn().mockImplementation(async ({ where }: { where: { ArticuloId: { in: bigint[] } } }) =>
        where.ArticuloId.in
          .filter((id) => precios[Number(id)] !== undefined)
          .map((id) => ({ ArticuloId: id, PrecioFinal: String(precios[Number(id)]) })),
      ),
    },
    articulo: {
      findMany: vi.fn().mockImplementation(async ({ where }: { where: { Id: { in: bigint[] } } }) =>
        articulos
          .filter((a) => where.Id.in.includes(BigInt(a.Id)))
          .map((a) => ({
            ...a,
            Id: BigInt(a.Id),
            Publicacion:
              a.Publicacion === null
                ? null
                : {
                    EstaEliminado: false,
                    Visibilidad: "SOLO_CLIENTES",
                    NombreUnidadVenta: "Caja",
                    UnidadesPorBulto: 6,
                    CantidadMinima: 1,
                    MultiploVenta: 1,
                    MostrarStock: "EXACTO",
                    PermitePedirSinStock: false,
                    ...a.Publicacion,
                  },
          })),
      ),
    },
    articuloStock: { findMany: vi.fn().mockResolvedValue([]) },
    sucursal: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi
        .fn()
        .mockResolvedValue(e.sucursal === undefined ? { Id: 4n, Nombre: "Casa Central", Direccion: "Calle 1" } : e.sucursal),
    },
    comprobante: {},
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    pedidoB2B: {
      aggregate: vi.fn().mockResolvedValue({ _sum: { Total: e.enCurso ?? null } }),
      count: vi.fn().mockResolvedValue(1),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    pedidoB2BEvento: { create: vi.fn().mockResolvedValue({}) },
    comprobante_CuentaCorriente: { findMany: vi.fn().mockResolvedValue([]) },
    detallePedidoB2B: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ UltimoNumeroPedido: 123 }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  return db as typeof db & DbPedidos;
}
