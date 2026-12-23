/**
 * Consumidor Final: el cliente genérico de cada comercio. Se reconoce por
 * nombre y apellido (así lo crea `ensureConsumerFinal`).
 */
export const CONSUMIDOR_FINAL_NOMBRE = "Consumidor";
export const CONSUMIDOR_FINAL_APELLIDO = "Final";

/** Verdadero si la persona es el Consumidor Final del comercio. */
export function esConsumidorFinal(
  persona: { Nombre?: string | null; Apellido?: string | null } | null | undefined,
): boolean {
  return (
    persona?.Nombre === CONSUMIDOR_FINAL_NOMBRE &&
    persona?.Apellido === CONSUMIDOR_FINAL_APELLIDO
  );
}
