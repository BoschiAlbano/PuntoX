/**
 * /api/marketplace/invitaciones/[token] — la tienda ve y acepta la invitación
 * de un proveedor (SPEC-PROV-003, D4, D7, D14, D16, PD2, R5, R9).
 *
 * - GET: la invitación sin usarla. Si no existe o no vale responde 200 con
 *   `{ valida: false, mensaje }` (así la pantalla muestra el texto de R5 sin
 *   tratarlo como un error). Nunca devuelve datos del cliente invitado.
 * - POST: aceptarla con `{ sucursalEntregaId, proveedorLocal }`.
 *
 * Solo para tiendas (un proveedor recibe 403, R4).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { asegurarSeguimiento } from "@/lib/marketplace/seguimiento";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { assertSucursalActivaDelTenant } from "@/lib/tenant/pertenencia";
import { aceptarInvitacionSchema } from "@/lib/validations/marketplace.schema";
import {
  assertTiendaConCuit,
  cuitDeComercio,
  nombreDeComercio,
} from "@/lib/vinculos/cuitTienda";
import { transicion } from "@/lib/vinculos/estados";
import {
  esValida,
  MENSAJE_INVITACION_INVALIDA,
  mismoCuit,
} from "@/lib/vinculos/invitacion";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import {
  resolverProveedorLocal,
  sugerirProveedoresLocales,
} from "@/lib/vinculos/proveedorLocal";

/** Los tokens miden 22 caracteres: uno mucho más largo no puede existir. */
const LARGO_MAXIMO_TOKEN = 64;

type Params = { params: Promise<{ token: string }> };

/** `true` si el error es una violación de un único de Prisma (P2002). */
function esViolacionUnica(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/** Respuesta del GET cuando la invitación no se puede usar (R5). */
const respuestaInvalida = () =>
  NextResponse.json({ valida: false, mensaje: MENSAJE_INVITACION_INVALIDA });

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { token } = await params;
    if (!token || token.length > LARGO_MAXIMO_TOKEN) return respuestaInvalida();

    const invitacion = await prisma.invitacionVinculo.findUnique({
      where: { Token: token },
      select: { ProveedorTenantId: true, UsadaEn: true, Revocada: true, VenceEn: true },
    });
    if (!invitacion || !esValida(invitacion, new Date())) return respuestaInvalida();

    // Solo el perfil público del proveedor (D10): nada del cliente invitado (R9)
    const proveedor = await perfilPublicoProveedor(prisma, invitacion.ProveedorTenantId);
    if (!proveedor) return respuestaInvalida();

    const [vinculo, cuitProveedor] = await Promise.all([
      prisma.vinculoComercial.findUnique({
        where: {
          ProveedorTenantId_TiendaTenantId: {
            ProveedorTenantId: invitacion.ProveedorTenantId,
            TiendaTenantId: BigInt(tenantId),
          },
        },
        select: { Estado: true },
      }),
      cuitDeComercio(prisma, invitacion.ProveedorTenantId),
    ]);
    const proveedoresLocalesSugeridos = cuitProveedor
      ? await sugerirProveedoresLocales(
          prisma,
          tenantId,
          cuitProveedor,
          invitacion.ProveedorTenantId,
        )
      : [];

    return NextResponse.json({
      valida: true,
      proveedor,
      venceEn: invitacion.VenceEn,
      vinculo: vinculo ? { estado: vinculo.Estado } : null,
      proveedoresLocalesSugeridos,
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { token } = await params;

    const body = await req.json().catch(() => null);
    const datos = aceptarInvitacionSchema.parse(body);

    if (!token || token.length > LARGO_MAXIMO_TOKEN) {
      throw createError.validation(MENSAJE_INVITACION_INVALIDA);
    }

    // D14: sin CUIT válido no se puede aceptar (y D4 compara por CUIT)
    const cuitTienda = await assertTiendaConCuit(prisma, tenantId);
    // R8: la sucursal de entrega es de esta tienda
    await assertSucursalActivaDelTenant(tenantId, datos.sucursalEntregaId);
    const nombreTienda = await nombreDeComercio(prisma, tenantId);

    const TiendaTenantId = BigInt(tenantId);
    const ahora = new Date();

    let resultado: { vinculoId: bigint; estado: string; proveedorTenantId: bigint };
    try {
      // PD2: todo en una transacción; la invitación se usa con un updateMany condicional
      resultado = await prisma.$transaction(async (tx) => {
        const invitacion = await tx.invitacionVinculo.findUnique({
          where: { Token: token },
          select: {
            Id: true,
            ProveedorTenantId: true,
            PersonaClienteId: true,
            UsadaEn: true,
            Revocada: true,
            VenceEn: true,
            // Solo para comparar el CUIT (D4): nunca sale en la respuesta
            PersonaCliente: { select: { Persona: { select: { Dni: true } } } },
          },
        });
        if (!invitacion || !esValida(invitacion, ahora)) {
          throw createError.validation(MENSAJE_INVITACION_INVALIDA);
        }
        const ProveedorTenantId = invitacion.ProveedorTenantId;
        if (ProveedorTenantId === TiendaTenantId) {
          throw createError.validation(
            "No podés aceptar una invitación de tu propio comercio",
          );
        }

        const existente = await tx.vinculoComercial.findUnique({
          where: {
            ProveedorTenantId_TiendaTenantId: { ProveedorTenantId, TiendaTenantId },
          },
          select: { Id: true, Estado: true },
        });
        const cuitCoincide = mismoCuit(
          cuitTienda,
          invitacion.PersonaCliente.Persona.Dni,
        );
        // D16: ya vinculados → 409 y la invitación NO se usa (la transición va antes)
        const estado = transicion(
          existente?.Estado ?? null,
          "ACEPTAR_INVITACION",
          "TIENDA",
          { cuitCoincide },
        );

        // R5: se marca usada solo si sigue vigente (dos aceptaciones simultáneas)
        const { count } = await tx.invitacionVinculo.updateMany({
          where: {
            Id: invitacion.Id,
            UsadaEn: null,
            Revocada: false,
            VenceEn: { gt: ahora },
          },
          data: { UsadaEn: ahora, TiendaTenantId },
        });
        if (count !== 1) throw createError.validation(MENSAJE_INVITACION_INVALIDA);

        // R3: un cliente tiene como mucho un vínculo (el de este mismo par no cuenta)
        const personaClienteId = estado === "APROBADO" ? invitacion.PersonaClienteId : null;
        if (personaClienteId !== null) {
          const otro = await tx.vinculoComercial.findFirst({
            where: {
              PersonaClienteId: personaClienteId,
              ...(existente ? { NOT: { Id: existente.Id } } : {}),
            },
            select: { Id: true },
          });
          if (otro) {
            throw createError.conflict("Ese cliente ya está vinculado con otra tienda");
          }
        }

        // Una solicitud pendiente conserva su mensaje y su fecha; el resto arranca de nuevo
        const conservaSolicitud = existente?.Estado === "PENDIENTE";
        const comunes = {
          Estado: estado,
          Origen: "INVITACION" as const,
          PersonaClienteId: personaClienteId,
          SucursalEntregaId: BigInt(datos.sucursalEntregaId),
          MotivoEstado: null,
          FechaEstado: ahora,
          UsuarioEstadoId: BigInt(usuarioId),
          ...(conservaSolicitud
            ? {}
            : { MensajeSolicitud: null, FechaSolicitud: ahora }),
        };

        let vinculoId: bigint;
        if (!existente) {
          const creado = await tx.vinculoComercial.create({
            data: { ProveedorTenantId, TiendaTenantId, ...comunes },
            select: { Id: true },
          });
          vinculoId = creado.Id;
        } else {
          const { count: actualizados } = await tx.vinculoComercial.updateMany({
            where: { Id: existente.Id, TiendaTenantId, Estado: existente.Estado },
            data: comunes,
          });
          if (actualizados !== 1) {
            throw createError.conflict(
              "El vínculo cambió mientras aceptabas: recargá y probá de nuevo",
            );
          }
          vinculoId = existente.Id;
        }

        await tx.invitacionVinculo.updateMany({
          where: { Id: invitacion.Id },
          data: { VinculoId: vinculoId },
        });

        // D7: el proveedor local queda asociado, en la casa de la tienda (R2)
        await resolverProveedorLocal(tx, {
          tiendaTenantId: TiendaTenantId,
          proveedorTenantId: ProveedorTenantId,
          eleccion: datos.proveedorLocal,
        });

        // SPEC-PROV-012 D1: al quedar cliente, empieza a seguir (sin pisar sus preferencias)
        if (estado === "APROBADO") {
          await asegurarSeguimiento(tx, {
            proveedorTenantId: ProveedorTenantId,
            tiendaTenantId: TiendaTenantId,
          });
        }

        return { vinculoId, estado, proveedorTenantId: ProveedorTenantId };
      });
    } catch (error) {
      if (esViolacionUnica(error)) {
        throw createError.conflict(
          "Ya hay un vínculo con este proveedor o ese cliente ya está vinculado",
        );
      }
      throw error;
    }

    // D11: aviso al proveedor (nunca frena la operación)
    const aprobado = resultado.estado === "APROBADO";
    await notificarAdministradores(resultado.proveedorTenantId, {
      tipo: aprobado ? "SUCCESS" : "WARNING",
      titulo: aprobado ? "Invitación aceptada" : "Invitación aceptada con otro CUIT",
      mensaje: aprobado
        ? `${nombreTienda} aceptó tu invitación`
        : `${nombreTienda} aceptó tu invitación con otro CUIT: revisala`,
      accionUrl: "/portal-proveedor/vinculos",
      entidadTipo: "VinculoComercial",
      entidadId: String(resultado.vinculoId),
    });

    return NextResponse.json({
      vinculo: { id: Number(resultado.vinculoId), estado: resultado.estado },
    });
  } catch (error) {
    return handleError(error);
  }
}
