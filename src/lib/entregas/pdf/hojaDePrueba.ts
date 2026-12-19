/**
 * Datos de una hoja de carga para los tests de impresión (SPEC-PROV-008, T10).
 * Dos artículos y tres paradas: una a cobrar, una anticipada y una ya pagada.
 */
import type { DatosHojaDeCarga } from "../hoja";

export function hojaDePrueba(cambios: Partial<DatosHojaDeCarga> = {}): DatosHojaDeCarga {
  return {
    carga: {
      id: 3,
      numero: 15,
      fecha: "2026-12-15",
      estado: "ARMADO",
      deposito: { id: 1, nombre: "Depósito Central" },
      zona: { id: 2, nombre: "Zona Norte" },
      vehiculo: "Kangoo AB 123 CD",
      chofer: "Juan Pérez",
      observaciones: "Salir antes de las 8",
      fechaSalida: null,
      fechaCierre: null,
    },
    totalPorArticulo: [
      {
        articuloId: 1,
        codigo: 101,
        descripcion: "Coca-Cola 2,25 L",
        rubro: "Bebidas",
        ubicacion: "Pasillo 2",
        unidad: "Caja",
        cantidad: 18,
      },
      {
        articuloId: 2,
        codigo: 200,
        descripcion: "Yerba mate Ñandú 1 kg",
        rubro: "Almacén",
        ubicacion: null,
        unidad: "Unidad",
        cantidad: 7.5,
      },
    ],
    paradas: [
      {
        paradaId: 11,
        orden: 1,
        pedido: { id: 40, numero: "0012", numeroPedido: 12 },
        cliente: { id: 5, nombre: "Almacén Don José" },
        direccion: "Belgrano 456",
        localidad: "Godoy Cruz",
        telefono: "261 555-1234",
        comprobante: { id: 90, numero: "0001-00000123", tipo: "Factura B" },
        bultos: 12,
        renglones: [
          { detalleId: 1, articuloId: 1, descripcion: "Coca-Cola 2,25 L", unidad: "Caja", cantidadFacturada: 12 },
        ],
        condicionPago: "CONTRA_ENTREGA",
        montoACobrar: 124630,
        notas: "Tocar timbre dos veces",
        resultado: "PENDIENTE",
      },
      {
        paradaId: 12,
        orden: 2,
        pedido: { id: 41, numero: "0013", numeroPedido: 13 },
        cliente: { id: 6, nombre: "Kiosco La Esquina" },
        direccion: "San Martín 100",
        localidad: "Mendoza",
        telefono: null,
        comprobante: null,
        bultos: 5.5,
        renglones: [
          { detalleId: 2, articuloId: 2, descripcion: "Yerba mate Ñandú 1 kg", unidad: "Unidad", cantidadFacturada: 5.5 },
        ],
        condicionPago: "ANTICIPADO",
        montoACobrar: 0,
        notas: null,
        resultado: "PENDIENTE",
      },
      {
        paradaId: 13,
        orden: 3,
        pedido: { id: 42, numero: "0014", numeroPedido: 14 },
        cliente: { id: 7, nombre: "Despensa Lucía" },
        direccion: null,
        localidad: null,
        telefono: null,
        comprobante: { id: 91, numero: "00000025", tipo: "Presupuesto" },
        bultos: 3,
        renglones: [
          { detalleId: 3, articuloId: 2, descripcion: "Yerba mate Ñandú 1 kg", unidad: "Unidad", cantidadFacturada: 3 },
        ],
        condicionPago: "CTA_CTE",
        montoACobrar: 0,
        notas: null,
        resultado: "PENDIENTE",
      },
    ],
    ...cambios,
  };
}
