/**
 * Creación de notificaciones in-app dirigidas a usuarios puntuales o a los
 * administradores de un comercio. Nunca lanza: una notificación que no se
 * pudo crear no debe hacer fallar la operación que la originó. La excepción es
 * `notificarComercios`, que va dentro de la transacción de quien la llama.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";

export type TipoNotificacion = "INFO" | "WARNING" | "ERROR" | "SUCCESS";

export interface DatosNotificacion {
  tipo: TipoNotificacion;
  titulo: string;
  mensaje: string;
  accionUrl?: string | null;
  /** Para deduplicar / agrupar (ej. "SEGURIDAD", "PLAN_LIMITE"). */
  entidadTipo?: string;
  entidadId?: string;
}

/** Ids de Usuario con perfil ADMINISTRADOR (activos) del comercio. */
export async function idsAdministradores(tenantId: bigint): Promise<bigint[]> {
  const admins = await prisma.usuario.findMany({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      PerfilUsuario: {
        some: { Perfiles: { Tipo: "ADMINISTRADOR", EstaEliminado: false } },
      },
    },
    select: { Id: true },
  });
  return admins.map((a) => a.Id);
}

/**
 * Resultado de un envío:
 * - `creadas`: avisos nuevos generados.
 * - `omitidas`: destinatarios que ya tenían un aviso pendiente sin leer (deduplicación).
 * - `fallidas`: destinatarios a los que no se pudo crear el aviso por un error.
 */
export interface ResultadoNotificar {
  creadas: number;
  omitidas: number;
  fallidas: number;
}

export interface OpcionesNotificarUsuarios {
  /**
   * Omite a los destinatarios que ya tienen un aviso sin leer con el mismo
   * `entidadTipo` y `entidadId`. Sin esos dos datos no deduplica.
   */
  deduplicar?: boolean;
}

/** Crea una notificación para cada usuario indicado. Nunca lanza. */
export async function notificarUsuarios(
  tenantId: bigint,
  usuarioIds: bigint[],
  datos: DatosNotificacion,
  opciones: OpcionesNotificarUsuarios = {},
): Promise<ResultadoNotificar> {
  let destinatarios = [...new Set(usuarioIds.map(String))].map(BigInt);
  if (destinatarios.length === 0) return { creadas: 0, omitidas: 0, fallidas: 0 };
  let omitidas = 0;
  try {
    if (opciones.deduplicar && datos.entidadTipo && datos.entidadId) {
      const yaAvisados = await prisma.notificacion.findMany({
        where: {
          TenantId: tenantId,
          UsuarioId: { in: destinatarios },
          EntidadTipo: datos.entidadTipo,
          EntidadId: datos.entidadId,
          Leida: false,
        },
        select: { UsuarioId: true },
      });
      const omitir = new Set(yaAvisados.map((n) => String(n.UsuarioId)));
      omitidas = destinatarios.filter((id) => omitir.has(String(id))).length;
      destinatarios = destinatarios.filter((id) => !omitir.has(String(id)));
      if (destinatarios.length === 0) return { creadas: 0, omitidas, fallidas: 0 };
    }
    const res = await prisma.notificacion.createMany({
      data: destinatarios.map((usuarioId) => ({
        TenantId: tenantId,
        UsuarioId: usuarioId,
        Tipo: datos.tipo,
        Titulo: datos.titulo.slice(0, 200),
        Mensaje: datos.mensaje.slice(0, 500),
        AccionUrl: datos.accionUrl ?? null,
        EntidadTipo: datos.entidadTipo ?? null,
        EntidadId: datos.entidadId ?? null,
      })),
    });
    return { creadas: res?.count ?? destinatarios.length, omitidas, fallidas: 0 };
  } catch (error) {
    console.error("[notificar] No se pudo crear la notificación:", datos.titulo, error);
    // `destinatarios` ya no incluye a los omitidos por deduplicación: el resto quedó sin aviso
    return { creadas: 0, omitidas, fallidas: destinatarios.length };
  }
}

/**
 * Notifica a los administradores del comercio (opcionalmente excluyendo a
 * algunos). Nunca lanza; un comercio sin administradores devuelve `creadas = 0`.
 */
export async function notificarAdministradores(
  tenantId: bigint,
  datos: DatosNotificacion,
  opciones: { excluir?: bigint[]; deduplicar?: boolean } = {},
): Promise<ResultadoNotificar> {
  try {
    const excluir = new Set((opciones.excluir ?? []).map(String));
    const admins = (await idsAdministradores(tenantId)).filter(
      (id) => !excluir.has(String(id)),
    );
    return await notificarUsuarios(tenantId, admins, datos, {
      deduplicar: opciones.deduplicar,
    });
  } catch (error) {
    console.error("[notificar] No se pudo notificar a los administradores:", error);
    // No se pudo ni resolver los destinatarios: se cuenta como un fallo
    return { creadas: 0, omitidas: 0, fallidas: 1 };
  }
}

/** Recorta sin dejar un emoji partido al final (la base rechaza medio carácter). */
function recortar(texto: string, max: number): string {
  return texto.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
}

/**
 * Crea un aviso para cada comercio, visible para todos sus usuarios
 * (`UsuarioId` null). A diferencia de las otras, LANZA si falla: así la
 * transacción vuelve atrás y se puede reintentar sin repetir avisos.
 */
export async function notificarComercios(
  tx: Pick<Prisma.TransactionClient, "notificacion">,
  tenantIds: bigint[],
  datos: DatosNotificacion,
): Promise<number> {
  const destinos = [...new Set(tenantIds)];
  if (destinos.length === 0) return 0;
  const { count } = await tx.notificacion.createMany({
    data: destinos.map((tenantId) => ({
      TenantId: tenantId,
      UsuarioId: null,
      Tipo: datos.tipo,
      Titulo: recortar(datos.titulo, 200),
      Mensaje: recortar(datos.mensaje, 500),
      AccionUrl: datos.accionUrl ?? null,
      EntidadTipo: datos.entidadTipo ?? null,
      EntidadId: datos.entidadId ?? null,
    })),
  });
  return count;
}
