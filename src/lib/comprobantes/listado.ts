/**
 * Listado general de comprobantes de venta (SPEC-FISC-004 T1, PD2 a PD6): alcance por
 * sucursal, filtros y forma de cada fila. Lo usan el listado, sus contadores y el tablero.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import {
  estadoVisibleDeFila,
  SELECT_FE_ESTADO,
  whereEstadoVisible,
  type ContextoEstadoDb,
} from "@/lib/facturacion/estadoVisibleDb";
import { ESTADOS_VISIBLES_FISCALES, type EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import { fechaDbAString, fechaStringADb, parseFechaDesde, parseFechaHasta } from "@/lib/utils/rangoFechas";
import {
  ESTADO_POR_SLUG,
  TIPOS_LISTADO,
  type FiltrosListado,
  type PagoListado,
} from "@/lib/validations/listadoComprobantes.schema";

type Where = Prisma.ComprobanteWhereInput;

export interface SesionListado {
  tenantId: number;
  usuarioId: number;
  isAdministrador: boolean;
  isSuperAdmin: boolean;
}

export interface AlcanceListado {
  tenantId: bigint;
  sucursales: bigint[];
  /** Los comprobantes viejos sin sucursal, solo ADMINISTRADOR y SUPERADMIN (PD3). */
  incluyeSinSucursal: boolean;
}

/**
 * Sucursales cuyos comprobantes puede ver el usuario, releídas de la base. 403 si ya no
 * tiene `comprobantes:get` (el JWT puede estar viejo).
 */
export async function alcanceComprobantes(
  db: Prisma.TransactionClient,
  sesion: SesionListado,
): Promise<AlcanceListado> {
  const tenantId = BigInt(sesion.tenantId);
  const total = sesion.isAdministrador || sesion.isSuperAdmin;
  const sucursales = (
    await db.sucursal.findMany({
      where: {
        TenantId: tenantId,
        EstaEliminado: false,
        ...(!total && {
          UsuariosSucursales: { some: { UsuarioId: BigInt(sesion.usuarioId), TenantId: tenantId } },
        }),
      },
      select: { Id: true },
    })
  ).map((s) => s.Id);

  if (sucursales.length > 0) {
    // Los permisos son del usuario, no de la sucursal: alcanza con releerlos sobre una
    const autorizacion = await resolverAutorizacionFiscal(db, {
      tenantId,
      usuarioId: sesion.usuarioId,
      sucursalId: sucursales[0],
    });
    if (!autorizacion.consultarComprobantes) {
      throw createError.forbidden("No tenés permiso para consultar comprobantes");
    }
  }
  return { tenantId, sucursales, incluyeSinSucursal: total };
}

/** Comprobantes de venta vigentes que el usuario puede ver, sin otros filtros. */
export function whereAlcance(alcance: AlcanceListado, sucursalId?: bigint): Where {
  if (sucursalId != null && !alcance.sucursales.includes(sucursalId)) {
    throw createError.forbidden("No tenés acceso a esa sucursal");
  }
  const sucursal: Where =
    sucursalId != null
      ? { SucursalId: sucursalId }
      : alcance.incluyeSinSucursal
        ? { OR: [{ SucursalId: { in: alcance.sucursales } }, { SucursalId: null }] }
        : { SucursalId: { in: alcance.sucursales } };
  return {
    TenantId: alcance.tenantId,
    EstaEliminado: false,
    TipoComprobante: { in: TIPOS_LISTADO },
    AND: [sucursal],
  };
}

/* ------------------------------ Búsqueda ------------------------------ */

const MAX_INT = 2_147_483_647;

/** El cliente de un comprobante cuelga de su tipo; una nota o devolución, del original. */
function whereCliente(persona: Prisma.PersonaWhereInput): Where[] {
  const directo = { is: { Persona_Cliente: { is: { Persona: { is: persona } } } } };
  return [
    { Comprobante_Factura: directo },
    { Comprobante_CuentaCorriente: directo },
    { Comprobante_Presupuesto: directo },
    { Comprobante_Remito: directo },
    {
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        is: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            is: { Comprobante_Factura: directo },
          },
        },
      },
    },
    { Comprobante_NotaDebito: { is: { FacturaAsociada: { is: { Comprobante_Factura: directo } } } } },
    {
      Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
        is: {
          Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
            is: { OR: [{ Comprobante_Presupuesto: directo }, { Comprobante_Remito: directo }] },
          },
        },
      },
    },
  ];
}

/** Número interno o fiscal ("0004-00000101"), cliente, CUIT o DNI, y CAE. */
export function whereBusqueda(q: string): Where {
  const texto = q.trim();
  const fiscal = /^(\d{1,5})-(\d{1,8})$/.exec(texto);
  if (fiscal) {
    return {
      FacturaElectronica: { is: { PuntoVenta: Number(fiscal[1]), CbteNumero: Number(fiscal[2]) } },
    };
  }

  // Un CUIT se puede escribir con guiones o puntos
  const digitos = texto.replace(/[\s.-]/g, "");
  if (/^\d+$/.test(digitos)) {
    const numero = Number(digitos);
    return {
      OR: [
        ...(numero <= MAX_INT
          ? [{ Numero: numero }, { FacturaElectronica: { is: { CbteNumero: numero } } }]
          : []),
        { FacturaElectronica: { is: { CAE: { startsWith: digitos } } } },
        ...whereCliente({ Dni: { startsWith: digitos } }),
      ],
    };
  }

  // "Perez Juan" y "Juan Perez": cada palabra en el nombre o en el apellido
  const palabras = texto.split(/\s+/).filter(Boolean);
  return {
    OR: whereCliente({
      AND: palabras.map((p) => ({
        OR: [
          { Nombre: { contains: p, mode: "insensitive" as const } },
          { Apellido: { contains: p, mode: "insensitive" as const } },
        ],
      })),
    }),
  };
}

/* ------------------------------ Pago ------------------------------ */

/** Una NC o devolución no se cobra: devuelve. Un remito de entrega no es una venta. */
const TIPOS_CON_PAGO: number[] = TIPOS_LISTADO.filter(
  (t) =>
    t !== TIPO_COMPROBANTE_VENTA.NOTA_CREDITO &&
    t !== TIPO_COMPROBANTE_VENTA.DEVOLUCION &&
    t !== TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA,
);

const PENDIENTE_DE_COBRO: Where = { Comprobante_Factura: { is: { Estado: ESTADO_FACTURA.PENDIENTE } } };
const SIN_PENDIENTE: Where = {
  OR: [
    { Comprobante_Factura: { is: null } },
    { Comprobante_Factura: { is: { Estado: { not: ESTADO_FACTURA.PENDIENTE } } } },
  ],
};
const CTA_CTE = { EstaEliminado: false, TipoPago: TIPO_PAGO.CUENTA_CORRIENTE };

export function wherePago(pago: PagoListado): Where {
  const conPago: Where = { TipoComprobante: { in: TIPOS_CON_PAGO } };
  switch (pago) {
    case "pendiente":
      return { AND: [conPago, PENDIENTE_DE_COBRO] };
    case "cuenta-corriente":
      return { AND: [conPago, SIN_PENDIENTE, { FormaPago: { some: CTA_CTE } }] };
    case "cobrado":
      return {
        AND: [
          conPago,
          SIN_PENDIENTE,
          { FormaPago: { some: { EstaEliminado: false } } },
          { FormaPago: { none: CTA_CTE } },
        ],
      };
  }
}

/** Lo mismo que `wherePago`, sobre una fila leída. `null` = no corresponde ("—"). */
export function pagoDeFila(fila: {
  TipoComprobante: number;
  Comprobante_Factura: { Estado: number } | null;
  FormaPago: { TipoPago: number }[];
}): PagoListado | null {
  if (!TIPOS_CON_PAGO.includes(fila.TipoComprobante)) return null;
  if (fila.Comprobante_Factura?.Estado === ESTADO_FACTURA.PENDIENTE) return "pendiente";
  if (fila.FormaPago.length === 0) return null;
  return fila.FormaPago.some((p) => p.TipoPago === TIPO_PAGO.CUENTA_CORRIENTE)
    ? "cuenta-corriente"
    : "cobrado";
}

/* ------------------------------ Filtros ------------------------------ */

const rango = (desde?: string, hasta?: string) => ({
  ...(desde && { gte: parseFechaDesde(desde) }),
  ...(hasta && { lte: parseFechaHasta(hasta) }),
});

/** Todos los filtros. Con `sinEstado`, ignora el estado fiscal (para los contadores). */
export function whereListado(
  alcance: AlcanceListado,
  filtros: FiltrosListado,
  ctx: ContextoEstadoDb,
  { sinEstado = false } = {},
): Where {
  const base = whereAlcance(alcance, filtros.sucursalId);
  const extra: Where[] = [];

  if (filtros.q) extra.push(whereBusqueda(filtros.q));
  if (filtros.tipo) extra.push({ TipoComprobante: filtros.tipo });
  if (filtros.pago) extra.push(wherePago(filtros.pago));
  if (filtros.usuarioId) extra.push({ UsuarioId: filtros.usuarioId });
  if (filtros.cajaId) {
    extra.push({ Movimiento: { some: { CajaId: filtros.cajaId, EstaEliminado: false } } });
  }
  if (filtros.fechaDesde || filtros.fechaHasta) {
    extra.push({ Fecha: rango(filtros.fechaDesde, filtros.fechaHasta) });
  }
  if (filtros.cobroDesde || filtros.cobroHasta) {
    extra.push({
      Movimiento: {
        some: { EstaEliminado: false, Fecha: rango(filtros.cobroDesde, filtros.cobroHasta) },
      },
    });
  }
  if (filtros.fiscalDesde || filtros.fiscalHasta) {
    // Columna de día (sin hora): se compara con el día, no con el instante
    extra.push({
      FacturaElectronica: {
        is: {
          CbteFch: {
            ...(filtros.fiscalDesde && { gte: fechaStringADb(filtros.fiscalDesde) }),
            ...(filtros.fiscalHasta && { lte: fechaStringADb(filtros.fiscalHasta) }),
          },
        },
      },
    });
  }
  if (filtros.estado && !sinEstado) {
    extra.push(whereEstadoVisible(ESTADO_POR_SLUG[filtros.estado], ctx));
  }

  return { ...base, AND: [...(base.AND as Where[]), ...extra] };
}

/** El `Id` desempata: sin él, dos comprobantes iguales podrían repetirse entre páginas. */
export function ordenListado(
  filtros: Pick<FiltrosListado, "sortBy" | "sortOrder">,
): Prisma.ComprobanteOrderByWithRelationInput[] {
  const campo = { fecha: "Fecha", numero: "Numero", total: "Total" }[filtros.sortBy];
  return [{ [campo]: filtros.sortOrder }, { Id: filtros.sortOrder }];
}

/* ------------------------------ Filas ------------------------------ */

const CLIENTE = {
  select: {
    Persona_Cliente: { select: { Persona: { select: { Id: true, Nombre: true, Apellido: true } } } },
  },
} as const;

/** Nunca trae XML, payloads ni datos del certificado. */
export const SELECT_LISTADO = {
  Id: true,
  Fecha: true,
  Numero: true,
  Total: true,
  TipoComprobante: true,
  SucursalId: true,
  Sucursal: { select: { Nombre: true } },
  Usuario: { select: { Nombre: true } },
  FormaPago: { where: { EstaEliminado: false }, select: { TipoPago: true } },
  FacturaElectronica: {
    select: { ...SELECT_FE_ESTADO, PuntoVenta: true, CbteFch: true, Observaciones: true },
  },
  Comprobante_Factura: { select: { Estado: true, ...CLIENTE.select } },
  Comprobante_CuentaCorriente: CLIENTE,
  Comprobante_Presupuesto: CLIENTE,
  Comprobante_Remito: CLIENTE,
  Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
    select: {
      Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
        select: { Comprobante_Factura: CLIENTE },
      },
    },
  },
  Comprobante_NotaDebito: { select: { FacturaAsociada: { select: { Comprobante_Factura: CLIENTE } } } },
  Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
    select: {
      Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
        select: { Comprobante_Presupuesto: CLIENTE, Comprobante_Remito: CLIENTE },
      },
    },
  },
} satisfies Prisma.ComprobanteSelect;

export type FilaListadoDb = Prisma.ComprobanteGetPayload<{ select: typeof SELECT_LISTADO }>;

export function filaDeListado(c: FilaListadoDb, ctx: ContextoEstadoDb) {
  const origenDevolucion =
    c.Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante
      ?.Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante;
  const persona = (
    c.Comprobante_Factura ??
    c.Comprobante_CuentaCorriente ??
    c.Comprobante_Presupuesto ??
    c.Comprobante_Remito ??
    c.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
      ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante.Comprobante_Factura ??
    c.Comprobante_NotaDebito?.FacturaAsociada.Comprobante_Factura ??
    origenDevolucion?.Comprobante_Presupuesto ??
    origenDevolucion?.Comprobante_Remito
  )?.Persona_Cliente.Persona;
  const fe = c.FacturaElectronica;
  const estadoVisible = estadoVisibleDeFila(c, ctx);

  return {
    Id: Number(c.Id),
    fecha: c.Fecha.toISOString(),
    numero: c.Numero,
    tipoComprobante: c.TipoComprobante,
    total: Number(c.Total),
    sucursal: c.Sucursal?.Nombre ?? null,
    usuario: c.Usuario.Nombre,
    cliente: persona
      ? { id: Number(persona.Id), nombre: `${persona.Nombre} ${persona.Apellido}`.trim() }
      : null,
    pago: pagoDeFila(c),
    estadoVisible,
    puntoVenta: fe?.PuntoVenta ?? null,
    cbteNumero: fe?.CbteNumero ?? null,
    fechaFiscal: fe?.CbteFch ? fechaDbAString(fe.CbteFch) : null,
    /** Por qué la rechazó ARCA; en los demás estados no se manda. */
    motivoRechazo: estadoVisible === "Rechazada" ? (fe?.Observaciones ?? null) : null,
  };
}

export type FilaListado = ReturnType<typeof filaDeListado>;

/* ------------------------------ Consultas ------------------------------ */

type DbListado = Pick<Prisma.TransactionClient, "comprobante">;

export async function consultarListado(
  db: DbListado,
  alcance: AlcanceListado,
  filtros: FiltrosListado,
  ctx: ContextoEstadoDb,
): Promise<{ data: FilaListado[]; total: number }> {
  const where = whereListado(alcance, filtros, ctx);
  const [filas, total] = await Promise.all([
    db.comprobante.findMany({
      where,
      select: SELECT_LISTADO,
      orderBy: ordenListado(filtros),
      skip: (filtros.page - 1) * filtros.limit,
      take: filtros.limit,
    }),
    db.comprobante.count({ where }),
  ]);
  return { data: filas.map((f) => filaDeListado(f, ctx)), total };
}

/** Cuántos comprobantes hay en cada estado visible, dentro de `where`. */
export async function contarPorEstado(
  db: DbListado,
  where: Where,
  ctx: ContextoEstadoDb,
): Promise<Record<EstadoVisibleFiscal, number>> {
  const pares = await Promise.all(
    ESTADOS_VISIBLES_FISCALES.map(
      async (estado) =>
        [
          estado,
          await db.comprobante.count({ where: { AND: [where, whereEstadoVisible(estado, ctx)] } }),
        ] as const,
    ),
  );
  return Object.fromEntries(pares) as Record<EstadoVisibleFiscal, number>;
}
