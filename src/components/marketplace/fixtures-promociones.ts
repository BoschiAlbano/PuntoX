/** Datos de prueba de las promociones de la tienda (SPEC-PROV-013). No se usa fuera de los tests. */
import type { PromocionTiendaDto } from "@/hooks/useMarketplace";

const articulo = (id: number) => ({
  publicacionId: id,
  articuloId: id + 1000,
  descripcion: `Galletitas ${id}`,
  foto: null,
  unidadVenta: { nombre: "Caja", unidades: 12 },
  precio: 10000,
  precioPromocion: 8000,
});

export const promocionTienda = (extra: Partial<PromocionTiendaDto> = {}): PromocionTiendaDto => ({
  id: 1,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  nombre: "Semana de la galletita",
  tipo: "PORCENTAJE",
  porcentaje: 20,
  fechaHasta: "2026-12-13",
  cantidadArticulos: 6,
  articulos: [1, 2, 3, 4].map(articulo),
  ...extra,
});
