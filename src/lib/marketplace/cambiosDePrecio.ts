/**
 * Cambios de precio programados que ve una tienda cliente (SPEC-PREC-001: PD10, D11, C2).
 *
 * Es el único lector para el catálogo y el carrito. Lee solo renglones de la lista efectiva de la
 * tienda: los que no tienen lista son el costo y nunca se piden. No expone la regla, los
 * porcentajes, la descripción interna ni quién lo cargó.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { fechaDbAString } from "@/lib/utils/rangoFechas";
import { redondear2 } from "./importes";

/** Cliente de Prisma (o de una transacción) con solo lo que lee este módulo. */
export type DbCambiosDePrecio = Pick<Prisma.TransactionClient, "cambioPrecioDetalle">;

type IdBase = number | bigint;

/** "Sube el 07/12 a $10.800": siempre sobre el precio de lista. */
export interface CambioPrecioItem {
  /** Desde qué día rige: "AAAA-MM-DD". */
  fecha: string;
  /** Precio de lista nuevo de la unidad de venta, con IVA. */
  precio: number;
  /** `false` = baja. */
  sube: boolean;
}

/** Próximo cambio del artículo que modifica su precio de lista de hoy, o `null`. */
export type ProximoCambio = (articuloId: IdBase, precioHoy: number | null) => CambioPrecioItem | null;

/**
 * Lee en UNA consulta los cambios programados de los artículos de una página, cada proveedor con
 * la lista que le toca a la tienda. No necesita los precios de hoy, así que se puede pedir a la
 * vez que ellos: se comparan al usar la función que devuelve.
 */
export async function cambiosDeClientes(
  db: DbCambiosDePrecio,
  consultas: readonly {
    proveedorTenantId: IdBase;
    /** Lista efectiva del cliente; `null` = no hay nada que mostrar. */
    listaId: IdBase | null;
    articuloIds: readonly IdBase[];
  }[],
): Promise<ProximoCambio> {
  const OR = consultas.flatMap(({ proveedorTenantId, listaId, articuloIds }) => {
    if (listaId === null || articuloIds.length === 0) return [];
    const TenantId = BigInt(proveedorTenantId);
    return [
      {
        TenantId,
        ListaPrecioId: BigInt(listaId),
        ArticuloId: { in: [...new Set(articuloIds.map((id) => BigInt(id)))] },
        Cambio: { TenantId, Estado: "PROGRAMADO" as const },
      },
    ];
  });
  if (OR.length === 0) return () => null;

  const filas = await db.cambioPrecioDetalle.findMany({
    // Lo ya aplicado de un cambio a medio aplicar no es un cambio por venir
    where: { AplicadoEn: null, OR },
    orderBy: [{ Cambio: { VigenteDesde: "asc" } }, { Cambio: { Numero: "asc" } }, { Id: "asc" }],
    select: { ArticuloId: true, PrecioNuevo: true, Cambio: { select: { VigenteDesde: true } } },
  });
  // Por fecha vale solo el de mayor número (D8): vienen en orden, así que el último pisa al anterior
  const porArticulo = new Map<number, Map<string, number>>();
  for (const fila of filas) {
    const id = Number(fila.ArticuloId);
    const cambios = porArticulo.get(id) ?? new Map<string, number>();
    cambios.set(fechaDbAString(fila.Cambio.VigenteDesde), redondear2(Number(fila.PrecioNuevo)));
    porArticulo.set(id, cambios);
  }

  return (articuloId, precioHoy) => {
    if (precioHoy === null) return null;
    const hoy = redondear2(precioHoy);
    for (const [fecha, precio] of porArticulo.get(Number(articuloId)) ?? []) {
      if (precio !== hoy) return { fecha, precio, sube: precio > hoy };
    }
    return null;
  };
}
