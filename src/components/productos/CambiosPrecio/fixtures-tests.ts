/** Datos de prueba de Cambios de precio. No se usa fuera de los tests. */
import type { CambioDelHistorial, RenglonDelHistorial } from "@/lib/precios/cambios";

export const cambio = (datos: Partial<CambioDelHistorial> = {}): CambioDelHistorial => ({
  Id: 1,
  numero: 1,
  fecha: "2099-12-07",
  descripcion: "Aumento lácteos",
  regla: {
    objetivo: "costo",
    listaPrecioId: null,
    listaNombre: null,
    tipo: "incremento_porcentaje",
    valor: 8,
    redondear: false,
    redondeoTipo: "none",
  },
  estado: "PROGRAMADO",
  enCurso: false,
  articulos: 40,
  omitidos: 0,
  habiaCambiado: 0,
  usuario: "Ana Gómez",
  avisado: false,
  fechaCreacion: new Date("2026-12-02T15:00:00Z"),
  fechaAplicacion: null,
  fechaCancelacion: null,
  ...datos,
});

export const renglon = (datos: Partial<RenglonDelHistorial> = {}): RenglonDelHistorial => ({
  Id: 1,
  articuloId: 10,
  codigo: 123,
  descripcion: "Leche 1 l",
  listaPrecioId: null,
  lista: "Costo",
  precioAnterior: 900,
  precioNuevo: 970,
  porcentajeNuevo: null,
  resultado: null,
  ...datos,
});
