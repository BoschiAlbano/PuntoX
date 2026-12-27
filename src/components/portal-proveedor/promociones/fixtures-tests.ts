/** Datos de prueba compartidos por los tests de promociones del proveedor. */
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import type { Promocion, PromocionDetalle } from "./tipos";

export const BASE = "/api/portal-proveedor/promociones";
export const HOY = fechaArgentina(new Date());
export const en = (dias: number) => sumarDias(HOY, dias);

export const respuesta = (cuerpo: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => cuerpo }) as Response;
export const falla = (message: string, status: number) => respuesta({ error: { code: "X", message } }, status);

/** Programada para dentro de 5 días, sin pedidos ni aviso. */
export const promocion = (extra: Partial<Promocion> = {}): Promocion => ({
  Id: 7,
  nombre: "Semana de la yerba",
  tipo: "PRECIO_ESPECIAL",
  porcentaje: null,
  fechaDesde: en(5),
  fechaHasta: en(10),
  estado: "PROGRAMADA",
  empezada: false,
  estaActiva: true,
  audiencia: "ZONAS",
  audienciaRefs: [{ id: 3, nombre: "Centro" }],
  articulos: [{ id: 60, descripcion: "Yerba 1 kg", foto: null, precioEspecial: 3800 }],
  topePorPedido: 10,
  topeTotal: null,
  comunicadoId: null,
  aviso: null,
  fechaCreacion: "2026-12-20T15:00:00.000Z",
  resultados: { unidades: 0, pedidos: 0, importeDescontado: 0, unidadesUsadas: 0 },
  ...extra,
});

/** Como la devuelve `?Id=`: con el precio de la lista por defecto. */
export const detalle = (extra: Partial<Promocion> = {}, publicado = true): PromocionDetalle => {
  const p = promocion(extra);
  return {
    ...p,
    listaPrecio: { id: 1, nombre: "Mayorista" },
    articulos: p.articulos.map((a) => ({ ...a, precioLista: 10000, nombreUnidadVenta: "Caja", publicado })),
  };
};
