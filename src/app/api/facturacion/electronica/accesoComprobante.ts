/**
 * Helpers compartidos por las rutas individuales de facturación electrónica
 * (`[id]/reprocesar`, `verificar`, `recuperar`, `resolver` e `intentos`) — SPEC-FISC-003 T08.
 *
 * El orden de todas es: autenticar → leer el comprobante por comercio (404) → validar
 * capacidad y sucursal DEL comprobante (403) → recién ahí llamar al servicio. Un 403 no
 * adquiere lease ni muta nada.
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import {
  exigirCapacidadFiscal,
  resolverAutorizacionFiscal,
  type CapacidadFiscal,
} from "@/lib/facturacion/autorizacionFiscal";

/** Datos de sesión que hacen falta para decidir el acceso. */
export interface SesionFiscal {
  tenantId: number;
  usuarioId: number;
  isAdministrador: boolean;
  isSuperAdmin: boolean;
}

/** Convierte el `[id]` de la URL en BigInt; 400 si no es un entero positivo. */
export function parsearComprobanteId(id: string): bigint {
  if (!/^\d{1,18}$/.test(id) || BigInt(id) <= BigInt(0)) {
    throw createError.validation("Id de comprobante inválido");
  }
  return BigInt(id);
}

/**
 * Lee el comprobante del comercio (404 si no existe) y exige la capacidad fiscal sobre SU
 * sucursal. Un comprobante viejo sin sucursal solo lo opera ADMINISTRADOR o SUPERADMIN
 * (mismo criterio que el PATCH de `/api/comprobantes`).
 */
export async function cargarComprobanteConAcceso(
  sesion: SesionFiscal,
  comprobanteId: bigint,
  capacidad: CapacidadFiscal,
  mensajeSinPermiso: string,
) {
  const tenantId = BigInt(sesion.tenantId);

  const comprobante = await prisma.comprobante.findUnique({
    where: { Id: comprobanteId, TenantId: tenantId },
    select: {
      Id: true,
      SucursalId: true,
      TipoComprobante: true,
      Fecha: true,
      FacturaElectronica: {
        select: {
          Id: true,
          Estado: true,
          EstadoTecnico: true,
          CAE: true,
          CbteNumero: true,
          FechaAutorizacionArca: true,
        },
      },
    },
  });
  if (!comprobante) throw createError.notFound("Comprobante no encontrado");

  if (comprobante.SucursalId == null) {
    if (!sesion.isAdministrador && !sesion.isSuperAdmin) {
      throw createError.forbidden(mensajeSinPermiso);
    }
  } else {
    // Permisos y acceso releídos de la base: el header y el JWT no son autoridad
    const autorizacion = await resolverAutorizacionFiscal(prisma, {
      tenantId: sesion.tenantId,
      usuarioId: sesion.usuarioId,
      sucursalId: comprobante.SucursalId,
    });
    exigirCapacidadFiscal(autorizacion, capacidad, mensajeSinPermiso);
  }

  return comprobante;
}

/** Claves que nunca se devuelven al cliente aunque aparezcan dentro de una evidencia. */
const CLAVE_SECRETA =
  /xml|token|sign|certificad|clave|password|secret|private|credencial|authorization/i;

/**
 * Deja un valor listo para `NextResponse.json`: BigInt a número, Date a ISO y sin claves
 * que parezcan secretos o XML crudo (defensa en profundidad: la evidencia ya viene sanitizada).
 */
export function serializarSinSecretos(valor: unknown): unknown {
  if (typeof valor === "bigint") return Number(valor);
  if (valor instanceof Date) return valor.toISOString();
  if (Array.isArray(valor)) return valor.map(serializarSinSecretos);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>)
        .filter(([clave]) => !CLAVE_SECRETA.test(clave))
        .map(([clave, v]) => [clave, serializarSinSecretos(v)]),
    );
  }
  return valor;
}
