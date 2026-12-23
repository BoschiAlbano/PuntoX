/**
 * Avisos de las transferencias (SPEC-STOCK-001, D10 y PD11). Van después de confirmar la
 * transacción y nunca lanzan: un aviso que falla no deshace ni hace fallar la operación.
 */
import prisma from "@/DB/prisma";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { idsAdministradores, notificarUsuarios, type DatosNotificacion } from "@/lib/notificaciones/notificar";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import type { ResultadoTransferencia } from "@/lib/stock/transferencias";

/** Usuarios activos asignados al destino que pueden recibir, y los administradores. */
async function destinatariosDelDestino(tenantId: bigint, sucursalId: number): Promise<bigint[]> {
  const [asignados, administradores] = await Promise.all([
    prisma.usuarioSucursal.findMany({
      where: {
        TenantId: tenantId,
        SucursalId: BigInt(sucursalId),
        Usuario: {
          EstaEliminado: false,
          EstaBloqueado: false,
          PerfilUsuario: {
            some: {
              Perfiles: {
                EstaEliminado: false,
                PerfilPermiso: {
                  some: { Permiso: { Clave: SET_PERMISSIONS.TRANSFERENCIAS, EstaEliminado: false } },
                },
              },
            },
          },
        },
      },
      select: { UsuarioId: true },
    }),
    idsAdministradores(tenantId),
  ]);
  return [...asignados.map((a) => a.UsuarioId), ...administradores];
}

const textoArticulos = (n: number) => (n === 1 ? "1 artículo" : `${n} artículos`);

export async function avisarTransferencia(
  ctx: { tenantId: number | bigint; usuarioId: number | bigint },
  accion: "ENVIAR" | "RECIBIR" | "ANULAR",
  t: ResultadoTransferencia,
): Promise<void> {
  try {
    const tenantId = BigInt(ctx.tenantId);
    if (t.repuesto && t.repuesto.articuloIds.length > 0) {
      await resolveStockNotifications(
        tenantId,
        BigInt(t.repuesto.sucursalId),
        t.repuesto.articuloIds.map(BigInt),
      );
    }

    const comun = {
      accionUrl: `/sucursales/transferencias/${t.id}`,
      entidadTipo: "TRANSFERENCIA_STOCK",
      entidadId: String(t.id),
    };
    let datos: DatosNotificacion;
    let destinatarios: bigint[];
    if (accion === "ENVIAR") {
      datos = {
        ...comun,
        tipo: "INFO",
        titulo: `Transferencia N.º ${t.numero} en camino`,
        mensaje: `Transferencia N.º ${t.numero} en camino desde ${t.origen.nombre} (${textoArticulos(t.articulos)})`,
      };
      destinatarios = await destinatariosDelDestino(tenantId, t.destino.id);
    } else if (accion === "RECIBIR") {
      if (!t.conDiferencias || t.usuarioEnvioId === null) return;
      datos = {
        ...comun,
        tipo: "WARNING",
        titulo: `Transferencia N.º ${t.numero} con diferencias`,
        mensaje: `${t.destino.nombre} recibió la N.º ${t.numero} con diferencias`,
      };
      destinatarios = [BigInt(t.usuarioEnvioId)];
    } else {
      // Anular un borrador no le importa a nadie: el destino nunca lo vio
      if (t.usuarioEnvioId === null) return;
      datos = {
        ...comun,
        tipo: "WARNING",
        titulo: `Transferencia N.º ${t.numero} anulada`,
        mensaje: `${t.origen.nombre} anuló la transferencia N.º ${t.numero}: la mercadería no va a llegar`,
      };
      destinatarios = await destinatariosDelDestino(tenantId, t.destino.id);
    }

    const yo = BigInt(ctx.usuarioId);
    await notificarUsuarios(tenantId, destinatarios.filter((id) => id !== yo), datos);
  } catch (error) {
    console.error("[transferencias] No se pudo avisar:", error);
  }
}
