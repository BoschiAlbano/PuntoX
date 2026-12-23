/**
 * Recepción en la tienda (SPEC-PROV-009): lo puro (cálculos de D3 a D8, D10, D17 y R2 a R8).
 * `lectura.ts` (con acceso a la base) no se re-exporta acá: lo importan directo las rutas de la
 * tienda, igual que `catalogo.ts`.
 */
export * from "./calculos";
