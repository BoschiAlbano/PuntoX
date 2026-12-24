/**
 * Los 8 estados fiscales visibles como filtro de base (SPEC-FISC-004 T1, PD4 y PD5).
 *
 * Es la versión para la base de `estadoVisibleDe()`: el listado filtra y cuenta con esto, el
 * chip se calcula con aquello. `estadoVisibleDb.test.ts` recorre todas las combinaciones y
 * exige que den lo mismo: si cambia una, tiene que cambiar la otra.
 */
import type { EstadoTecnicoFiscal, Prisma } from "../../../prisma/generated/prisma";
import { TIPOS_COMPROBANTE_FISCAL } from "@/lib/constants/afip";
import { estadoVisibleDe, type EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";

export interface ContextoEstadoDb {
  /** El comercio emite con ARCA (plan, certificado y configuración). */
  arcaActiva: boolean;
  ahora: Date;
}

type WhereFe = Prisma.FacturaElectronicaWhereInput;

const FISCALES: number[] = [...TIPOS_COMPROBANTE_FISCAL];

/** Autorizada con CAE: manda sobre cualquier subestado. */
const CON_CAE: WhereFe = { Estado: "AUTORIZADO", CAE: { gt: "" } };

const SIN_CAE: WhereFe = {
  OR: [{ Estado: { not: "AUTORIZADO" } }, { CAE: null }, { CAE: "" }],
};

const conSubestado = (...estados: EstadoTecnicoFiscal[]): WhereFe => ({
  AND: [SIN_CAE, { EstadoTecnico: { in: estados } }],
});

/** El turno de la serie sigue vivo: la solicitud se está ejecutando ahora. */
const turnoVivo = (ahora: Date): WhereFe => ({
  IntentoVigente: { is: { SerieFiscal: { is: { LeaseExpiraEn: { gt: ahora } } } } },
});

/** El turno venció, se liberó o no hay registro de él. */
const turnoVencido = (ahora: Date): WhereFe => ({
  OR: [
    { IntentoVigente: { is: null } },
    { IntentoVigente: { is: { SerieFiscal: { is: null } } } },
    { IntentoVigente: { is: { SerieFiscal: { is: { LeaseExpiraEn: null } } } } },
    { IntentoVigente: { is: { SerieFiscal: { is: { LeaseExpiraEn: { lte: ahora } } } } } },
  ],
});

/** Histórico que quedó pendiente con número: pudo haber salido a ARCA. */
const HISTORICO_CON_ENVIO_POSIBLE: WhereFe = {
  AND: [
    conSubestado("HISTORICO_SIN_EVIDENCIA"),
    { Estado: "PENDIENTE" },
    { CbteNumero: { not: null } },
  ],
};

const HISTORICO_SIN_ENVIO: WhereFe = {
  AND: [
    conSubestado("HISTORICO_SIN_EVIDENCIA"),
    { OR: [{ Estado: { not: "PENDIENTE" } }, { CbteNumero: null }] },
  ],
};

const conFe = (fe: WhereFe): Prisma.ComprobanteWhereInput => ({ FacturaElectronica: { is: fe } });

/** Comprobantes cuyo estado visible es `estado`. */
export function whereEstadoVisible(
  estado: EstadoVisibleFiscal,
  { arcaActiva, ahora }: ContextoEstadoDb,
): Prisma.ComprobanteWhereInput {
  switch (estado) {
    case "Sí":
      return conFe({ OR: [CON_CAE, conSubestado("AUTORIZADO")] });
    case "Pendiente":
      return conFe(conSubestado("PENDIENTE_PROCESAMIENTO"));
    case "Procesando":
      return conFe({ AND: [conSubestado("SOLICITANDO"), turnoVivo(ahora)] });
    case "Rechazada":
      return conFe(conSubestado("RECHAZO_ARCA_CONFIRMADO"));
    case "Por verificar":
      return conFe({
        OR: [
          conSubestado("RESULTADO_INCIERTO"),
          { AND: [conSubestado("SOLICITANDO"), turnoVencido(ahora)] },
          HISTORICO_CON_ENVIO_POSIBLE,
        ],
      });
    case "Inconsistente":
      return conFe(conSubestado("INCONSISTENTE"));
    case "No": {
      const conRegistro = conFe({
        OR: [conSubestado("NO_SOLICITADA", "ERROR_PREVALIDACION"), HISTORICO_SIN_ENVIO],
      });
      if (!arcaActiva) return conRegistro;
      return {
        OR: [
          conRegistro,
          { FacturaElectronica: { is: null }, TipoComprobante: { in: FISCALES } },
        ],
      };
    }
    case "No aplica":
      return {
        OR: [
          conFe(conSubestado("NO_FISCAL", "HISTORICO_OTRA_MODALIDAD")),
          arcaActiva
            ? { FacturaElectronica: { is: null }, TipoComprobante: { notIn: FISCALES } }
            : { FacturaElectronica: { is: null } },
        ],
      };
  }
}

/** Lo que hay que traer de la factura electrónica para `estadoVisibleDeFila`. */
export const SELECT_FE_ESTADO = {
  Estado: true,
  EstadoTecnico: true,
  CAE: true,
  CbteNumero: true,
  IntentoVigente: { select: { SerieFiscal: { select: { LeaseExpiraEn: true } } } },
} satisfies Prisma.FacturaElectronicaSelect;

export interface FilaParaEstado {
  TipoComprobante: number;
  FacturaElectronica: {
    Estado: string;
    EstadoTecnico: string | null;
    CAE: string | null;
    CbteNumero: number | null;
    IntentoVigente?: { SerieFiscal: { LeaseExpiraEn: Date | null } | null } | null;
  } | null;
}

/** Estado visible de una fila leída con `SELECT_FE_ESTADO`, mirando si el turno sigue vivo. */
export function estadoVisibleDeFila(
  fila: FilaParaEstado,
  { arcaActiva, ahora }: ContextoEstadoDb,
): EstadoVisibleFiscal {
  const fe = fila.FacturaElectronica;
  const vence = fe?.IntentoVigente?.SerieFiscal?.LeaseExpiraEn;
  return estadoVisibleDe(fe, {
    requiereArca: arcaActiva && FISCALES.includes(fila.TipoComprobante),
    leaseVigente: !!vence && vence.getTime() > ahora.getTime(),
  });
}
