/**
 * Núcleo puro del Marketplace (SPEC-PROV-004). `catalogo.ts` (con acceso a la base)
 * no se re-exporta acá: lo importan directo las rutas de la tienda.
 */
export * from "./publicacion";
export * from "./stock";
export * from "./importes";
