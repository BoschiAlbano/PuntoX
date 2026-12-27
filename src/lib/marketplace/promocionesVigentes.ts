/**
 * Qué promociones del proveedor le tocan a un cliente (SPEC-PROV-013: D2, PD4, PQ3, R4, R8).
 *
 * Es el único lector de promociones para la tienda: lo usan el catálogo, el carrito y el
 * pedido, y el precio lo calcula `calcularTramos()` (`promociones.ts`). La regla de audiencia es
 * la de los comunicados (`clienteEnAudiencia`). La salida nunca dice a quién apunta la promoción;
 * `unidadesRestantes` es solo para el cálculo y no se le muestra a la tienda.
 */
import type { AudienciaComunicado, Prisma } from "../../../prisma/generated/prisma";
import {
  clienteEnAudiencia,
  localidadDeCliente,
  whereLocalidadesDeZonas,
  type ClienteDeAudiencia,
} from "@/lib/comunicados/audiencia";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { fechaArgentina, fechaDbAString, fechaStringADb } from "@/lib/utils/rangoFechas";
import { estaVigente, type PromoCantidadAplicable, type PromocionAplicable } from "./promociones";

/** Cliente de Prisma (o de una transacción) con solo lo que lee este módulo. */
export type DbPromocionesVigentes = Pick<
  Prisma.TransactionClient,
  "promocionProveedor" | "promocionCantidad" | "zonaRepartoLocalidad" | "persona" | "sucursal"
>;

type IdBase = number | bigint;

/** Cliente del proveedor, con la lista ya resuelta (`resolverListaCliente`). */
export interface ClientePromociones {
  personaClienteId: IdBase | null;
  /** Lista efectiva; `null` si el proveedor no tiene listas. */
  listaId: IdBase | null;
  /** `SucursalEntregaId` del VÍNCULO, no la elegida en el carrito. `null` sin PuntoX. */
  sucursalVinculoId: IdBase | null;
}

/** Promoción vigente para un artículo, lista para `calcularTramos()` y para mostrar. */
export interface PromocionVigente extends PromocionAplicable {
  nombre: string;
  /** Último día, incluido: "AAAA-MM-DD" en hora Argentina. */
  fechaHasta: string;
}

export interface PromocionesDeArticulo {
  promociones: PromocionVigente[];
  promosCantidad: PromoCantidadAplicable[];
}

/** Por id de artículo. */
export type PromocionesPorArticulo = Map<number, PromocionesDeArticulo>;

/** Las que puede tener una promoción (D2). */
const AUDIENCIAS = ["CLIENTES", "LOCALIDADES", "ZONAS", "LISTA_PRECIO"] as const satisfies
  readonly AudienciaComunicado[];
type AudienciaPromocion = (typeof AUDIENCIAS)[number];

const numeroONull = (valor: unknown): number | null => (valor === null ? null : Number(valor));
const idONull = (id: IdBase | null): bigint | null => (id === null ? null : BigInt(id));

/** Promociones en fecha, activas y con unidades, de varios proveedores en una consulta. */
async function leerVigentes(
  db: DbPromocionesVigentes,
  p: { clientesDe: bigint[]; noClientesDe: bigint[]; articuloIds: bigint[] | null; ahora: Date },
) {
  const hoy = fechaStringADb(fechaArgentina(p.ahora));
  const tenantIds = [...p.clientesDe, ...p.noClientesDe];
  const whereArticulo = {
    TenantId: { in: tenantIds },
    Articulo: { TenantId: { in: tenantIds }, EstaEliminado: false },
    ...(p.articuloIds ? { ArticuloId: { in: p.articuloIds } } : {}),
  } satisfies Prisma.PromocionProveedorArticuloWhereInput;

  const filas = await db.promocionProveedor.findMany({
    where: {
      EstaEliminado: false,
      EstaActiva: true,
      FechaDesde: { lte: hoy },
      FechaHasta: { gte: hoy },
      OR: [
        { TenantId: { in: p.clientesDe }, Audiencia: { in: [...AUDIENCIAS] } },
        // PQ3: quien no es cliente ve solo las de todos los clientes
        { TenantId: { in: p.noClientesDe }, Audiencia: "CLIENTES" },
      ],
      Articulos: { some: whereArticulo },
    },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      TenantId: true,
      Nombre: true,
      Tipo: true,
      Porcentaje: true,
      FechaDesde: true,
      FechaHasta: true,
      Audiencia: true,
      AudienciaRefIds: true,
      TopeUnidadesPorPedido: true,
      TopeUnidadesTotal: true,
      UnidadesUsadas: true,
      EstaActiva: true,
      Articulos: {
        where: whereArticulo,
        select: {
          TenantId: true,
          ArticuloId: true,
          PrecioEspecial: true,
          Articulo: { select: { TenantId: true } },
        },
      },
    },
  });
  // El tope agotado se controla acá: compara dos columnas
  return filas.filter((f) =>
    estaVigente(
      {
        fechaDesde: f.FechaDesde,
        fechaHasta: f.FechaHasta,
        estaActiva: f.EstaActiva,
        topeUnidadesTotal: f.TopeUnidadesTotal,
        unidadesUsadas: f.UnidadesUsadas,
      },
      p.ahora,
    ),
  );
}

type FilaPromocion = Awaited<ReturnType<typeof leerVigentes>>[number];

/** Localidad y lista de cada cliente, por proveedor. */
async function datosDeClientes(
  db: DbPromocionesVigentes,
  clientes: ReadonlyMap<bigint, ClientePromociones>,
  /** Proveedores con promociones por zona o localidad: solo ahí se lee la localidad. */
  conLocalidad: ReadonlySet<bigint>,
): Promise<Map<bigint, ClienteDeAudiencia>> {
  const conDatos = [...clientes].filter(([tenantId]) => conLocalidad.has(tenantId));
  const sucursalIds = conDatos.flatMap(([, c]) => idONull(c.sucursalVinculoId) ?? []);
  const personaIds = conDatos.flatMap(([, c]) => idONull(c.personaClienteId) ?? []);
  const [sucursales, personas] = await Promise.all([
    // La sucursal es de la tienda: se lee solo por el id que ya trae el vínculo
    sucursalIds.length
      ? db.sucursal.findMany({
          where: { Id: { in: sucursalIds } },
          select: { Id: true, LocalidadId: true },
        })
      : [],
    personaIds.length
      ? db.persona.findMany({
          where: { Id: { in: personaIds }, TenantId: { in: conDatos.map(([t]) => t) } },
          select: { Id: true, TenantId: true, LocalidadId: true },
        })
      : [],
  ]);

  return new Map(
    [...clientes].map(([tenantId, c]) => {
      const sucursalId = idONull(c.sucursalVinculoId);
      const personaId = idONull(c.personaClienteId);
      return [
        tenantId,
        {
          listaId: idONull(c.listaId),
          localidadId: localidadDeCliente({
            sucursal: sucursales.find((s) => s.Id === sucursalId)?.LocalidadId,
            persona: personas.find((x) => x.Id === personaId && x.TenantId === tenantId)?.LocalidadId,
          }),
        },
      ];
    }),
  );
}

/** Zonas activas con sus localidades, de todos los proveedores en una consulta. */
async function leerZonas(db: DbPromocionesVigentes, promos: readonly FilaPromocion[]) {
  const porTenant = new Map<bigint, Set<bigint>>();
  for (const promo of promos) {
    if (promo.Audiencia !== "ZONAS" || promo.AudienciaRefIds.length === 0) continue;
    const zonas = porTenant.get(promo.TenantId) ?? new Set<bigint>();
    promo.AudienciaRefIds.forEach((id) => zonas.add(id));
    porTenant.set(promo.TenantId, zonas);
  }
  if (porTenant.size === 0) return [];
  return db.zonaRepartoLocalidad.findMany({
    where: { OR: [...porTenant].map(([t, zonas]) => whereLocalidadesDeZonas(t, zonas)) },
    select: { TenantId: true, ZonaId: true, LocalidadId: true },
  });
}

function comoVigente(promo: FilaPromocion, precioEspecial: unknown): PromocionVigente {
  return {
    id: Number(promo.Id),
    nombre: promo.Nombre,
    fechaHasta: fechaDbAString(promo.FechaHasta),
    tipo: promo.Tipo,
    porcentaje: numeroONull(promo.Porcentaje),
    precioEspecial: numeroONull(precioEspecial),
    topePorPedido: numeroONull(promo.TopeUnidadesPorPedido),
    unidadesRestantes:
      promo.TopeUnidadesTotal === null
        ? null
        : redondearCantidad(Number(promo.TopeUnidadesTotal) - Number(promo.UnidadesUsadas)),
  };
}

/**
 * Promociones de varios proveedores a la vez, para el catálogo (PD10). La cantidad de consultas
 * no depende de cuántos proveedores haya.
 *
 * - `cliente: null` = la tienda no es cliente: solo las de todos los clientes y sin
 *   promociones por cantidad (PQ3).
 * - Sin `articuloIds`: todas las vigentes que le tocan ("En promoción" y la página de
 *   promociones), sin las promociones por cantidad.
 *
 * Cada proveedor pedido está en el resultado; un artículo sin promociones no aparece.
 */
export async function promocionesPorProveedor(
  db: DbPromocionesVigentes,
  p: {
    proveedores: readonly { proveedorTenantId: IdBase; cliente: ClientePromociones | null }[];
    articuloIds?: readonly IdBase[];
    ahora?: Date;
  },
): Promise<Map<number, PromocionesPorArticulo>> {
  const ahora = p.ahora ?? new Date();
  const resultado = new Map<number, PromocionesPorArticulo>();
  const clientes = new Map<bigint, ClientePromociones>();
  const noClientesDe: bigint[] = [];
  for (const { proveedorTenantId, cliente } of p.proveedores) {
    resultado.set(Number(proveedorTenantId), new Map());
    if (cliente) clientes.set(BigInt(proveedorTenantId), cliente);
    else noClientesDe.push(BigInt(proveedorTenantId));
  }
  const articuloIds = p.articuloIds ? [...new Set(p.articuloIds.map((id) => BigInt(id)))] : null;
  if (resultado.size === 0 || articuloIds?.length === 0) return resultado;

  const clientesDe = [...clientes.keys()];
  const [promos, porCantidad] = await Promise.all([
    leerVigentes(db, { clientesDe, noClientesDe, articuloIds, ahora }),
    articuloIds && clientesDe.length
      ? db.promocionCantidad.findMany({
          where: {
            TenantId: { in: clientesDe },
            ArticuloId: { in: articuloIds },
            EstaActiva: true,
            Articulo: { TenantId: { in: clientesDe } },
          },
          orderBy: { Id: "asc" },
          select: {
            Id: true,
            TenantId: true,
            ArticuloId: true,
            Cantidad: true,
            DescuentoPorcentaje: true,
            Articulo: { select: { TenantId: true } },
          },
        })
      : [],
  ]);

  const conLocalidad = new Set(
    promos
      .filter((x) => x.Audiencia === "LOCALIDADES" || x.Audiencia === "ZONAS")
      .map((x) => x.TenantId),
  );
  const [datos, zonas] = await Promise.all([
    datosDeClientes(db, clientes, conLocalidad),
    leerZonas(db, promos),
  ]);

  const leToca = (promo: FilaPromocion): boolean => {
    const cliente = datos.get(promo.TenantId);
    if (!cliente) return promo.Audiencia === "CLIENTES";
    const refIds = new Set(promo.AudienciaRefIds);
    return clienteEnAudiencia(cliente, {
      audiencia: promo.Audiencia as AudienciaPromocion,
      refIds,
      localidadesDeZonas: new Set(
        zonas
          .filter((z) => z.TenantId === promo.TenantId && refIds.has(z.ZonaId))
          .map((z) => z.LocalidadId),
      ),
    });
  };
  const entrada = (tenantId: bigint, articuloId: bigint): PromocionesDeArticulo | null => {
    const porArticulo = resultado.get(Number(tenantId));
    if (!porArticulo) return null;
    let e = porArticulo.get(Number(articuloId));
    if (!e) porArticulo.set(Number(articuloId), (e = { promociones: [], promosCantidad: [] }));
    return e;
  };

  // R8: con varios proveedores a la vez, el artículo tiene que ser del dueño de la promoción
  for (const promo of promos) {
    if (!leToca(promo)) continue;
    for (const a of promo.Articulos) {
      if (a.TenantId !== promo.TenantId || a.Articulo.TenantId !== promo.TenantId) continue;
      entrada(promo.TenantId, a.ArticuloId)?.promociones.push(comoVigente(promo, a.PrecioEspecial));
    }
  }
  for (const c of porCantidad) {
    if (c.Articulo.TenantId !== c.TenantId) continue;
    entrada(c.TenantId, c.ArticuloId)?.promosCantidad.push({
      id: Number(c.Id),
      cantidad: Number(c.Cantidad),
      porcentaje: Number(c.DescuentoPorcentaje),
    });
  }
  return resultado;
}

/**
 * Promociones de un cliente para unos artículos (carrito y pedido, PD4). Todo artículo pedido
 * está en el resultado, con las listas vacías si no tiene ninguna.
 */
export async function promocionesDeCliente(
  db: DbPromocionesVigentes,
  p: {
    proveedorTenantId: IdBase;
    cliente: ClientePromociones;
    articuloIds: readonly IdBase[];
    ahora?: Date;
  },
): Promise<PromocionesPorArticulo> {
  const porProveedor = await promocionesPorProveedor(db, {
    proveedores: [{ proveedorTenantId: p.proveedorTenantId, cliente: p.cliente }],
    articuloIds: p.articuloIds,
    ahora: p.ahora,
  });
  const encontradas = porProveedor.get(Number(p.proveedorTenantId));
  return new Map(
    p.articuloIds.map((id) => [
      Number(id),
      encontradas?.get(Number(id)) ?? { promociones: [], promosCantidad: [] },
    ]),
  );
}
