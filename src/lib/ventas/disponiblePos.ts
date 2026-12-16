/**
 * Stock que muestra y controla el POS (SPEC-PROV-005 D2): el disponible
 * (Stock - reservado por pedidos). Sin dato de disponible usa el stock físico,
 * así sin reservas el POS se ve y se comporta igual que antes (R9).
 */

interface ConStock {
  Stock?: number | string | null;
  Disponible?: number | null;
  CantidadReservada?: number | null;
}

/** Disponible para vender; cae al stock físico si el servidor no lo mandó. */
export function disponiblePos(item: ConStock): number {
  if (item.Disponible != null && !Number.isNaN(Number(item.Disponible))) {
    return Number(item.Disponible);
  }
  const stock = Number(item.Stock ?? 0);
  return Number.isNaN(stock) ? 0 : stock;
}

/** Cantidad reservada por pedidos (0 si no hay). */
export function reservadasPos(item: ConStock): number {
  const n = Number(item.CantidadReservada ?? 0);
  return Number.isNaN(n) || n < 0 ? 0 : n;
}

/** "3 reservadas" / "1 reservada". */
export function textoReservadas(cantidad: number): string {
  const n = parseFloat(cantidad.toFixed(3));
  return `${n.toLocaleString("es-AR")} ${n === 1 ? "reservada" : "reservadas"}`;
}
