/**
 * Reglas que se controlan antes de guardar una venta (POST /api/comprobantes).
 */
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import {
  CBTE_TIPO_AFIP,
  condicionIvaAfipDesdeDescripcion,
  letraValidaParaReceptor,
} from "@/lib/constants/afip";
import { esCuitValido, normalizarDocumento } from "@/lib/validations/documento";

const FACTURAS: number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
];

interface ConfiguracionStock {
  FacturaDescuentaStock?: boolean | null;
  PresupuestoDescuentaStock?: boolean | null;
  RemitoDescuentaStock?: boolean | null;
}

/**
 * ¿El comprobante descuenta stock? Las tres facturas siguen la opción de
 * facturas; presupuestos y remitos, la suya. Antes, por la renumeración de
 * los tipos, la Factura B seguía la opción de presupuestos y la C la de
 * remitos.
 */
export function comprobanteDescuentaStock(
  tipoComprobante: number,
  configuracion: ConfiguracionStock | null | undefined,
): boolean {
  if (!configuracion) return false;
  if (FACTURAS.includes(tipoComprobante)) {
    return !!configuracion.FacturaDescuentaStock;
  }
  if (tipoComprobante === TIPO_COMPROBANTE_VENTA.PRESUPUESTO) {
    return !!configuracion.PresupuestoDescuentaStock;
  }
  if (tipoComprobante === TIPO_COMPROBANTE_VENTA.REMITO) {
    return !!configuracion.RemitoDescuentaStock;
  }
  return false;
}

/**
 * Error que impide hacer una Factura A a este cliente, o null si puede.
 * La Factura A va a Responsables Inscriptos y monotributistas (RG 5003) e
 * identifica al receptor con su CUIT: sin estos datos ARCA la rechaza y la
 * venta quedaba guardada sin CAE hasta corregir el cliente.
 * `cliente` null = Consumidor Final.
 */
export function errorClienteFacturaA(
  cliente: { documento?: string | null; condicionIva?: string | null } | null,
): string | null {
  const condicion = condicionIvaAfipDesdeDescripcion(cliente?.condicionIva);
  if (!letraValidaParaReceptor(CBTE_TIPO_AFIP.FACTURA_A, condicion)) {
    return "La Factura A es solo para clientes Responsables Inscriptos o monotributistas. Elegí el cliente o emití una Factura B.";
  }
  if (!esCuitValido(normalizarDocumento(cliente?.documento ?? ""))) {
    return "Para hacer una Factura A, el cliente necesita un CUIT válido. Cargalo en Clientes (campo DNI / CUIT) y confirmá la venta de nuevo.";
  }
  return null;
}
