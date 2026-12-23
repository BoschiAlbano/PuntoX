/**
 * Cálculo de una Nota de Crédito a partir de la factura que corrige. Lo usan
 * la API (que es la que decide) y el formulario (para mostrar el total), así
 * que no depende de la base.
 *
 * - Precios, descuento e IVA salen de la factura, no del catálogo actual.
 * - No se puede acreditar más cantidad que la facturada, descontando las
 *   notas de crédito anteriores de esa factura.
 */

export interface LineaFactura {
  detalleId: number;
  articuloId: number;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precio: number;
  /** Importe del renglón en la factura. */
  subtotal: number;
  /** Alícuota de IVA (%). */
  iva: number;
  /** Costo total del renglón. */
  costo: number;
}

export interface CantidadArticulo {
  articuloId: number;
  cantidad: number;
}

export interface PedidoNotaCredito {
  detalleId: number;
  cantidad: number;
}

/** Margen para comparar cantidades con 3 decimales. */
const TOLERANCIA = 0.0005;

const redondear = (valor: number, decimales = 2) => {
  const f = 10 ** decimales;
  return Math.round((valor + Number.EPSILON) * f) / f;
};

/**
 * Cuánto queda por acreditar de cada renglón. Lo ya acreditado se descuenta
 * por artículo, repartido entre sus renglones empezando por el de mayor precio
 * unitario (a igual precio, se respeta el orden de la factura).
 */
export function disponiblesPorLinea(
  lineas: LineaFactura[],
  acreditado: CantidadArticulo[],
): Map<number, number> {
  const pendiente = new Map<number, number>();
  for (const a of acreditado) {
    pendiente.set(a.articuloId, (pendiente.get(a.articuloId) ?? 0) + a.cantidad);
  }
  const disponibles = new Map<number, number>();
  // Mayor precio primero; el sort de JS es estable, así que el empate conserva el orden
  const ordenadas = [...lineas].sort((a, b) => b.precio - a.precio);
  for (const linea of ordenadas) {
    const yaAcreditado = pendiente.get(linea.articuloId) ?? 0;
    const usado = Math.min(yaAcreditado, linea.cantidad);
    pendiente.set(linea.articuloId, yaAcreditado - usado);
    disponibles.set(linea.detalleId, redondear(linea.cantidad - usado, 3));
  }
  return disponibles;
}

export type ResultadoNotaCredito =
  | { ok: false; error: string }
  | {
      ok: true;
      detalles: (Omit<LineaFactura, "detalleId">)[];
      subtotal: number;
      descuento: number;
      total: number;
      iva21: number;
      iva105: number;
    };

export function calcularNotaCredito(
  factura: { subtotal: number; descuento: number; lineas: LineaFactura[] },
  acreditado: CantidadArticulo[],
  pedido: PedidoNotaCredito[],
  /** Textos de una devolución (SPEC-COMP-003): "devolver" y "este comprobante". */
  modo: "nota-credito" | "devolucion" = "nota-credito",
): ResultadoNotaCredito {
  const esDevolucion = modo === "devolucion";
  const verbo = esDevolucion ? "devolver" : "acreditar";
  const disponibles = disponiblesPorLinea(factura.lineas, acreditado);
  const vistos = new Set<number>();
  const detalles: Omit<LineaFactura, "detalleId">[] = [];

  for (const { detalleId, cantidad } of pedido) {
    const linea = factura.lineas.find((l) => l.detalleId === detalleId);
    if (!linea) return { ok: false, error: esDevolucion ? "Un renglón no es de este comprobante" : "Un renglón no es de esta factura" };
    if (vistos.has(detalleId)) {
      return { ok: false, error: "Hay un renglón repetido" };
    }
    vistos.add(detalleId);
    const cant = redondear(cantidad, 3);
    if (cant <= 0) continue;
    const disponible = disponibles.get(detalleId) ?? 0;
    if (cant > disponible + TOLERANCIA) {
      return {
        ok: false,
        error: `De "${linea.descripcion}" se puede ${verbo} como máximo ${disponible}`,
      };
    }
    const proporcion = cant / linea.cantidad;
    detalles.push({
      articuloId: linea.articuloId,
      codigo: linea.codigo,
      descripcion: linea.descripcion,
      cantidad: cant,
      precio: linea.precio,
      subtotal: redondear(linea.subtotal * proporcion),
      iva: linea.iva,
      costo: redondear(linea.costo * proporcion),
    });
  }

  if (detalles.length === 0) {
    return { ok: false, error: `Elegí al menos un producto para ${verbo}` };
  }

  const subtotal = redondear(detalles.reduce((s, d) => s + d.subtotal, 0));
  // Mismo porcentaje de descuento que la factura
  const descuento =
    factura.subtotal > 0
      ? redondear((factura.descuento * subtotal) / factura.subtotal)
      : 0;
  const total = redondear(subtotal - descuento);
  if (total <= 0) {
    return { ok: false, error: `El importe a ${verbo} es cero` };
  }

  const factor = subtotal > 0 ? 1 - descuento / subtotal : 1;
  const ivaDe = (alicuota: number) =>
    redondear(
      detalles
        .filter((d) => d.iva === alicuota)
        .reduce(
          (s, d) => s + (d.subtotal * factor * alicuota) / (100 + alicuota),
          0,
        ),
    );

  return {
    ok: true,
    detalles,
    subtotal,
    descuento,
    total,
    iva21: ivaDe(21),
    iva105: ivaDe(10.5),
  };
}
