/**
 * Invitaciones del proveedor a sus clientes (SPEC-PROV-003, D3, §5.2).
 *
 * - GET: listado paginado, con el estado calculado (vigente, usada, vencida, revocada).
 * - POST `{ personaClienteId, canal }`: genera el link; con EMAIL además lo manda.
 * - DELETE `?Id=`: revoca una invitación vigente.
 *
 * El comercio sale siempre de la sesión (R1). El token nunca es un Id (R2 de
 * COMP-002) y la invitación no guarda nada del cliente fuera de su `PersonaClienteId`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { assertClienteDelTenant } from "@/lib/tenant/pertenencia";
import { normalizarTelefonoWhatsapp } from "@/lib/utils/whatsapp";
import {
  crearInvitacionSchema,
  idVinculosSchema,
} from "@/lib/validations/vinculos.schema";
import { enviarEmailInvitacion } from "@/lib/vinculos/emailInvitacion";
import {
  cuitValido,
  estadoInvitacion,
  generarTokenInvitacion,
  venceEn,
} from "@/lib/vinculos/invitacion";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";
import { textoWhatsappInvitacion, urlInvitacion } from "@/lib/vinculos/urlInvitacion";

const MENSAJE_SIN_CUIT = "Cargá el CUIT del cliente para invitarlo";
const MENSAJE_YA_VINCULADO = "Este cliente ya está vinculado en PuntoX";
const MENSAJE_SIN_MAIL = "El cliente no tiene mail";
const MENSAJE_NO_VIGENTE = "La invitación ya no está vigente";

/** Máximo de filas por página del listado. */
const LIMITE_MAXIMO = 100;

/**
 * GET: `{ data, pagination }`. Fila: `{ id, cliente: { id, nombre }, canal, estado,
 * venceEn, fechaCreacion, usadaEn, url }`; `url` solo si la invitación está VIGENTE.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.VINCULOS,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);
    const params = parsePaginationParams(req, LIMITE_MAXIMO);
    // `q` busca por el nombre del cliente invitado (el buscador de la pestaña)
    const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 100) ?? "";
    const where: Prisma.InvitacionVinculoWhereInput = q
      ? {
          ProveedorTenantId,
          PersonaCliente: {
            Persona: {
              OR: [
                { Nombre: { contains: q, mode: "insensitive" } },
                { Apellido: { contains: q, mode: "insensitive" } },
              ],
            },
          },
        }
      : { ProveedorTenantId };

    const [total, invitaciones] = await Promise.all([
      prisma.invitacionVinculo.count({ where }),
      prisma.invitacionVinculo.findMany({
        where,
        orderBy: [{ FechaCreacion: "desc" }, { Id: "desc" }],
        skip: params.skip,
        take: params.limit,
        select: {
          Id: true,
          PersonaClienteId: true,
          Token: true,
          Canal: true,
          VenceEn: true,
          UsadaEn: true,
          Revocada: true,
          FechaCreacion: true,
        },
      }),
    ]);

    // Nombres de los clientes: un solo pedido, filtrado por el tenant de la sesión
    const clienteIds = [...new Set(invitaciones.map((i) => String(i.PersonaClienteId)))].map(
      BigInt,
    );
    const personas = clienteIds.length
      ? await prisma.persona.findMany({
          where: { Id: { in: clienteIds }, TenantId: ProveedorTenantId },
          select: { Id: true, Nombre: true, Apellido: true },
        })
      : [];
    const personaPorId = new Map(personas.map((p) => [String(p.Id), p]));

    const ahora = new Date();
    const origen = req.nextUrl.origin;
    const data = invitaciones.map((i) => {
      const estado = estadoInvitacion(i, ahora);
      const persona = personaPorId.get(String(i.PersonaClienteId));
      return {
        id: Number(i.Id),
        cliente: {
          id: Number(i.PersonaClienteId),
          nombre: persona ? nombreCliente(persona) : "",
        },
        canal: i.Canal,
        estado,
        venceEn: i.VenceEn,
        fechaCreacion: i.FechaCreacion,
        usadaEn: i.UsadaEn,
        url: estado === "VIGENTE" ? urlInvitacion(i.Token, origen) : null,
      };
    });

    return NextResponse.json(createPaginationResponse(data, total, params));
  } catch (error) {
    return handleError(error);
  }
}

/**
 * POST `{ personaClienteId, canal }` → 201 `{ id, token, url, venceEn, canal,
 * whatsapp?: { telefono: string | null, texto }, emailEnviado? }`.
 *
 * `whatsapp` solo con canal WHATSAPP (`telefono` listo para `wa.me`, o `null` si el
 * cliente no tiene) y `emailEnviado` solo con canal EMAIL: si el envío falla, la
 * invitación queda creada igual y `emailEnviado` es `false`.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VINCULOS,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);

    const { personaClienteId, canal } = crearInvitacionSchema.parse(
      await req.json().catch(() => null),
    );
    const clienteId = BigInt(personaClienteId);

    // R8: el cliente es del proveedor de la sesión
    await assertClienteDelTenant(tenantId, clienteId);
    const persona = await prisma.persona.findFirst({
      where: { Id: clienteId, TenantId: ProveedorTenantId },
      select: { Dni: true, Mail: true, Telefono: true },
    });
    if (!persona) {
      throw createError.validation(
        "El cliente elegido no existe o está inactivo en este comercio",
      );
    }

    // D3: el cliente necesita un CUIT válido
    if (!cuitValido(persona.Dni)) throw createError.validation(MENSAJE_SIN_CUIT);

    // D3: no se invita a quien ya tiene un vínculo aprobado, suspendido o bloqueado
    const vinculado = await prisma.vinculoComercial.findFirst({
      where: {
        PersonaClienteId: clienteId,
        ProveedorTenantId,
        Estado: { in: ["APROBADO", "SUSPENDIDO", "BLOQUEADO"] },
      },
      select: { Id: true },
    });
    if (vinculado) throw createError.conflict(MENSAJE_YA_VINCULADO);

    const mail = persona.Mail?.trim() || null;
    if (canal === "EMAIL") {
      if (!mail) throw createError.validation(MENSAJE_SIN_MAIL);
      // Manda un email: cuida el cupo diario de Resend
      await assertDentroDelLimite(
        LIMITES_API.emailsComercio,
        String(tenantId),
        "Demasiados envíos de invitaciones",
      );
    }

    // Generar una nueva revoca las vigentes del mismo cliente, en la misma transacción
    const ahora = new Date();
    const invitacion = await prisma.$transaction(async (tx) => {
      await tx.invitacionVinculo.updateMany({
        where: {
          ProveedorTenantId,
          PersonaClienteId: clienteId,
          UsadaEn: null,
          Revocada: false,
          VenceEn: { gt: ahora },
        },
        data: { Revocada: true },
      });
      return tx.invitacionVinculo.create({
        data: {
          ProveedorTenantId,
          PersonaClienteId: clienteId,
          Token: generarTokenInvitacion(),
          Canal: canal,
          VenceEn: venceEn(ahora),
          UsuarioCreadorId: BigInt(usuarioId),
        },
        select: { Id: true, Token: true, VenceEn: true, Canal: true },
      });
    });

    const url = urlInvitacion(invitacion.Token, req.nextUrl.origin);
    const nombreProveedor =
      (await nombrePublicoProveedor(prisma, tenantId))?.nombre ?? "Tu proveedor";

    const respuesta: {
      id: number;
      token: string;
      url: string;
      venceEn: Date;
      canal: typeof invitacion.Canal;
      whatsapp?: { telefono: string | null; texto: string };
      emailEnviado?: boolean;
    } = {
      id: Number(invitacion.Id),
      token: invitacion.Token,
      url,
      venceEn: invitacion.VenceEn,
      canal: invitacion.Canal,
    };

    if (canal === "WHATSAPP") {
      respuesta.whatsapp = {
        telefono: normalizarTelefonoWhatsapp(persona.Telefono),
        texto: textoWhatsappInvitacion(nombreProveedor, url),
      };
    }
    if (canal === "EMAIL" && mail) {
      // Después de la transacción: si el envío falla, la invitación queda igual
      respuesta.emailEnviado = await enviarEmailInvitacion(mail, {
        nombreProveedor,
        url,
        venceEn: invitacion.VenceEn,
      });
    }

    return NextResponse.json(respuesta, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * DELETE `?Id=`: revoca una invitación vigente → `{ success: true, id }`. Una
 * usada, vencida o ya revocada es un 409; la de otro proveedor, un 404.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VINCULOS,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);

    const parsed = idVinculosSchema.safeParse(req.nextUrl.searchParams.get("Id"));
    if (!parsed.success) throw createError.validation("Id inválido");
    const id = BigInt(parsed.data);

    const invitacion = await prisma.invitacionVinculo.findFirst({
      where: { Id: id, ProveedorTenantId },
      select: { UsadaEn: true, Revocada: true, VenceEn: true },
    });
    if (!invitacion) throw createError.notFound("Invitación no encontrada");

    const ahora = new Date();
    if (estadoInvitacion(invitacion, ahora) !== "VIGENTE") {
      throw createError.conflict(MENSAJE_NO_VIGENTE);
    }

    // Condicional: si la usaron o la revocaron entre medio, no se pisa
    const { count } = await prisma.invitacionVinculo.updateMany({
      where: {
        Id: id,
        ProveedorTenantId,
        UsadaEn: null,
        Revocada: false,
        VenceEn: { gt: ahora },
      },
      data: { Revocada: true },
    });
    if (count === 0) throw createError.conflict(MENSAJE_NO_VIGENTE);

    return NextResponse.json({ success: true, id: Number(id) });
  } catch (error) {
    return handleError(error);
  }
}
