/** Representaciones armadas a mano para los tests del PDF (sin base de datos). */
import type {
  RenglonRepresentacion,
  RepresentacionComprobante,
} from "../representacion";

/** Una Factura B a Consumidor Final con un renglón, sin CAE. */
export function representacionDePrueba(
  extra: Partial<RepresentacionComprobante> = {},
): RepresentacionComprobante {
  return {
    comprobanteId: 1,
    tipo: "FACTURA",
    letra: "B",
    codigoArca: 6,
    puntoVenta: null,
    numero: 1,
    numeroCompleto: "00000001",
    fecha: "2026-12-03",
    datos: {
      version: 1,
      tomadaEn: "2026-12-03T15:00:00.000Z",
      origen: "EMISION",
      emisor: {
        razonSocial: "Pérez Muñoz S.R.L.",
        nombreFantasia: "Almacén Don Ñandú",
        cuit: "30712345678",
        condicionIva: "IVA Responsable Inscripto",
        ingresosBrutos: "901-123456-7",
        inicioActividades: "2018-03-01",
        domicilio: "Av. San Martín 1234, Mendoza",
        telefono: null,
      },
      sucursal: null,
      receptor: null,
      leyendaFiscal: null,
      pie: null,
    },
    renglones: [renglonDePrueba(1)],
    condicionVenta: "Contado",
    totales: { subtotal: 1210, descuento: 0, total: 1210, netoGravado: null, iva: null },
    arca: null,
    leyendaFiscal: null,
    leyendaNoValida: null,
    referencia: null,
    pie: null,
    logo: null,
    ...extra,
  };
}

export function renglonDePrueba(n: number): RenglonRepresentacion {
  return {
    codigo: `P-${String(n).padStart(3, "0")}`,
    descripcion: `Artículo de prueba ${n}`,
    cantidad: 1,
    precioUnitario: 1210,
    alicuota: 21,
    subtotal: 1210,
  };
}

/** Bloque de ARCA de una factura autorizada. */
export const ARCA_DE_PRUEBA = {
  cae: "75481234567890",
  vencimientoCae: "2026-12-13",
  urlQr: "https://www.afip.gob.ar/fe/qr/?p=eyJ2ZXIiOjF9",
};
