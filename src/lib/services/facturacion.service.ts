/**
 * Servicio orquestador de facturación electrónica.
 * Coordina la creación de comprobantes locales con la autorización ARCA.
 */

import prisma from "@/DB/prisma";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import {
  getArcaConfig,
  getPuntoVentaSucursal,
  getUltimoComprobanteAutorizado,
  autorizarVoucher,
  interpretarErrorArca,
  type ArcaConfig,
  type VoucherData,
  type AutorizarComprobanteResult,
} from "./arca.service";
import {
  TIPO_COMPROBANTE_LOCAL_A_AFIP,
  CBTE_TIPO_AFIP,
  CONCEPTO_AFIP,
  MONEDA_LOCAL_A_AFIP,
  PORCENTAJE_IVA_A_AFIP,
  ESTADO_FACTURA_ELECTRONICA,
  RESULTADO_AFIP,
  DOC_TIPO_AFIP,
  CONDICION_IVA_AFIP,
  condicionIvaAfipDesdeDescripcion,
  esCondicionMonotributo,
  letraValidaParaReceptor,
  requiereAutorizacionAfip,
  getCbteTipoNotaCredito,
  getCbteTipoNotaDebito,
} from "@/lib/constants/afip";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";

/**
 * Vuelve a tomar la foto de impresión una vez guardado el CAE, para que el
 * comprobante quede con los datos fiscales. Si falla, solo se registra: nunca
 * se pierde ni se revierte el CAE por la foto.
 */
async function retomarFotoTrasAutorizar(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<void> {
  try {
    await tomarFotoComprobante(prisma, comprobanteId, tenantId);
  } catch (error) {
    console.error(
      `[datosImpresion] No se pudo retomar la foto del comprobante ${comprobanteId} tras autorizarlo:`,
      error,
    );
  }
}

// Interface for the comprobante data we need from the existing system
interface ComprobanteConDetalle {
  Id: bigint;
  TenantId: bigint;
  SucursalId: bigint | null;
  TipoComprobante: number;
  Numero: number;
  Fecha: Date;
  SubTotal: any; // Decimal
  Total: any; // Decimal
  Iva21: any; // Decimal
  Iva105: any; // Decimal
  Descuento: any; // Decimal
  Comprobante_Factura?: {
    ClienteId: bigint;
    Persona_Cliente: {
      CondicionIvaId: bigint;
      CondicionIva?: {
        Descripcion: string;
      };
      Persona: {
        Dni: string | null;
      };
    };
  } | null;
  // Presente solo cuando el comprobante es una Nota de Crédito: apunta a la
  // factura que se está acreditando (para tomar su cliente y verificar que
  // ya haya sido autorizada por AFIP antes de declarar la NC).
  Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante?: {
    ComprobanteId: bigint;
    Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: FacturaAsociada;
  } | null;
  // Igual, cuando el comprobante es una Nota de Débito.
  Comprobante_NotaDebito?: {
    ComprobanteId: bigint;
    FacturaAsociada: FacturaAsociada;
  } | null;
  DetalleComprobante: Array<{
    Cantidad: any;
    Precio: any;
    SubTotal: any;
    /** Alícuota del renglón (%). */
    Iva: any;
    /** Null en renglones sin artículo (concepto de una Nota de Débito). */
    Articulo: {
      Iva: {
        Porcentaje: any;
      };
    } | null;
  }>;
}

/** Factura que corrige una Nota de Crédito o de Débito. */
interface FacturaAsociada {
  TipoComprobante: number;
  Comprobante_Factura?: {
    ClienteId: bigint;
    Persona_Cliente: {
      CondicionIvaId: bigint;
      CondicionIva?: {
        Descripcion: string;
      };
      Persona: {
        Dni: string | null;
      };
    };
  } | null;
  FacturaElectronica?: {
    Estado: string;
    PuntoVenta: number;
    CbteNumero: number;
  } | null;
}

/**
 * Si el comprobante es una Nota de Crédito o de Débito, devuelve los datos de
 * la factura que corrige (tipo, cliente, y su FacturaElectronica ya
 * autorizada por AFIP). Devuelve null para cualquier otro tipo, o si la nota
 * no tiene la relación cargada.
 */
function resolverFacturaAsociada(
  comprobante: ComprobanteConDetalle,
): FacturaAsociada | null {
  return (
    comprobante.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
      ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante ??
    comprobante.Comprobante_NotaDebito?.FacturaAsociada ??
    null
  );
}

/** Include de Prisma con lo que hace falta de la factura asociada. */
const INCLUDE_FACTURA_ASOCIADA = {
  Comprobante_Factura: {
    include: {
      Persona_Cliente: {
        include: {
          Persona: { select: { Dni: true } },
          CondicionIva: { select: { Descripcion: true } },
        },
      },
    },
  },
  FacturaElectronica: {
    select: { Estado: true, PuntoVenta: true, CbteNumero: true },
  },
} as const;

/**
 * Verifica si la facturación electrónica está habilitada para un tenant.
 */
export async function isFacturacionElectronicaHabilitada(
  tenantId: bigint,
): Promise<boolean> {
  const [config, incluyeAFIP] = await Promise.all([
    prisma.configuracion.findFirst({
      where: {
        TenantId: tenantId,
        EstaEliminado: false,
      },
      select: {
        AfipHabilitado: true,
        AfipCertificado: true,
        AfipClavePrivada: true,
      },
    }),
    planIncluyeAFIP(Number(tenantId)),
  ]);

  if (!incluyeAFIP) return false;

  return !!(
    config?.AfipHabilitado &&
    config?.AfipCertificado &&
    config?.AfipClavePrivada
  );
}

/**
 * Autoriza un comprobante existente contra ARCA.
 * Este es el flujo principal que se llama desde la creación de comprobantes.
 */
export async function autorizarComprobante(
  comprobanteId: bigint,
  tenantId: bigint,
  sucursalId: bigint,
): Promise<AutorizarComprobanteResult> {
  // 1. Obtener configuración ARCA
  const arcaConfig = await getArcaConfig(tenantId);
  if (!arcaConfig) {
    return {
      success: false,
      errores:
        "La facturación electrónica no está configurada. Configure el certificado AFIP en Configuración → Fiscal.",
    };
  }

  // 2. Obtener punto de venta de la sucursal
  const puntoVenta = await getPuntoVentaSucursal(tenantId, sucursalId);
  if (!puntoVenta) {
    return {
      success: false,
      errores:
        "La sucursal no tiene un Punto de Venta AFIP asignado. Configure el PDV en Configuración → Fiscal.",
    };
  }

  // 3. Obtener datos del comprobante con sus detalles
  const comprobante = (await prisma.comprobante.findFirst({
    where: {
      Id: comprobanteId,
      TenantId: tenantId,
      EstaEliminado: false,
    },
    include: {
      Comprobante_Factura: {
        include: {
          Persona_Cliente: {
            include: {
              Persona: {
                select: { Dni: true },
              },
              CondicionIva: {
                select: { Descripcion: true },
              },
            },
          },
        },
      },
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        include: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            include: INCLUDE_FACTURA_ASOCIADA,
          },
        },
      },
      Comprobante_NotaDebito: {
        include: { FacturaAsociada: { include: INCLUDE_FACTURA_ASOCIADA } },
      },
      DetalleComprobante: {
        where: { EstaEliminado: false },
        include: {
          Articulo: {
            include: {
              Iva: true,
            },
          },
        },
      },
    },
  })) as unknown as ComprobanteConDetalle | null;

  if (!comprobante) {
    return {
      success: false,
      errores: "Comprobante no encontrado.",
    };
  }

  // 4. Determinar tipo de comprobante AFIP
  // Las notas de crédito y débito no tienen un código AFIP propio: la letra
  // (A/B/C) depende de la factura que corrigen.
  const esNotaCredito =
    comprobante.TipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO;
  const esNotaDebito =
    comprobante.TipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO;
  const facturaAsociada = resolverFacturaAsociada(comprobante);

  let cbteTipoAfip: number | undefined;
  if (esNotaCredito || esNotaDebito) {
    const nombreNota = esNotaCredito ? "Nota de Crédito" : "Nota de Débito";
    if (!facturaAsociada) {
      return {
        success: false,
        errores: `Esta ${nombreNota} no tiene una factura asociada registrada.`,
      };
    }
    cbteTipoAfip =
      (esNotaCredito
        ? getCbteTipoNotaCredito(facturaAsociada.TipoComprobante)
        : getCbteTipoNotaDebito(facturaAsociada.TipoComprobante)) ?? undefined;
    if (!cbteTipoAfip) {
      return {
        success: false,
        errores: `La factura asociada (tipo ${facturaAsociada.TipoComprobante}) no admite ${nombreNota} electrónica.`,
      };
    }
    if (facturaAsociada.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO) {
      return {
        success: false,
        errores: `No se puede emitir la ${nombreNota} electrónica: la factura asociada no fue autorizada por AFIP.`,
      };
    }
  } else {
    cbteTipoAfip = TIPO_COMPROBANTE_LOCAL_A_AFIP[comprobante.TipoComprobante];
  }

  if (!cbteTipoAfip) {
    return {
      success: false,
      errores: `Tipo de comprobante local ${comprobante.TipoComprobante} no tiene mapeo AFIP.`,
    };
  }

  // Revisar si ya existe un registro de FacturaElectronica
  let facturaElectronica = await prisma.facturaElectronica.findUnique({
    where: { ComprobanteId: comprobanteId },
  });

  if (
    facturaElectronica?.CAE &&
    facturaElectronica.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
  ) {
    return {
      success: true,
      cae: facturaElectronica.CAE,
      caeFchVto: facturaElectronica.CAEFchVto?.toISOString() || undefined,
      cbteNumero: facturaElectronica.CbteNumero,
      resultado: RESULTADO_AFIP.APROBADO,
      facturaElectronicaId: facturaElectronica.Id,
    };
  }

  // 5. Obtener último número autorizado por ARCA
  let ultimoNumero: number;
  try {
    ultimoNumero = await getUltimoComprobanteAutorizado(
      arcaConfig,
      puntoVenta,
      cbteTipoAfip,
    );
  } catch (error: any) {
    return {
      success: false,
      errores: `Error al consultar último comprobante ARCA: ${error.message}`,
    };
  }

  // =========================================================================
  // PREVENCIÓN DE FALSOS NEGATIVOS (Recuperación de CAE)
  // =========================================================================
  if (
    facturaElectronica &&
    facturaElectronica.Estado === ESTADO_FACTURA_ELECTRONICA.PENDIENTE
  ) {
    if (ultimoNumero >= facturaElectronica.CbteNumero) {
      // AFIP procesó algún comprobante posterior al que intentamos, o el mismo.
      // Importamos getVoucherInfo dinámicamente si no está (aunque lo agregamos en arca.service)
      const { getVoucherInfo } = await import("./arca.service");
      let voucherInfo;
      try {
        voucherInfo = await getVoucherInfo(
          arcaConfig,
          puntoVenta,
          cbteTipoAfip,
          facturaElectronica.CbteNumero,
        );
      } catch {
        // No sabemos si el comprobante es nuestro: la FE queda PENDIENTE (no
        // se borra ni se reemite) hasta poder verificarlo (FIS-01b)
        return {
          success: false,
          errores:
            "No se pudo verificar en ARCA si el comprobante ya fue autorizado. Reintentá en unos minutos.",
          facturaElectronicaId: facturaElectronica.Id,
        };
      }

      // Es nuestro si coinciden ImpTotal, DocTipo y DocNro con la FE guardada
      const resultGet = voucherInfo?.ResultGet;
      const impTotalAfip = resultGet?.ImpTotal;
      const codAutorizacion = resultGet?.CodAutorizacion;
      const fchVto = resultGet?.FchVto;
      const esNuestro =
        impTotalAfip != null &&
        Number(impTotalAfip) === Number(comprobante.Total) &&
        resultGet?.DocTipo != null &&
        Number(resultGet.DocTipo) === Number(facturaElectronica.DocTipo) &&
        resultGet?.DocNro != null &&
        Number(resultGet.DocNro) === Number(facturaElectronica.DocNro);

      if (esNuestro && codAutorizacion) {
        // ¡Era nuestro! Recuperamos el CAE.
        facturaElectronica = await prisma.facturaElectronica.update({
          where: { Id: facturaElectronica.Id },
          data: {
            CAE: codAutorizacion,
            CAEFchVto: fchVto ? parseFechaAfip(fchVto) : null,
            Estado: ESTADO_FACTURA_ELECTRONICA.AUTORIZADO,
            Resultado: RESULTADO_AFIP.APROBADO,
            Observaciones: "CAE Recuperado por sistema (Falso Negativo)",
            ResponseXml: JSON.stringify(voucherInfo),
          },
        });

        await retomarFotoTrasAutorizar(comprobanteId, tenantId);

        return {
          success: true,
          cae: codAutorizacion,
          caeFchVto: fchVto,
          cbteNumero: facturaElectronica.CbteNumero,
          resultado: RESULTADO_AFIP.APROBADO,
          observaciones: "CAE Recuperado por sistema (Falso Negativo)",
          facturaElectronicaId: facturaElectronica.Id,
        };
      }
    }
  }

  // 6. Limpiar FE stale y preparar nuevo número
  // Si existe una FE previa no autorizada para este comprobante, eliminarla
  if (
    facturaElectronica &&
    facturaElectronica.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
  ) {
    await prisma.facturaElectronicaIva.deleteMany({
      where: { FacturaElectronicaId: facturaElectronica.Id },
    });
    await prisma.facturaElectronica.delete({
      where: { Id: facturaElectronica.Id },
    });
    facturaElectronica = null;
  }
  const nuevoNumero = ultimoNumero + 1;

  // Eliminar FEs huérfanas de otros comprobantes que ocupen este número
  const feConflicto = await prisma.facturaElectronica.findFirst({
    where: {
      TenantId: tenantId,
      PuntoVenta: puntoVenta,
      CbteTipo: cbteTipoAfip,
      CbteNumero: nuevoNumero,
      Estado: { not: ESTADO_FACTURA_ELECTRONICA.AUTORIZADO },
    },
  });
  if (feConflicto) {
    await prisma.facturaElectronicaIva.deleteMany({
      where: { FacturaElectronicaId: feConflicto.Id },
    });
    await prisma.facturaElectronica.delete({
      where: { Id: feConflicto.Id },
    });
  }
  const voucherData = prepararDatosAfip(
    comprobante,
    cbteTipoAfip,
    puntoVenta,
    nuevoNumero,
    arcaConfig.cuit,
    facturaAsociada,
  );

  // Los comprobantes A identifican al receptor con CUIT: sin él ARCA los
  // rechaza con un mensaje poco claro
  const esComprobanteA = (
    [
      CBTE_TIPO_AFIP.FACTURA_A,
      CBTE_TIPO_AFIP.NOTA_DEBITO_A,
      CBTE_TIPO_AFIP.NOTA_CREDITO_A,
    ] as number[]
  ).includes(cbteTipoAfip);
  // La letra tiene que corresponder a la condición del cliente (RG 5616):
  // si no, ARCA rechaza con el error 10243, poco claro para el usuario.
  if (!letraValidaParaReceptor(cbteTipoAfip, voucherData.CondicionIVAReceptorId)) {
    const esMonotributo = esCondicionMonotributo(voucherData.CondicionIVAReceptorId);
    return {
      success: false,
      errores: esComprobanteA
        ? "El comprobante A es solo para clientes Responsables Inscriptos o monotributistas. Revisá la condición de IVA del cliente o emití un comprobante B."
        : esMonotributo
          ? "A un cliente monotributista le corresponde un comprobante A (RG 5003). Cambiá el tipo de comprobante y reprocesalo desde Caja."
          : "A un cliente Responsable Inscripto le corresponde un comprobante A. Cambiá el tipo de comprobante y reprocesalo desde Caja.",
    };
  }

  if (esComprobanteA && voucherData.DocTipo !== DOC_TIPO_AFIP.CUIT) {
    return {
      success: false,
      errores:
        "Los comprobantes A requieren el CUIT del cliente. Cargalo en Clientes y reprocesá el comprobante desde Caja.",
    };
  }

  // 7. GUARDAR COMO PENDIENTE ANTES DE ENVIAR A ARCA (Protección contra cortes)
  if (facturaElectronica) {
    facturaElectronica = await prisma.facturaElectronica.update({
      where: { Id: facturaElectronica.Id },
      data: {
        CbteNumero: nuevoNumero,
        Estado: ESTADO_FACTURA_ELECTRONICA.PENDIENTE,
        Reprocesado: true,
        RequestXml: JSON.stringify(voucherData),
        Observaciones: null,
      },
    });
  } else {
    facturaElectronica = await prisma.facturaElectronica.create({
      data: {
        TenantId: tenantId,
        ComprobanteId: comprobanteId,
        SucursalId: sucursalId,
        CbteTipo: cbteTipoAfip,
        CbteNumero: nuevoNumero,
        PuntoVenta: puntoVenta,
        Concepto: CONCEPTO_AFIP.PRODUCTOS,
        DocTipo: voucherData.DocTipo,
        DocNro: String(voucherData.DocNro),
        ImpTotal: Number(comprobante.Total),
        ImpNeto: voucherData.ImpNeto,
        ImpIva: voucherData.ImpIVA,
        ImpTrib: 0,
        ImpOpEx: 0,
        ImpTotConc: 0,
        MonId: voucherData.MonId,
        MonCotiz: voucherData.MonCotiz,
        Estado: ESTADO_FACTURA_ELECTRONICA.PENDIENTE,
        RequestXml: JSON.stringify(voucherData),
        Detalles: {
          create: (voucherData.Iva || []).map((iva) => ({
            IvaAfipId: iva.Id,
            BaseImponible: iva.BaseImp,
            Importe: iva.Importe,
          })),
        },
      },
    });
  }

  // 8. Llamar a ARCA con Try-Catch para que nunca falle arrojando un throw
  let resultado;
  try {
    resultado = await autorizarVoucher(arcaConfig, voucherData);
  } catch (error: any) {
    // Resultado incierto: la FE sigue PENDIENTE y el error queda en Observaciones
    // para que el reintento consulte a ARCA antes de emitir otro número (FIS-01)
    const mensaje = interpretarErrorArca(error.message);
    await prisma.facturaElectronica.update({
      where: { Id: facturaElectronica.Id },
      data: { Observaciones: mensaje },
    });
    return {
      success: false,
      errores: `Error de conexión con ARCA/AFIP: ${mensaje}. El comprobante quedó PENDIENTE de verificación en ARCA.`,
      facturaElectronicaId: facturaElectronica.Id,
    };
  }

  // 9. Actualizar registro final con la respuesta
  facturaElectronica = await prisma.facturaElectronica.update({
    where: { Id: facturaElectronica.Id },
    data: {
      CAE: resultado.CAE || null,
      CAEFchVto: resultado.CAEFchVto
        ? parseFechaAfip(resultado.CAEFchVto)
        : null,
      Estado:
        resultado.Resultado === RESULTADO_AFIP.APROBADO
          ? ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
          : ESTADO_FACTURA_ELECTRONICA.RECHAZADO,
      Resultado: resultado.Resultado,
      Observaciones: resultado.Observaciones || resultado.Errores || null,
      ResponseXml: JSON.stringify(resultado),
    },
  });

  const success = resultado.Resultado === RESULTADO_AFIP.APROBADO;

  // Solo si fue aprobado: un rechazo no cambia los datos fiscales
  if (success) {
    await retomarFotoTrasAutorizar(comprobanteId, tenantId);
  }

  return {
    success,
    cae: resultado.CAE || undefined,
    caeFchVto: resultado.CAEFchVto || undefined,
    cbteNumero: nuevoNumero,
    resultado: resultado.Resultado,
    observaciones: resultado.Observaciones,
    errores: resultado.Errores,
    facturaElectronicaId: facturaElectronica.Id,
  };
}

/**
 * Prepara los datos del comprobante en el formato que requiere ARCA (WSFEv1).
 */
function prepararDatosAfip(
  comprobante: ComprobanteConDetalle,
  cbteTipoAfip: number,
  puntoVenta: number,
  cbteNumero: number,
  cuitEmisor: number,
  facturaAsociada: FacturaAsociada | null,
): VoucherData {
  // Determinar documento del receptor
  let docTipo: number = DOC_TIPO_AFIP.SIN_IDENTIFICAR;
  let docNro = 0;

  // El cliente de una Nota de Crédito o de Débito es el mismo de la factura
  // que corrige: la nota en sí no tiene Comprobante_Factura propio.
  const clienteData =
    comprobante.Comprobante_Factura?.Persona_Cliente ??
    facturaAsociada?.Comprobante_Factura?.Persona_Cliente;
  // Código de la tabla de ARCA (RG 5616): sin condición cargada, consumidor final
  const condicionIva: number = condicionIvaAfipDesdeDescripcion(
    clienteData?.CondicionIva?.Descripcion,
  );

  const esConsumidorFinal =
    condicionIva === CONDICION_IVA_AFIP.CONSUMIDOR_FINAL;

  // Para Consumidor Final: DocTipo=99, DocNro=0 (sin identificar)
  // ARCA rechaza si se envía DNI/CUIT con condición Consumidor Final
  if (!esConsumidorFinal && clienteData?.Persona?.Dni) {
    const dni = clienteData.Persona.Dni.replace(/[^\d]/g, "");
    if (dni.length === 11) {
      docTipo = DOC_TIPO_AFIP.CUIT;
      docNro = Number(dni);
    } else if (dni.length >= 7 && dni.length <= 8) {
      docTipo = DOC_TIPO_AFIP.DNI;
      docNro = Number(dni);
    }
  }

  // Fecha YYYYMMDD: el día del comprobante en hora Argentina (el servidor está
  // en UTC y una venta de las 22 h caía al día siguiente). Es la misma función
  // que usa el QR, así que siempre coinciden.
  const cbteFch = diaComprobante(comprobante.Fecha).replace(/-/g, ""); // "20260623"

  // ImpTotal viene del comprobante (precio con IVA incluido y ya con el
  // descuento aplicado)
  const total = redondear(Number(comprobante.Total));

  // Importe con IVA de cada alícuota, según los renglones
  const porAlicuota = new Map<number, { porcentaje: number; bruto: number }>();
  let sumaRenglones = 0;
  let todosConAlicuota = true;

  for (const detalle of comprobante.DetalleComprobante) {
    // Renglón sin artículo (concepto de una Nota de Débito): la alícuota
    // está guardada en el propio renglón.
    const porcentaje = Number(detalle.Articulo?.Iva.Porcentaje ?? detalle.Iva);
    const afipIvaId = PORCENTAJE_IVA_A_AFIP[porcentaje.toString()];
    const subtotal = Number(detalle.SubTotal);
    sumaRenglones += subtotal;

    if (afipIvaId) {
      const grupo = porAlicuota.get(afipIvaId) || { porcentaje, bruto: 0 };
      grupo.bruto += subtotal;
      porAlicuota.set(afipIvaId, grupo);
    } else {
      todosConAlicuota = false;
    }
  }

  // El descuento del comprobante se reparte en proporción entre las
  // alícuotas: ARCA exige que neto + IVA sea igual al total.
  const factor = sumaRenglones > 0 ? total / sumaRenglones : 1;
  const grupos = Array.from(porAlicuota.entries()).map(([id, g]) => ({
    id,
    porcentaje: g.porcentaje,
    bruto: redondear(g.bruto * factor),
  }));
  if (todosConAlicuota && grupos.length > 0) {
    // Los centavos de redondeo van a la alícuota de mayor importe
    const diferencia = redondear(
      total - grupos.reduce((acc, g) => acc + g.bruto, 0),
    );
    const mayor = grupos.reduce((a, b) => (b.bruto > a.bruto ? b : a));
    mayor.bruto = redondear(mayor.bruto + diferencia);
  }

  const ivaArray = grupos.map((g) => {
    const baseImp = redondear(g.bruto / (1 + g.porcentaje / 100));
    return { Id: g.id, BaseImp: baseImp, Importe: redondear(g.bruto - baseImp) };
  });

  // ImpNeto = suma de BaseImp
  const impNeto = redondear(ivaArray.reduce((acc, iva) => acc + iva.BaseImp, 0));

  // ImpIVA = suma exacta de Importe (mismo valor que ARCA va a validar)
  const impIvaTotal = redondear(
    ivaArray.reduce((acc, iva) => acc + iva.Importe, 0),
  );

  /**
   * Factura C (CbteTipo 11, 12, 13): el emisor es monotributista.
   * AFIP exige ImpIVA = 0, ImpNeto = ImpTotal y sin array Iva.
   * Factura A/B: se discrimina IVA normalmente.
   */
  const esComprobanteC = [
    CBTE_TIPO_AFIP.FACTURA_C,
    CBTE_TIPO_AFIP.NOTA_DEBITO_C,
    CBTE_TIPO_AFIP.NOTA_CREDITO_C,
  ].includes(cbteTipoAfip as any);

  const data: VoucherData = {
    CantReg: 1,
    PtoVta: puntoVenta,
    CbteTipo: cbteTipoAfip,
    Concepto: CONCEPTO_AFIP.PRODUCTOS,
    DocTipo: docTipo,
    DocNro: docNro,
    CbteDesde: cbteNumero,
    CbteHasta: cbteNumero,
    CbteFch: cbteFch,
    ImpTotal: total,
    ImpTotConc: 0,
    ImpNeto: esComprobanteC ? total : impNeto,
    ImpOpEx: 0,
    ImpIVA: esComprobanteC ? 0 : impIvaTotal,
    ImpTrib: 0,
    MonId: "PES",
    MonCotiz: 1,
    CondicionIVAReceptorId: condicionIva,
  };

  // Array Iva solo para Factura A/B (comprobantes con IVA discriminado)
  if (!esComprobanteC && ivaArray.length > 0) {
    data.Iva = ivaArray;
  }

  // Comprobantes asociados: obligatorio para Notas de Crédito y Débito,
  // referencia a la factura que se corrige con el PtoVta/Nro con los que
  // ARCA ya la autorizó (no el número interno del sistema). OJO: "Tipo" acá
  // es el código AFIP de la FACTURA original (ej. 11 = Factura C), no el de
  // la Nota de Crédito (ej. 13 = NC-C) — son campos distintos aunque ambos
  // salgan del mismo tipo local de comprobante.
  if (facturaAsociada?.FacturaElectronica) {
    const cbteTipoFacturaAsociada =
      TIPO_COMPROBANTE_LOCAL_A_AFIP[facturaAsociada.TipoComprobante];
    data.CbtesAsoc = [
      {
        Tipo: cbteTipoFacturaAsociada,
        PtoVta: facturaAsociada.FacturaElectronica.PuntoVenta,
        Nro: facturaAsociada.FacturaElectronica.CbteNumero,
        Cuit: String(cuitEmisor),
      },
    ];
  }

  return data;
}

/** Redondea a centavos. */
function redondear(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/**
 * Parsea una fecha en formato AFIP (YYYYMMDD) a Date.
 */
function parseFechaAfip(fechaStr: string): Date {
  if (!fechaStr || fechaStr.length !== 8) {
    return new Date();
  }
  const year = parseInt(fechaStr.substring(0, 4));
  const month = parseInt(fechaStr.substring(4, 6)) - 1; // 0-indexed
  const day = parseInt(fechaStr.substring(6, 8));
  return new Date(year, month, day);
}
