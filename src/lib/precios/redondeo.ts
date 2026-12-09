import type { TipoRedondeo } from "@/lib/validations/actualizar-precios.schema";

/**
 * Aplica el redondeo configurado al precio calculado.
 * Función pura, compartida por la ruta de actualización masiva y la vista
 * previa del navegador para que ambas den siempre el mismo resultado.
 */
export function aplicarRedondeo(precio: number, tipo: TipoRedondeo): number {
  switch (tipo) {
    case "ceil":
      // Entero superior: $1234.50 → $1235
      return Math.ceil(precio);

    case "ceil_99": {
      // Menor número terminado en 99 que sea >= precio:
      // $1234.50 → $1299, $1299 → $1299, $1299.10 → $1399, $1300 → $1399.
      // Se pasa a centavos enteros para esquivar el error de punto flotante.
      const centavos = Math.round(precio * 100);
      return Math.ceil((centavos + 100) / 10000) * 100 - 1;
    }

    case "floor":
      // Entero inferior: $1234.50 → $1234
      return Math.floor(precio);

    case "none":
    default:
      // Redondeo monetario estándar a 2 decimales
      return Math.round(precio * 100) / 100;
  }
}
