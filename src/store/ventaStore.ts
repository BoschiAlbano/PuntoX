import { create } from "zustand";
import { persist } from "zustand/middleware";
import { Producto } from "@/lib/validations/producto.schema";
import { Cliente } from "@/lib/validations/cliente.schema";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { consumidorFinalSchema } from "@/lib/validations/consumidorFinal.schema";
import type { LineaPago } from "@/lib/pagos/medios";
import { redondearCantidad, redondearCentavos } from "@/lib/ventas/cantidadPos";

export type OrigenPrecio = "normal" | "alternativo";

const CLIENTE_CONSUMIDOR_FINAL = {
  Id: 0,
  Nombre: consumidorFinalSchema.Nombre,
  Apellido: consumidorFinalSchema.Apellido,
  Dni: consumidorFinalSchema.Dni,
  Mail: consumidorFinalSchema.Mail,
  Direccion: consumidorFinalSchema.Direccion,
  ListaPrecioId: null,
  Persona_Cliente: {
    ActivarCtaCte: false,
    TieneLimiteCompra: false,
    MontoMaximoCtaCte: 0,
    SaldoActual: 0,
    Vencido: 0,
    DiasAtraso: 0,
    MargenDisponible: 0,
  },
} as Partial<Cliente>;

export interface Item extends Producto {
  /** Artículo real; `Id` identifica el renglón y puede diferir si se repite. */
  ArticuloId?: number;
  cantidad: number;
  precio: number;
  subtotal: number;
  origenPrecio: OrigenPrecio;
  esPromo?: boolean;
  porcentajeDescuentoAplicado?: number;
  precioOverride?: number; // Precio fijado manualmente o congelado al deshabilitar promo
  ingresadoPorBalanza?: boolean;
  /** Pedido con promoción (SPEC-PROV-013 D8): precio del renglón del pedido, sin promo automática. */
  precioPedido?: number;
  /** Nombre de la promoción del pedido que fijó `precioPedido`. */
  promocionPedido?: string;
}

/** Una línea de pago con su detalle (SPEC-PAGO-001). */
export type Pago = LineaPago;

/** Condición de pago del pedido B2B que se está facturando. */
export type CondicionPagoPedido = "CTA_CTE" | "CONTRA_ENTREGA" | "ANTICIPADO";

/** Pedido B2B que el POS está facturando (SPEC-PROV-006, PD6). */
export interface PedidoEnVenta {
  id: number;
  /** `PED-000123`. */
  numeroTexto: string;
  /** Nombre de la tienda (o del cliente si no usa PuntoX). */
  tiendaNombre: string;
  condicionPago: CondicionPagoPedido;
  depositoId: number;
  depositoNombre: string;
  /** De dónde se abrió el POS: del detalle del pedido o de Caja › Cobros. */
  desde: "caja" | "pedido";
  /** Cantidad pedida por `Id` de renglón (ver `idsDeRenglones`), para "pedido: N" y la marca "Agregado". */
  cantidadesPedidas: Record<number, number>;
  /** Cantidad reservada por artículo: se suma al disponible del POS. */
  cantidadesReservadas: Record<number, number>;
  /**
   * Ya entregado en el momento (SPEC-CALLE-002 PQ3): se factura lo entregado, sin cambiar nada y en
   * cuenta corriente. `cobrado` es lo que cobró el preventista, que se descuenta solo.
   */
  entregado?: { cobrado: number };
}

interface VentaState {
  items: Item[];
  /** Pedido B2B en curso; `null` en una venta común. No se persiste. */
  pedido: PedidoEnVenta | null;
  cliente: Partial<Cliente>;
  tipoComprobante: number;
  listaPrecios: number | null;
  descuentoPorcentaje: number;
  pagos: Pago[];

  // Actions
  addItem: (producto: Producto, cantidad: number, listaPrecios: number | null, precioOverride?: number, origenPrecio?: OrigenPrecio, unificarRenglones?: boolean, ingresadoPorBalanza?: boolean) => void;
  updateItemQuantity: (id: number, cantidad: number) => void;
  updateItemDiscount: (id: number, discountPercent: number) => void;
  toggleItemPromo: (id: number, enablePromo: boolean) => void;
  removeItem: (id: number) => void;
  setCliente: (cliente: Partial<Cliente>) => void;
  setTipoComprobante: (tipo: number) => void;
  setListaPrecios: (lista: number | null) => void;
  setDescuentoPorcentaje: (descuento: number) => void;
  updateItemsListaPrecios: (ids: number[], listaPrecioId: number) => void;
  removeItems: (ids: number[]) => void;
  applyDiscountToItems: (ids: number[], porcentaje: number) => void;
  addPago: (pago: Pago) => void;
  removePago: (index: number) => void;
  setPagos: (pagos: Pago[]) => void;
  /** Carga un pedido B2B: reemplaza el carrito y fija el cliente (PD6). */
  cargarPedido: (datos: {
    pedido: PedidoEnVenta;
    cliente: Partial<Cliente>;
    items: Item[];
  }) => void;
  clearVenta: () => void;
}


/** Precio unitario con lista y promo por cantidad; la pantalla lo usa para el total previo (PD8). */
export const calcularPrecio = (producto: Producto, cantidad: number, listaPrecios: number | null) => {
  const precioBase = (() => {
    const pl = producto.PreciosLista?.find(p => Number(p.ListaPrecioId) === Number(listaPrecios));
    return pl ? Number(pl.PrecioFinal) : Number(producto.PrecioCosto || 0);
  })();

  let promoActiva = null;
  if (producto.PromocionesCantidad && producto.PromocionesCantidad.length > 0) {
    const validPromos = producto.PromocionesCantidad.filter(p => p.EstaActiva && p.Cantidad <= cantidad);
    if (validPromos.length > 0) {
      validPromos.sort((a, b) => b.Cantidad - a.Cantidad);
      promoActiva = validPromos[0];
    }
  }

  return {
    precioFinal: promoActiva ? parseFloat((precioBase * (1 - Number(promoActiva.DescuentoPorcentaje) / 100)).toFixed(2)) : precioBase,
    esPromo: !!promoActiva,
    porcentajeDescuentoAplicado: promoActiva ? Number(promoActiva.DescuentoPorcentaje) : 0
  };
};

export const useVentaStore = create<VentaState>()(
  persist(
    (set, get) => ({
      items: [],
      pedido: null,
      cliente: CLIENTE_CONSUMIDOR_FINAL,
      tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
      listaPrecios: null,
      descuentoPorcentaje: 0,

      pagos: [],

      addItem: (
        producto,
        cantidad,
        listaPrecios,
        precioOverride,
        origenPrecio = "normal",
        unificarRenglones = true,
        ingresadoPorBalanza = false
      ) => {
        const { items } = get();
        const existing = items.find((i) => i.Id === producto.Id);
        // R7: cantidad a 3 decimales y subtotal a centavos
        const cantidadNueva = redondearCantidad(cantidad);

        if (existing && unificarRenglones) {
          // Si el precio override es diferente al existente, se agrega como nueva línea
          if (precioOverride != null && existing.precio !== precioOverride) {
            set({
              items: [
                ...items,
                {
                  ...producto,
                  Id: producto.Id + Date.now(),
                  ArticuloId: producto.Id,
                  cantidad: cantidadNueva,
                  precio: precioOverride,
                  subtotal: redondearCentavos(precioOverride * cantidadNueva),
                  origenPrecio,
                  precioOverride,
                  esPromo: false,
                  porcentajeDescuentoAplicado: 0,
                  ingresadoPorBalanza
                },
              ],
            });
          } else {
            const newCantidad = redondearCantidad(existing.cantidad + cantidad);
            // Recalcular precio con promociones si no hay override manual
            if (precioOverride == null && existing.precioOverride == null) {
              const { precioFinal, esPromo, porcentajeDescuentoAplicado } = calcularPrecio(existing, newCantidad, listaPrecios);
              set({
                items: items.map((i) =>
                  i.Id === existing.Id
                    ? {
                        ...i,
                        cantidad: newCantidad,
                        precio: precioFinal,
                        subtotal: redondearCentavos(newCantidad * precioFinal),
                        esPromo,
                        porcentajeDescuentoAplicado,
                        ingresadoPorBalanza: i.ingresadoPorBalanza || ingresadoPorBalanza
                      }
                    : i,
                ),
              });
            } else {
              set({
                items: items.map((i) =>
                  i.Id === existing.Id
                    ? {
                        ...i,
                        cantidad: newCantidad,
                        subtotal: redondearCentavos(newCantidad * i.precio),
                        ingresadoPorBalanza: i.ingresadoPorBalanza || ingresadoPorBalanza
                      }
                    : i,
                ),
              });
            }
          }
        } else {
          // Nuevo renglón: calcular precio con promociones
          const usePromo = precioOverride == null;
          const { precioFinal, esPromo, porcentajeDescuentoAplicado } = usePromo
            ? calcularPrecio(producto, cantidadNueva, listaPrecios)
            : { precioFinal: precioOverride!, esPromo: false, porcentajeDescuentoAplicado: 0 };

          set({
            items: [
              ...items,
              {
                ...producto,
                // Si ya existe el producto y no se unifica, generar ID único
                Id: existing && !unificarRenglones ? producto.Id + Date.now() : producto.Id,
                ArticuloId: producto.Id,
                cantidad: cantidadNueva,
                precio: precioFinal,
                subtotal: redondearCentavos(precioFinal * cantidadNueva),
                origenPrecio: usePromo ? origenPrecio : (origenPrecio || "normal"),
                precioOverride,
                esPromo,
                porcentajeDescuentoAplicado,
                ingresadoPorBalanza
              },
            ],
          });
        }
      },

      updateItemDiscount: (id, discountPercent) => {
        const { items, listaPrecios } = get();
        set({
          items: items.map((item) => {
            if (item.Id === id) {
              // Recalcular precio base y aplicar descuento manual
              const pl = item.PreciosLista?.find(p => Number(p.ListaPrecioId) === Number(listaPrecios));
              const precioBase = pl ? Number(pl.PrecioFinal) : Number(item.PrecioCosto || 0);
              const precioConDescuento = parseFloat((precioBase * (1 - discountPercent / 100)).toFixed(2));

              return {
                ...item,
                precioOverride: precioConDescuento,
                precio: precioConDescuento,
                subtotal: redondearCentavos(precioConDescuento * item.cantidad),
                porcentajeDescuentoAplicado: discountPercent,
                esPromo: false
              };
            }
            return item;
          }),
        });
      },

      updateItemQuantity: (id, cantidad) => {
        const { items, listaPrecios } = get();
        const cantidadNueva = redondearCantidad(cantidad);
        set({
          items: items.map((item) => {
            if (item.Id === id) {
              // Si el item tiene un precioOverride manual, no recalcular la promo
              if (item.precioOverride != null) {
                return { ...item, cantidad: cantidadNueva, subtotal: redondearCentavos(item.precio * cantidadNueva) };
              }
              // Recalcular precio con promociones de cantidad
              const { precioFinal, esPromo, porcentajeDescuentoAplicado } = calcularPrecio(item, cantidadNueva, listaPrecios);
              return {
                ...item,
                cantidad: cantidadNueva,
                precio: precioFinal,
                subtotal: redondearCentavos(precioFinal * cantidadNueva),
                esPromo,
                porcentajeDescuentoAplicado,
              };
            }
            return item;
          }),
        });
      },

      toggleItemPromo: (id, enablePromo) => {
        const { items, listaPrecios } = get();
        set({
          items: items.map((item) => {
            // El precio del pedido no se cambia por la promo automática (SPEC-PROV-013 D8)
            if (item.Id === id && item.precioPedido == null) {
              if (enablePromo) {
                // Remove override and let calcularPrecio decide
                const { precioFinal, esPromo, porcentajeDescuentoAplicado } = calcularPrecio(item, item.cantidad, listaPrecios);
                return {
                  ...item,
                  precioOverride: undefined,
                  precio: precioFinal,
                  subtotal: redondearCentavos(precioFinal * item.cantidad),
                  esPromo,
                  porcentajeDescuentoAplicado
                };
              } else {
                // Disable promo, revert to base price as manual override
                const pl = item.PreciosLista?.find(p => Number(p.ListaPrecioId) === Number(listaPrecios));
                const precioBase = pl ? Number(pl.PrecioFinal) : Number(item.PrecioCosto || 0);
                
                return {
                  ...item,
                  precioOverride: precioBase,
                  precio: precioBase,
                  subtotal: redondearCentavos(precioBase * item.cantidad),
                  esPromo: false,
                  porcentajeDescuentoAplicado: 0
                };
              }
            }
            return item;
          }),
        });
      },

      removeItem: (id) => {
        set({ items: get().items.filter((i) => i.Id !== id) });
      },

      // Con un pedido en curso el cliente es el del pedido: no se cambia
      setCliente: (cliente) =>
        set((state) =>
          state.pedido
            ? {}
            : { cliente, listaPrecios: cliente.ListaPrecioId || null },
        ),
      setTipoComprobante: (tipoComprobante) => set({ tipoComprobante }),
      setListaPrecios: (listaPrecios) => set({ listaPrecios }),
      setDescuentoPorcentaje: (descuentoPorcentaje) =>
        set({ descuentoPorcentaje }),
      updateItemsListaPrecios: (ids, listaPrecioId) => {
        set((state) => ({
          items: state.items.map((item) => {
            if (!ids.includes(item.Id)) return item;
            const pl = item.PreciosLista?.find(
              (p) => Number(p.ListaPrecioId) === Number(listaPrecioId),
            );
            if (!pl) return item;
            const newPrecio = Number(pl.PrecioFinal);
            return {
              ...item,
              precio: newPrecio,
              subtotal: redondearCentavos(newPrecio * item.cantidad),
              origenPrecio: "normal" as OrigenPrecio,
            };
          }),
        }));
      },

      removeItems: (ids) => {
        set((state) => ({
          items: state.items.filter((item) => !ids.includes(item.Id)),
        }));
      },

      applyDiscountToItems: (ids, porcentaje) => {
        const { items, listaPrecios } = get();
        set({
          items: items.map((item) => {
            if (!ids.includes(item.Id)) return item;
            
            const pl = item.PreciosLista?.find(p => Number(p.ListaPrecioId) === Number(listaPrecios));
            const precioBase = pl ? Number(pl.PrecioFinal) : Number(item.PrecioCosto || 0);
            const precioConDescuento = parseFloat((precioBase * (1 - porcentaje / 100)).toFixed(2));

            return {
              ...item,
              precioOverride: precioConDescuento,
              precio: precioConDescuento,
              subtotal: redondearCentavos(precioConDescuento * item.cantidad),
              porcentajeDescuentoAplicado: porcentaje,
              esPromo: false
            };
          }),
        });
      },

      addPago: (pago) => set((state) => ({ pagos: [...state.pagos, pago] })),
      removePago: (index) =>
        set((state) => ({
          pagos: state.pagos.filter((_, i) => i !== index),
        })),
      setPagos: (pagos) => set({ pagos }),

      cargarPedido: ({ pedido, cliente, items }) =>
        set({
          pedido,
          items,
          cliente,
          listaPrecios: cliente.ListaPrecioId || null,
          descuentoPorcentaje: 0,
          pagos: [],
        }),

      clearVenta: () =>
        set({
          pedido: null,
          items: [],
          cliente: CLIENTE_CONSUMIDOR_FINAL,
          tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
          listaPrecios: null,
          descuentoPorcentaje: 0,
          pagos: [],
        }),
    }),
    {
      name: "venta-storage",
      // Una venta guardada como Nota de Crédito (ya no se emite acá) vuelve
      // a Factura B
      merge: (guardado, actual) => {
        const estado = { ...actual, ...(guardado as Partial<typeof actual>) };
        if (estado.tipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO) {
          estado.tipoComprobante = TIPO_COMPROBANTE_VENTA.FACTURA_B;
        }
        return estado;
      },
      // Con un pedido en curso no se guarda nada: una recarga sin `?pedido` no
      // puede dejar un carrito de pedido sin su pedido
      partialize: (state) =>
        state.pedido
          ? {
              items: [],
              cliente: CLIENTE_CONSUMIDOR_FINAL,
              tipoComprobante: state.tipoComprobante,
              listaPrecios: null,
              descuentoPorcentaje: 0,
              pagos: [],
            }
          : {
        items: state.items,
        cliente: state.cliente,
        tipoComprobante: state.tipoComprobante,
        listaPrecios: state.listaPrecios,
        descuentoPorcentaje: state.descuentoPorcentaje,
        pagos: state.pagos,
      },
    },
  ),
);
