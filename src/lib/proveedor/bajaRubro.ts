/**
 * Baja de un rubro con productos activos (SPEC-PROV-011 T07B, plan "Baja de un rubro con
 * productos públicos").
 *
 * Todo producto activo del rubro se MUEVE a otro rubro activo (opcionalmente pasando a solo
 * clientes) o se DA DE BAJA (baja lógica existente). Todo o nada, en una transacción con locks
 * (G compartido, T exclusivo) y con el conjunto releído adentro.
 *
 * Solo se escribe `Articulo.RubroId`, `Articulo.EstaEliminado`, la visibilidad de las
 * publicaciones `PUBLICA` de un grupo que pasa a solo clientes y `Rubro.EstaEliminado`. Nunca se
 * toca stock, reservas, pedidos, comprobantes, precios ni se borra físicamente.
 */
import { z } from "zod";
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { CODIGO_PRODUCTOS_CON_RESERVAS, validarBajaArticulos } from "@/lib/productos/bajaArticulos";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";
import {
  detallesDeResolucion,
  mensajeRubrosSinCategoria,
  tieneCategoriaValida,
} from "@/lib/marketplace/categorias";

export const CODIGO_RUBRO_CON_PRODUCTOS = "RUBRO_CON_PRODUCTOS";
export const CODIGO_CAMBIO_EL_RUBRO = "CAMBIO_EL_RUBRO";
export { CODIGO_PRODUCTOS_CON_RESERVAS };

const MAX_EJEMPLOS = 10;
const MAX_ARTICULOS = 5000;

// ─── Contrato ────────────────────────────────────────────────────────────────

const idSchema = z.number({ message: "Id inválido" }).int().positive();
const idsSchema = z.array(idSchema).max(MAX_ARTICULOS, "Demasiados productos en un solo pedido");

export const bajaRubroSchema = z.object({
  rubroId: idSchema,
  grupos: z
    .array(
      z.discriminatedUnion("accion", [
        z.object({
          accion: z.literal("MOVER"),
          rubroDestinoId: idSchema,
          articuloIds: idsSchema.min(1, "Un grupo no puede estar vacío"),
          visibilidad: z.literal("SOLO_CLIENTES").optional(),
        }),
        z.object({
          accion: z.literal("DAR_DE_BAJA"),
          articuloIds: idsSchema.min(1, "Un grupo no puede estar vacío"),
        }),
      ]),
    )
    .max(200, "Demasiados grupos"),
  idsConfirmados: idsSchema,
});

export type BajaRubroInput = z.infer<typeof bajaRubroSchema>;
export type GrupoBajaRubro = BajaRubroInput["grupos"][number];

export interface ArticuloImpacto {
  id: number;
  codigo: number;
  descripcion: string;
  /** Visibilidad de la publicación no quitada; `null` si no tiene. */
  visibilidad: "PUBLICA" | "SOLO_CLIENTES" | "PAUSADA" | null;
  stock: number;
  reservado: number;
  integraCombo: boolean;
}

export interface ImpactoRubro {
  rubro: { id: number; descripcion: string; estaEliminado: boolean };
  articulos: ArticuloImpacto[];
  /** Cantidad + ids ordenados: cambia si cambia el conjunto de activos. */
  huella: string;
}

type Tx = Prisma.TransactionClient;
type DbLectura = Pick<Tx, "rubro" | "articulo" | "articuloComboItem">;

// ─── Lectura del impacto ─────────────────────────────────────────────────────

/** Huella de un conjunto de ids: `cantidad:id,id,...` con los ids ordenados. */
export function calcularHuella(ids: readonly number[]): string {
  const ordenados = [...ids].sort((a, b) => a - b);
  return `${ordenados.length}:${ordenados.join(",")}`;
}

/** Artículos activos del rubro con visibilidad, stock, reservas y si integran un combo. */
export async function leerImpactoRubro(
  db: DbLectura,
  tenantId: number | bigint,
  rubroId: number | bigint,
): Promise<ImpactoRubro> {
  const TenantId = BigInt(tenantId);
  const RubroId = BigInt(rubroId);

  const rubro = await db.rubro.findFirst({
    where: { Id: RubroId, TenantId },
    select: { Id: true, Descripcion: true, EstaEliminado: true },
  });
  if (!rubro) throw createError.notFound("Rubro no encontrado");

  const activos = await db.articulo.findMany({
    where: { TenantId, RubroId, EstaEliminado: false },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      Codigo: true,
      Descripcion: true,
      Publicacion: { select: { Visibilidad: true, EstaEliminado: true } },
      ArticuloStock: { select: { Stock: true, CantidadReservada: true } },
    },
  });

  const enCombo = new Set<string>();
  if (activos.length > 0) {
    const items = await db.articuloComboItem.findMany({
      where: { TenantId, ComponenteId: { in: activos.map((a) => a.Id) } },
      select: { ComponenteId: true },
    });
    for (const i of items) enCombo.add(String(i.ComponenteId));
  }

  const articulos: ArticuloImpacto[] = activos.map((a) => ({
    id: Number(a.Id),
    codigo: a.Codigo,
    descripcion: a.Descripcion,
    visibilidad: a.Publicacion && !a.Publicacion.EstaEliminado ? a.Publicacion.Visibilidad : null,
    stock: redondearCantidad(a.ArticuloStock.reduce((s, f) => s + Number(f.Stock), 0)),
    reservado: redondearCantidad(a.ArticuloStock.reduce((s, f) => s + Number(f.CantidadReservada), 0)),
    integraCombo: enCombo.has(String(a.Id)),
  }));

  return {
    rubro: { id: Number(rubro.Id), descripcion: rubro.Descripcion, estaEliminado: rubro.EstaEliminado },
    articulos,
    huella: calcularHuella(articulos.map((a) => a.id)),
  };
}

/**
 * Resumen mínimo para frenar la baja directa de `/api/rubros`: cuántos activos hay y hasta 10
 * ejemplos. `null` si no hay ninguno.
 */
export async function resumenActivosDelRubro(
  db: Pick<Tx, "articulo">,
  tenantId: number | bigint,
  rubroId: number | bigint,
): Promise<{ cantidad: number; ejemplos: string[] } | null> {
  const where = { TenantId: BigInt(tenantId), RubroId: BigInt(rubroId), EstaEliminado: false };
  const cantidad = await db.articulo.count({ where });
  if (cantidad === 0) return null;
  const ejemplos = await db.articulo.findMany({
    where,
    orderBy: { Id: "asc" },
    take: MAX_EJEMPLOS,
    select: { Descripcion: true },
  });
  return { cantidad, ejemplos: ejemplos.map((e) => e.Descripcion) };
}

/** 409 `RUBRO_CON_PRODUCTOS`: el intento directo de baja se detiene. */
export function errorRubroConProductos(resumen: { cantidad: number; ejemplos: string[] }) {
  const n = resumen.cantidad;
  return createError.conflict(
    `El rubro tiene ${n === 1 ? "1 producto activo" : `${n} productos activos`}. ` +
      "Movelos a otro rubro o dalos de baja antes de dar de baja el rubro.",
    {
      codigo: CODIGO_RUBRO_CON_PRODUCTOS,
      motivo: CODIGO_RUBRO_CON_PRODUCTOS,
      cantidad: n,
      ejemplos: resumen.ejemplos.slice(0, MAX_EJEMPLOS),
    },
  );
}

// ─── Ejecución ───────────────────────────────────────────────────────────────

export interface ResultadoBajaRubro {
  rubroId: number;
  movidos: { rubroDestinoId: number; cantidad: number; pasaronASoloClientes: number }[];
  dadosDeBaja: number;
  /** `true` si esta llamada dio de baja el rubro; `false` si solo resolvió productos heredados. */
  rubroDadoDeBaja: boolean;
  /** `true` si el rubro ya estaba dado de baja (resolución de productos heredados). */
  rubroYaDadoDeBaja: boolean;
}

/** Mismo conjunto de ids, sin importar el orden. */
function mismoConjunto(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return s.size === a.length && b.every((x) => s.has(x));
}

/** ¿Algún grupo pide cambiar la visibilidad? (exige `publicaciones:set`). */
export const cambiaVisibilidad = (grupos: readonly GrupoBajaRubro[]): boolean =>
  grupos.some((g) => g.accion === "MOVER" && g.visibilidad === "SOLO_CLIENTES");

/**
 * Da de baja el rubro resolviendo todos sus productos activos. Lanza 400 (cobertura, destino,
 * categoría), 409 `CAMBIO_EL_RUBRO` (el conjunto cambió), 409 `PRODUCTOS_CON_RESERVAS` o 409
 * (el rubro ya estaba dado de baja y no tiene activos). Si el rubro ya estaba dado de baja pero
 * tiene activos heredados, los resuelve igual sin darlo de baja de nuevo. Si lanza, no escribió nada.
 */
export async function darDeBajaRubro(
  tenantId: number | bigint,
  input: BajaRubroInput,
): Promise<ResultadoBajaRubro> {
  const TenantId = BigInt(tenantId);
  const { rubroId, grupos, idsConfirmados } = input;

  // Cada producto en un solo grupo (se puede decidir sin tocar la base)
  const todosLosIds = grupos.flatMap((g) => g.articuloIds);
  if (new Set(todosLosIds).size !== todosLosIds.length) {
    throw createError.validation("Un producto no puede estar en más de un grupo");
  }
  if (grupos.some((g) => g.accion === "MOVER" && g.rubroDestinoId === rubroId)) {
    throw createError.validation("El rubro de destino tiene que ser distinto del rubro que se da de baja");
  }

  return conLocksDeCategorias(
    { global: "compartido", tenant: "exclusivo", tenantId },
    async (tx) => {
      // 1. Releer el conjunto actual (autoridad) y compararlo con lo confirmado
      const impacto = await leerImpactoRubro(tx, TenantId, rubroId);
      // Rubro ya dado de baja: solo se resuelven sus activos heredados; sin activos no hay nada que hacer
      const yaDadoDeBaja = impacto.rubro.estaEliminado;
      if (yaDadoDeBaja && impacto.articulos.length === 0) {
        throw createError.conflict("El rubro ya estaba dado de baja", { motivo: "YA_DADO_DE_BAJA" });
      }
      const idsActuales = impacto.articulos.map((a) => a.id);
      if (!mismoConjunto(idsActuales, idsConfirmados)) {
        throw createError.conflict(
          "Los productos del rubro cambiaron mientras decidías. Revisá el resumen y confirmá de nuevo.",
          { codigo: CODIGO_CAMBIO_EL_RUBRO, motivo: CODIGO_CAMBIO_EL_RUBRO, impacto },
        );
      }

      // 2. Los grupos cubren exactamente los activos
      if (!mismoConjunto(idsActuales, todosLosIds)) {
        throw createError.validation(
          "Los grupos tienen que cubrir exactamente los productos activos del rubro, cada uno una sola vez",
        );
      }
      const porId = new Map(impacto.articulos.map((a) => [a.id, a]));

      // 3. Destinos: rubros del comercio, activos y distintos del origen
      const destinoIds = [
        ...new Set(grupos.flatMap((g) => (g.accion === "MOVER" ? [g.rubroDestinoId] : []))),
      ];
      const nombreDestino = new Map<number, string>();
      if (destinoIds.length > 0) {
        const destinos = await tx.rubro.findMany({
          where: { Id: { in: destinoIds.map(BigInt) }, TenantId, EstaEliminado: false },
          select: { Id: true, Descripcion: true },
        });
        if (destinos.length !== destinoIds.length) {
          throw createError.validation("El rubro de destino no existe o está dado de baja en este comercio");
        }
        for (const d of destinos) nombreDestino.set(Number(d.Id), d.Descripcion);
      }

      // 4. Los que siguen PUBLICA exigen categoría válida en el destino
      const destinosConPublicas = [
        ...new Set(
          grupos.flatMap((g) =>
            g.accion === "MOVER" &&
            g.visibilidad !== "SOLO_CLIENTES" &&
            g.articuloIds.some((id) => porId.get(id)?.visibilidad === "PUBLICA")
              ? [g.rubroDestinoId]
              : [],
          ),
        ),
      ];
      if (destinosConPublicas.length > 0) {
        const relaciones = await tx.rubroCategoriaMarketplace.findMany({
          where: { TenantId, RubroId: { in: destinosConPublicas.map(BigInt) } },
          select: {
            RubroId: true,
            Categoria: { select: { EstaEliminado: true } },
            Rubro: { select: { EstaEliminado: true } },
          },
        });
        const validos = new Set(
          relaciones
            .filter((r) =>
              tieneCategoriaValida({
                categoriaEliminada: r.Categoria.EstaEliminado,
                rubroEliminado: r.Rubro.EstaEliminado,
              }),
            )
            .map((r) => Number(r.RubroId)),
        );
        const sinCategoria = destinosConPublicas.filter((id) => !validos.has(id));
        if (sinCategoria.length > 0) {
          throw createError.validation(
            mensajeRubrosSinCategoria(sinCategoria.map((id) => nombreDestino.get(id) ?? String(id))),
            detallesDeResolucion({ rubroIds: sinCategoria }),
          );
        }
      }

      // 5. Bajas: lock de Articulo (ascendente) y sin reservas ni pedidos abiertos (helper único,
      // SPEC-PROV-011 T08: ver el orden de locks en productos/bajaArticulos.ts)
      const idsBaja = grupos.flatMap((g) => (g.accion === "DAR_DE_BAJA" ? g.articuloIds : []));
      if (idsBaja.length > 0) await validarBajaArticulos(tx, TenantId, idsBaja);

      // 6. Escrituras (nunca stock, reservas, pedidos, comprobantes ni precios)
      const movidos: ResultadoBajaRubro["movidos"] = [];
      for (const g of grupos) {
        if (g.accion !== "MOVER") continue;
        const ids = g.articuloIds.map(BigInt);
        let pasaronASoloClientes = 0;
        if (g.visibilidad === "SOLO_CLIENTES") {
          const r = await tx.publicacionArticulo.updateMany({
            where: { TenantId, ArticuloId: { in: ids }, Visibilidad: "PUBLICA", EstaEliminado: false },
            data: { Visibilidad: "SOLO_CLIENTES" },
          });
          pasaronASoloClientes = r.count;
        }
        const r = await tx.articulo.updateMany({
          where: { Id: { in: ids }, TenantId, RubroId: BigInt(rubroId), EstaEliminado: false },
          data: { RubroId: BigInt(g.rubroDestinoId) },
        });
        if (r.count !== ids.length) {
          throw createError.conflict("Los productos del rubro cambiaron; probá de nuevo.", {
            codigo: CODIGO_CAMBIO_EL_RUBRO,
            motivo: CODIGO_CAMBIO_EL_RUBRO,
          });
        }
        movidos.push({ rubroDestinoId: g.rubroDestinoId, cantidad: ids.length, pasaronASoloClientes });
      }

      if (idsBaja.length > 0) {
        const r = await tx.articulo.updateMany({
          where: { Id: { in: idsBaja.map(BigInt) }, TenantId, RubroId: BigInt(rubroId), EstaEliminado: false },
          data: { EstaEliminado: true },
        });
        if (r.count !== idsBaja.length) {
          throw createError.conflict("Los productos del rubro cambiaron; probá de nuevo.", {
            codigo: CODIGO_CAMBIO_EL_RUBRO,
            motivo: CODIGO_CAMBIO_EL_RUBRO,
          });
        }
      }

      // Heredados: el rubro ya estaba dado de baja, no se vuelve a tocar
      if (yaDadoDeBaja) {
        return { rubroId, movidos, dadosDeBaja: idsBaja.length, rubroDadoDeBaja: false, rubroYaDadoDeBaja: true };
      }

      // 7. Baja del rubro, condicional: si otro lo hizo antes, 409 y se deshace todo
      const rubroBaja = await tx.rubro.updateMany({
        where: { Id: BigInt(rubroId), TenantId, EstaEliminado: false },
        data: { EstaEliminado: true },
      });
      if (rubroBaja.count !== 1) {
        throw createError.conflict("El rubro ya estaba dado de baja", { motivo: "YA_DADO_DE_BAJA" });
      }

      return { rubroId, movidos, dadosDeBaja: idsBaja.length, rubroDadoDeBaja: true, rubroYaDadoDeBaja: false };
    },
  );
}
