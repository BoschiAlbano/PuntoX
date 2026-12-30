/**
 * Links públicos para compartir un comprobante (SPEC-COMP-002).
 *
 * - Un solo link vigente por comprobante (D5): compartir de nuevo devuelve el mismo.
 * - El código son 16 bytes aleatorios en base64url (R2): nunca sale del Id.
 * - El comercio sale del link (R1): `Token` → `TenantId`.
 * - Un link anulado, o de un comprobante dado de baja, no se distingue de uno
 *   que nunca existió (R3).
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { generarTokenPublico } from "@/lib/utils/tokenPublico";
import { TIPOS_COMPROBANTE_FISCAL } from "@/lib/constants/afip";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { evaluarCompartible } from "./compartible";

export {
  esCompartible,
  evaluarCompartible,
  type EntradaCompartible,
  type FacturaElectronicaCompartible,
  type ResultadoCompartible,
} from "./compartible";

/** Un código de 16 bytes en base64url ocupa 22 caracteres. */
const LARGO_TOKEN = 22;
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{22}$/;

/** Link vigente de un comprobante. */
export interface EnlaceVigente {
  Id: bigint;
  Token: string;
  FechaCreacion: Date;
  Accesos: number;
  UltimoAcceso: Date | null;
}

/** Lo que devuelve `buscarEnlacePorToken` para armar la página pública. */
export interface EnlaceResuelto {
  enlaceId: bigint;
  tenantId: bigint;
  comprobanteId: bigint;
}

/** El link no anulado del comprobante de ese comercio, o `null`. */
export async function obtenerEnlaceVigente(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<EnlaceVigente | null> {
  return prisma.enlaceComprobante.findFirst({
    where: { ComprobanteId: comprobanteId, TenantId: tenantId, EstaEliminado: false },
    select: {
      Id: true,
      Token: true,
      FechaCreacion: true,
      Accesos: true,
      UltimoAcceso: true,
    },
  });
}

/**
 * Devuelve el link vigente del comprobante o crea uno (D5).
 * Valida que el comprobante sea del comercio y no esté dado de baja. Un link que ya
 * existe se devuelve siempre; uno nuevo, solo si se puede compartir (R4).
 */
export async function crearOReutilizarEnlace(
  comprobanteId: bigint,
  tenantId: bigint,
  usuarioId: bigint,
): Promise<{ token: string; creado: boolean }> {
  const comprobante = await prisma.comprobante.findFirst({
    where: { Id: comprobanteId, TenantId: tenantId, EstaEliminado: false },
    select: {
      TipoComprobante: true,
      FacturaElectronica: {
        select: { Estado: true, EstadoTecnico: true, CAE: true, CbteNumero: true },
      },
      Comprobante_CuentaCorriente: { select: { RendicionCalleId: true } },
    },
  });
  if (!comprobante) {
    throw createError.notFound("Comprobante no encontrado");
  }

  const fe = comprobante.FacturaElectronica;
  // Solo hace falta saber si el comercio usa ARCA cuando la factura no tiene registro
  const requiereArca =
    !!fe ||
    ((TIPOS_COMPROBANTE_FISCAL as readonly number[]).includes(comprobante.TipoComprobante) &&
      (await isFacturacionElectronicaHabilitada(tenantId)));
  const { compartible, motivo } = evaluarCompartible({
    tipoComprobante: comprobante.TipoComprobante,
    facturaElectronica: fe,
    estadoVisible: estadoVisibleDe(fe, { requiereArca }),
    esReciboDeLaCalle: comprobante.Comprobante_CuentaCorriente?.RendicionCalleId != null,
  });
  if (!compartible) {
    const existente = await obtenerEnlaceVigente(comprobanteId, tenantId);
    if (existente) return { token: existente.Token, creado: false };
    throw createError.validation(
      motivo ?? "Este comprobante no se puede compartir.",
    );
  }

  // Dos pedidos simultáneos: se bloquea la fila del comprobante para que el
  // segundo espere y encuentre el link que creó el primero.
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "Id" FROM "Comprobante" WHERE "Id" = ${comprobanteId} FOR UPDATE`;

    const vigente = await tx.enlaceComprobante.findFirst({
      where: {
        ComprobanteId: comprobanteId,
        TenantId: tenantId,
        EstaEliminado: false,
      },
      select: { Token: true },
    });
    if (vigente) return { token: vigente.Token, creado: false };

    const nuevo = await tx.enlaceComprobante.create({
      data: {
        TenantId: tenantId,
        ComprobanteId: comprobanteId,
        Token: generarTokenPublico(),
        UsuarioId: usuarioId,
      },
      select: { Token: true },
    });
    return { token: nuevo.Token, creado: true };
  });
}

/** Anula el link vigente: deja de funcionar. Si no había, 404. */
export async function anularEnlace(
  comprobanteId: bigint,
  tenantId: bigint,
  usuarioId: bigint,
): Promise<void> {
  const { count } = await prisma.enlaceComprobante.updateMany({
    where: { ComprobanteId: comprobanteId, TenantId: tenantId, EstaEliminado: false },
    data: {
      EstaEliminado: true,
      FechaAnulacion: new Date(),
      UsuarioAnulacionId: usuarioId,
    },
  });
  if (count === 0) {
    throw createError.notFound("El comprobante no tiene un link vigente");
  }
}

/**
 * Resuelve un link público (R3): `null` si el código tiene mal formato, no
 * existe, está anulado o el comprobante está dado de baja. No distingue los casos.
 */
export async function buscarEnlacePorToken(
  token: string,
): Promise<EnlaceResuelto | null> {
  if (
    typeof token !== "string" ||
    token.length !== LARGO_TOKEN ||
    !FORMATO_TOKEN.test(token)
  ) {
    return null;
  }

  const enlace = await prisma.enlaceComprobante.findFirst({
    where: {
      Token: token,
      EstaEliminado: false,
      Comprobante: { EstaEliminado: false },
    },
    select: { Id: true, TenantId: true, ComprobanteId: true },
  });
  if (!enlace) return null;

  return {
    enlaceId: enlace.Id,
    tenantId: enlace.TenantId,
    comprobanteId: enlace.ComprobanteId,
  };
}

/** Suma una apertura (R6). Nunca lanza: si falla, la página se muestra igual. */
export async function registrarAcceso(enlaceId: bigint): Promise<void> {
  try {
    await prisma.enlaceComprobante.update({
      where: { Id: enlaceId },
      data: { Accesos: { increment: 1 }, UltimoAcceso: new Date() },
    });
  } catch (error) {
    console.error("No se pudo registrar el acceso al link del comprobante", error);
  }
}
