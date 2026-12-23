/**
 * Stock que ve la tienda (SPEC-PROV-004, D5, D13, PD3). Funciones puras.
 *
 * El número que se muestra es siempre el del depósito de pedidos del proveedor
 * (R6), nunca la suma de sucursales.
 */
import { disponible } from "@/lib/stock/disponible";
import type { Importe } from "./importes";

/** Estados que ve la tienda con `MostrarStock = RANGO`. */
export type TipoEstadoStock = "DISPONIBLE" | "POCAS" | "SIN_STOCK";

/** Cómo muestra el stock la publicación (enum `MostrarStock`). */
export type ModoMostrarStock = "EXACTO" | "RANGO";

export type EstadoStock = {
  tipo: TipoEstadoStock;
  /** Cantidad en unidades de venta (enteras). Solo con `EXACTO` y un artículo que descuenta stock. */
  cantidad?: number;
};

/**
 * Disponible en el depósito de pedidos: `Stock - CantidadReservada` (0 si no hay
 * fila). Resta lo que reservan los pedidos de otras tiendas (SPEC-PROV-005 R6) y
 * delega en `disponible()`, el único lugar de la cuenta (`STOCK-1`; la spec 19 le
 * resta además lo que está en la calle). Sin reservas es el `Stock`.
 */
export function disponibleEnDeposito(
  fila:
    | { Stock: Importe | null | undefined; CantidadReservada?: Importe | null }
    | null
    | undefined,
): number {
  return disponible(fila);
}

/**
 * Estado del stock para la tienda.
 *
 * - `descuentaStock = false`: siempre `DISPONIBLE`, sin cantidad (`STOCK-11`).
 * - Con disponible 0 o menos, `SIN_STOCK` gana siempre. Con `EXACTO` la cantidad es
 *   entera hacia abajo para no prometer media caja: si queda menos de una unidad
 *   de venta entera, también es `SIN_STOCK`.
 * - `POCAS`: el disponible es menor o igual al stock mínimo. Con mínimo 0 (o vacío)
 *   nunca hay `POCAS`.
 * - Con `EXACTO` y stock, `cantidad` trae las unidades de venta enteras (el tipo
 *   sigue diciendo si son pocas o no).
 */
export function estadoStock(params: {
  descuentaStock: boolean;
  disponible: number;
  stockMinimo: number | null | undefined;
  mostrar: ModoMostrarStock;
}): EstadoStock {
  const { descuentaStock, disponible, stockMinimo, mostrar } = params;
  if (!descuentaStock) return { tipo: "DISPONIBLE" };

  const entero = Math.floor(disponible);
  if (disponible <= 0 || (mostrar === "EXACTO" && entero <= 0)) {
    return { tipo: "SIN_STOCK" };
  }

  const minimo = Number(stockMinimo ?? 0);
  const esPoco = Number.isFinite(minimo) && minimo > 0 && disponible <= minimo;
  const tipo: TipoEstadoStock = esPoco ? "POCAS" : "DISPONIBLE";
  return mostrar === "EXACTO" ? { tipo, cantidad: entero } : { tipo };
}

/**
 * Plural en minúsculas del nombre de la unidad de venta ("Caja" → "cajas").
 *
 * Reglas (castellano simple, para nombres de una palabra):
 * - termina en vocal (con o sin tilde) o en "y": + "s" (cajas, bolsas, displays);
 * - termina en "ón": "ones" (cajón → cajones);
 * - termina en "z": "ces" (luz → luces);
 * - termina en "s" o "x": no cambia (pares);
 * - termina en d, l, r, n o j: + "es" (unidad → unidades, panel → paneles);
 * - cualquier otra consonante (k, t, p, c, b...): + "s" (packs, pallets, kits).
 *
 * En nombres de varias palabras se pluraliza el texto entero por su última letra
 * ("Caja master" → "caja masters"): conviene un nombre corto.
 */
export function pluralUnidad(nombre: string): string {
  const palabra = nombre.trim().toLowerCase();
  if (!palabra) return "unidades";
  if (palabra.endsWith("ón")) return `${palabra.slice(0, -2)}ones`;
  const ultima = palabra.slice(-1);
  if ("aeiouáéíóúy".includes(ultima)) return `${palabra}s`;
  if (ultima === "z") return `${palabra.slice(0, -1)}ces`;
  if (ultima === "s" || ultima === "x") return palabra;
  if ("dlnrj".includes(ultima)) return `${palabra}es`;
  return `${palabra}s`;
}

/**
 * Texto que ve la tienda: "Disponible", "Pocas unidades", "Sin stock",
 * "38 cajas" o "1 caja" (con `EXACTO`).
 */
export function textoStock(estado: EstadoStock, nombreUnidad: string): string {
  if (estado.tipo === "SIN_STOCK") return "Sin stock";
  if (estado.cantidad !== undefined) {
    const unidad =
      estado.cantidad === 1 ? nombreUnidad.trim().toLowerCase() || "unidad" : pluralUnidad(nombreUnidad);
    return `${estado.cantidad} ${unidad}`;
  }
  return estado.tipo === "POCAS" ? "Pocas unidades" : "Disponible";
}
