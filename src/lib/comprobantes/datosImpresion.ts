/**
 * Foto de los datos que se imprimen en un comprobante de venta (SPEC-COMP-001).
 *
 * Al emitir (y al autorizar en ARCA) se guarda en `Comprobante.DatosImpresion`
 * lo que hoy se leía "en vivo": comercio, sucursal, cliente, leyenda y pie.
 * Los comprobantes viejos (sin foto) se arman con los datos actuales.
 */
import { z } from "zod";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import type { TransactionClient } from "@/lib/services/comprobantes";
import {
  condicionIvaAfipDesdeDescripcion,
  leyendaFiscalComprobante,
} from "@/lib/constants/afip";
import { createError } from "@/lib/errors/types";
import { normalizarDocumento } from "@/lib/validations/documento";

/** Datos que se imprimen en un comprobante de venta (SPEC-COMP-001, v1). */
export interface DatosImpresion {
  version: 1;
  /** Cuándo se tomó (ISO). */
  tomadaEn: string;
  emisor: {
    razonSocial: string;
    nombreFantasia: string | null;
    cuit: string;
    /** Descripción, por ejemplo "IVA Responsable Inscripto". */
    condicionIva: string | null;
    ingresosBrutos: string | null;
    /** Fecha ISO (AAAA-MM-DD). */
    inicioActividades: string | null;
    domicilio: string;
    telefono: string | null;
  };
  sucursal: {
    nombre: string;
    direccion: string | null;
    domicilioFiscal: string | null;
  } | null;
  /** null = Consumidor Final sin identificar. */
  receptor: {
    nombre: string;
    apellido: string;
    /** Solo números. */
    documento: string | null;
    tipoDocumento: "CUIT" | "DNI" | null;
    condicionIva: string | null;
    domicilio: string | null;
  } | null;
  /** Leyenda obligatoria (por ejemplo, Factura A a monotributista). */
  leyendaFiscal: string | null;
  /** Pie configurado al emitir (`ObservacionEnPieFactura`). */
  pie: string | null;
}

/** Lo que devuelve la API para imprimir. */
export type DatosImpresionRespuesta = DatosImpresion & {
  origen: "EMISION" | "ACTUAL";
};

/** Valida la foto al leerla de la base (solo la versión 1). */
export const datosImpresionSchema = z.object({
  version: z.literal(1),
  tomadaEn: z.string(),
  emisor: z.object({
    razonSocial: z.string(),
    nombreFantasia: z.string().nullable(),
    cuit: z.string(),
    condicionIva: z.string().nullable(),
    ingresosBrutos: z.string().nullable(),
    inicioActividades: z.string().nullable(),
    domicilio: z.string(),
    telefono: z.string().nullable(),
  }),
  sucursal: z
    .object({
      nombre: z.string(),
      direccion: z.string().nullable(),
      domicilioFiscal: z.string().nullable(),
    })
    .nullable(),
  receptor: z
    .object({
      nombre: z.string(),
      apellido: z.string(),
      documento: z.string().nullable(),
      tipoDocumento: z.enum(["CUIT", "DNI"]).nullable(),
      condicionIva: z.string().nullable(),
      domicilio: z.string().nullable(),
    })
    .nullable(),
  leyendaFiscal: z.string().nullable(),
  pie: z.string().nullable(),
});

// ---------------------------------------------------------------------------
// Resolución de la factura y el cliente (de ahí sale también la leyenda fiscal)
// ---------------------------------------------------------------------------

const PERSONA_CLIENTE = {
  select: {
    CondicionIva: { select: { Descripcion: true } },
    Persona: {
      select: { Nombre: true, Apellido: true, Dni: true, Direccion: true },
    },
  },
} as const;

/** Tipo de comprobante y las cuatro fichas posibles de cliente. */
const TIPO_Y_CLIENTE = {
  TipoComprobante: true,
  Comprobante_Factura: { select: { Persona_Cliente: PERSONA_CLIENTE } },
  Comprobante_Presupuesto: { select: { Persona_Cliente: PERSONA_CLIENTE } },
  Comprobante_Remito: { select: { Persona_Cliente: PERSONA_CLIENTE } },
  Comprobante_CuentaCorriente: { select: { Persona_Cliente: PERSONA_CLIENTE } },
} as const;

/** Cliente (ficha completa) de un comprobante. */
type ClienteCargado = {
  CondicionIva?: { Descripcion: string } | null;
  Persona?: {
    Nombre: string;
    Apellido: string;
    Dni: string | null;
    Direccion: string;
  } | null;
} | null;

/** Letra (tipo) y cliente que definen lo que se imprime. */
export interface FacturaYCliente {
  sucursalId: bigint | null;
  /** Tipo de la factura propia o de la que corrige la nota. */
  tipoComprobante: number;
  cliente: ClienteCargado;
}

/**
 * Busca el tipo y el cliente que definen la letra y el receptor del comprobante.
 * Las Notas de Crédito y de Débito no tienen letra ni cliente propios: salen de
 * la factura que corrigen (R4). La Devolución, de su presupuesto o remito. Devuelve null si el comprobante no existe para
 * ese comercio.
 */
export async function cargarFacturaYCliente(
  db: TransactionClient,
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<FacturaYCliente | null> {
  const comprobante = await db.comprobante.findFirst({
    where: { Id: comprobanteId, TenantId: tenantId },
    select: {
      SucursalId: true,
      ...TIPO_Y_CLIENTE,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        select: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            select: TIPO_Y_CLIENTE,
          },
        },
      },
      Comprobante_NotaDebito: {
        select: { FacturaAsociada: { select: TIPO_Y_CLIENTE } },
      },
      // La devolución tampoco tiene cliente propio: sale de su presupuesto o remito
      Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
        select: {
          Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
            select: TIPO_Y_CLIENTE,
          },
        },
      },
    },
  });
  if (!comprobante) return null;

  // La factura que define letra y cliente: la propia o la asociada a la nota
  // (en una devolución, el presupuesto o remito que corrige)
  const factura =
    comprobante.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
      ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante ??
    comprobante.Comprobante_NotaDebito?.FacturaAsociada ??
    comprobante.Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante
      ?.Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante ??
    comprobante;

  const cliente =
    factura.Comprobante_Factura?.Persona_Cliente ??
    factura.Comprobante_Presupuesto?.Persona_Cliente ??
    factura.Comprobante_Remito?.Persona_Cliente ??
    factura.Comprobante_CuentaCorriente?.Persona_Cliente ??
    null;

  return {
    sucursalId: comprobante.SucursalId ?? null,
    tipoComprobante: factura.TipoComprobante,
    cliente,
  };
}

/** Leyenda fiscal según la letra de la factura y la condición IVA del cliente. */
export function leyendaDesdeFactura({
  tipoComprobante,
  cliente,
}: Pick<FacturaYCliente, "tipoComprobante" | "cliente">): string | null {
  const condicion = condicionIvaAfipDesdeDescripcion(
    cliente?.CondicionIva?.Descripcion,
  );
  return leyendaFiscalComprobante(tipoComprobante, condicion);
}

// ---------------------------------------------------------------------------
// Armado de la foto
// ---------------------------------------------------------------------------

/** Texto sin espacios de los costados, o null si queda vacío. */
function textoONulo(valor: string | null | undefined): string | null {
  const texto = valor?.trim();
  return texto ? texto : null;
}

/** 11 dígitos = CUIT, 7 u 8 = DNI; cualquier otro largo no se clasifica. */
function tipoDeDocumento(documento: string | null): "CUIT" | "DNI" | null {
  if (!documento) return null;
  if (documento.length === 11) return "CUIT";
  if (documento.length === 7 || documento.length === 8) return "DNI";
  return null;
}

/**
 * Receptor de la foto. El Consumidor Final genérico (el que crea
 * `ensureConsumerFinal`) sin documento es `null` (R5); con documento va como
 * cliente normal.
 */
function armarReceptor(cliente: ClienteCargado): DatosImpresion["receptor"] {
  const persona = cliente?.Persona;
  if (!persona) return null;

  const documento = persona.Dni ? textoONulo(normalizarDocumento(persona.Dni)) : null;
  const esConsumidorFinalGenerico =
    persona.Nombre === "Consumidor" && persona.Apellido === "Final";
  if (esConsumidorFinalGenerico && !documento) return null;

  const direccion = textoONulo(persona.Direccion);
  return {
    nombre: persona.Nombre,
    apellido: persona.Apellido,
    documento,
    tipoDocumento: tipoDeDocumento(documento),
    condicionIva: cliente?.CondicionIva?.Descripcion ?? null,
    domicilio:
      direccion && direccion.toLowerCase() !== "sin dirección" ? direccion : null,
  };
}

/**
 * Arma los datos de impresión **actuales** de un comprobante de venta (comercio,
 * sucursal, cliente, leyenda y pie). Solo lee datos del comercio indicado (R7).
 * Lanza `notFound` si el comprobante no existe para ese comercio.
 */
export async function armarDatosImpresion(
  db: TransactionClient,
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<DatosImpresion> {
  const factura = await cargarFacturaYCliente(db, comprobanteId, tenantId);
  if (!factura) throw createError.notFound("Comprobante no encontrado");

  const configuracion = await db.configuracion.findFirst({
    where: { TenantId: tenantId, EstaEliminado: false },
    select: {
      RazonSocial: true,
      NombreFantasia: true,
      Cuit: true,
      Direccion: true,
      Telefono: true,
      IngresosBrutos: true,
      InicioActividades: true,
      ObservacionEnPieFactura: true,
      CondicionIva: { select: { Descripcion: true } },
    },
  });
  if (!configuracion) {
    throw createError.notFound("No se encontró la configuración del comercio");
  }

  const sucursal = factura.sucursalId
    ? await db.sucursal.findFirst({
        where: { Id: factura.sucursalId, TenantId: tenantId },
        select: { Nombre: true, Direccion: true, DomicilioFiscal: true },
      })
    : null;

  return {
    version: 1,
    tomadaEn: new Date().toISOString(),
    emisor: {
      razonSocial: configuracion.RazonSocial,
      nombreFantasia: textoONulo(configuracion.NombreFantasia),
      cuit: configuracion.Cuit,
      condicionIva: configuracion.CondicionIva?.Descripcion ?? null,
      ingresosBrutos: textoONulo(configuracion.IngresosBrutos),
      inicioActividades: configuracion.InicioActividades
        ? configuracion.InicioActividades.toISOString().slice(0, 10)
        : null,
      domicilio: configuracion.Direccion,
      telefono: textoONulo(configuracion.Telefono),
    },
    sucursal: sucursal
      ? {
          nombre: sucursal.Nombre,
          direccion: textoONulo(sucursal.Direccion),
          domicilioFiscal: textoONulo(sucursal.DomicilioFiscal),
        }
      : null,
    receptor: armarReceptor(factura.cliente),
    leyendaFiscal: leyendaDesdeFactura(factura),
    pie: textoONulo(configuracion.ObservacionEnPieFactura),
  };
}

/**
 * Toma la foto de los datos que se imprimen (SPEC-COMP-001). Se llama dentro
 * de la transacción que crea el comprobante y al autorizarlo en ARCA.
 */
export async function tomarFotoComprobante(
  tx: TransactionClient,
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<DatosImpresion> {
  const datos = await armarDatosImpresion(tx, comprobanteId, tenantId);
  await tx.comprobante.update({
    where: { Id: comprobanteId, TenantId: tenantId },
    data: { DatosImpresion: datos as unknown as Prisma.InputJsonValue },
  });
  return datos;
}

/**
 * Datos para imprimir un comprobante: la foto guardada (`EMISION`) o, si no
 * tiene o está rota, los datos actuales (`ACTUAL`). Una foto inválida se
 * registra pero no corta la impresión.
 */
export async function datosImpresionDeComprobante(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<DatosImpresionRespuesta> {
  const comprobante = await prisma.comprobante.findFirst({
    where: { Id: comprobanteId, TenantId: tenantId },
    select: { DatosImpresion: true },
  });
  if (!comprobante) throw createError.notFound("Comprobante no encontrado");

  if (comprobante.DatosImpresion !== null && comprobante.DatosImpresion !== undefined) {
    const foto = datosImpresionSchema.safeParse(comprobante.DatosImpresion);
    if (foto.success) return { ...foto.data, origen: "EMISION" };
    console.error(
      `[datosImpresion] La foto del comprobante ${comprobanteId} no es válida; se usan los datos actuales:`,
      foto.error.issues,
    );
  }

  const actuales = await armarDatosImpresion(prisma, comprobanteId, tenantId);
  return { ...actuales, origen: "ACTUAL" };
}

/**
 * Igual que `datosImpresionDeComprobante`, pero **nunca lanza**: si falla,
 * registra el error y devuelve `null`. Así una falla al armar los datos no
 * rompe una venta ya guardada ni el detalle; la pantalla usa la configuración
 * actual.
 */
export async function datosImpresionDeComprobanteONulo(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<DatosImpresionRespuesta | null> {
  try {
    return await datosImpresionDeComprobante(comprobanteId, tenantId);
  } catch (error) {
    console.error(
      `[datosImpresion] No se pudieron armar los datos de impresión del comprobante ${comprobanteId}:`,
      error,
    );
    return null;
  }
}
