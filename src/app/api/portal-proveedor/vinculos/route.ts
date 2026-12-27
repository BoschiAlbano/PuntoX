/**
 * Vínculos comerciales, lado proveedor (SPEC-PROV-003, §5.2).
 *
 * - GET: listado paginado (`?estado=&q=`) o un vínculo (`?Id=`) con los datos de la
 *   tienda (D10) y los clientes sugeridos por CUIT.
 * - PATCH: aprobar, rechazar, suspender, bloquear y reactivar (D2, D8, D9).
 *
 * El comercio sale siempre de la sesión (R1): todo filtra por `ProveedorTenantId`
 * y un vínculo de otro proveedor es un 404. Lo que se ve de la tienda sale solo de
 * `perfiles.ts` (D10, R9). La búsqueda `q` filtra en la base por la configuración
 * de las tiendas ya vinculadas con este proveedor (ver `filtroBusqueda`).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import { MENSAJE_PLAZO_SIN_CTA_CTE } from "@/lib/clientes/crearCliente";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { asegurarSeguimiento } from "@/lib/marketplace/seguimiento";
import {
  notificarAdministradores,
  type DatosNotificacion,
} from "@/lib/notificaciones/notificar";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import {
  assertClienteDelTenant,
  assertReferenciasDelTenant,
} from "@/lib/tenant/pertenencia";
import {
  estadosQuerySchema,
  idVinculosSchema,
  patchVinculoSchema,
  type PatchVinculoInput,
} from "@/lib/validations/vinculos.schema";
import { crearClienteDesdeTienda } from "@/lib/vinculos/clienteDesdeTienda";
import { cuitValido, normalizarCuit } from "@/lib/vinculos/invitacion";
import { motivoObligatorio, transicion } from "@/lib/vinculos/estados";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { datosTienda, nombrePublicoProveedor } from "@/lib/vinculos/perfiles";
import { Prisma } from "../../../../../prisma/generated/prisma";

export const MENSAJE_CLIENTE_YA_VINCULADO =
  "Ese cliente ya está vinculado con otra tienda";
const MENSAJE_VINCULO_CAMBIO =
  "El vínculo cambió mientras lo modificabas; recargá y probá de nuevo";

/** Máximo de filas por página: cada fila lee la tienda con `datosTienda` (D10). */
const LIMITE_MAXIMO = 50;

const ESTADO_AVISO = {
  APROBAR: { tipo: "SUCCESS", titulo: "Solicitud aprobada" },
  RECHAZAR: { tipo: "WARNING", titulo: "Solicitud rechazada" },
  SUSPENDER: { tipo: "WARNING", titulo: "Vínculo suspendido" },
  BLOQUEAR: { tipo: "ERROR", titulo: "Vínculo bloqueado" },
  REACTIVAR: { tipo: "SUCCESS", titulo: "Vínculo reactivado" },
} as const satisfies Record<
  PatchVinculoInput["accion"],
  { tipo: DatosNotificacion["tipo"]; titulo: string }
>;

/** Lee `?Id=` (vacío si no viene) y lo valida: 400 si no es un id. */
function idDeLaQuery(req: NextRequest): bigint | null {
  const crudo = req.nextUrl.searchParams.get("Id");
  if (crudo === null || crudo === "") return null;
  const parsed = idVinculosSchema.safeParse(crudo);
  if (!parsed.success) throw createError.validation("Id inválido");
  return BigInt(parsed.data);
}

/** Convierte `{ Id, Nombre, Apellido }` en `{ id, nombre }`. */
function clienteResumen(persona: { Id: bigint; Nombre: string; Apellido: string }) {
  return { id: Number(persona.Id), nombre: nombreCliente(persona) };
}

/**
 * Filtro de `?q=` sobre la `Configuracion` de la tienda: razón social, nombre de
 * fantasía o CUIT (con o sin guiones). Se resuelve en la base, pero solo entre las
 * tiendas ya vinculadas con este proveedor (el filtro cuelga de sus vínculos), así
 * que nunca se busca en tiendas ajenas. Mira cualquier `Configuracion` no eliminada
 * de la tienda, no solo la última: alcanza para un buscador.
 */
function filtroBusqueda(q: string): Prisma.VinculoComercialWhereInput {
  const digitos = normalizarCuit(q);
  const condiciones: Prisma.ConfiguracionWhereInput[] = [
    { RazonSocial: { contains: q, mode: "insensitive" } },
    { NombreFantasia: { contains: q, mode: "insensitive" } },
    { Cuit: { contains: q } },
  ];
  if (digitos.length >= 3 && digitos !== q) {
    condiciones.push({ Cuit: { contains: digitos } });
  }
  return {
    TiendaTenant: {
      Configuraciones: { some: { EstaEliminado: false, OR: condiciones } },
    },
  };
}

/** Lo que se lee de cada vínculo. */
const SELECT_VINCULO = {
  Id: true,
  TiendaTenantId: true,
  SucursalEntregaId: true,
  PersonaClienteId: true,
  Estado: true,
  Origen: true,
  MensajeSolicitud: true,
  MotivoEstado: true,
  FechaSolicitud: true,
  FechaEstado: true,
} as const satisfies Prisma.VinculoComercialSelect;

/** Campos del vínculo que ve el proveedor, sin la tienda ni el cliente. */
function filaVinculo(v: {
  Id: bigint;
  Estado: string;
  Origen: string;
  MensajeSolicitud: string | null;
  MotivoEstado: string | null;
  FechaSolicitud: Date;
  FechaEstado: Date;
}) {
  return {
    id: Number(v.Id),
    estado: v.Estado,
    origen: v.Origen,
    mensajeSolicitud: v.MensajeSolicitud,
    motivoEstado: v.MotivoEstado,
    fechaSolicitud: v.FechaSolicitud,
    fechaEstado: v.FechaEstado,
  };
}

/**
 * GET: sin `Id`, listado `{ data, pagination }`; con `?Id=`, el vínculo completo.
 *
 * Fila: `{ id, estado, origen, mensajeSolicitud, motivoEstado, fechaSolicitud,
 * fechaEstado, tienda: { nombre, razonSocial, cuit, localidad, sucursalEntrega } | null,
 * cliente: { id, nombre } | null }`.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.VINCULOS,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);

    const id = idDeLaQuery(req);
    if (id !== null) return await detalle(ProveedorTenantId, id);

    const params = parsePaginationParams(req, LIMITE_MAXIMO);
    const estados = estadosQuerySchema.parse(
      req.nextUrl.searchParams.get("estado") ?? "",
    );
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim();

    const where: Prisma.VinculoComercialWhereInput = {
      ProveedorTenantId,
      ...(estados.length > 0 ? { Estado: { in: estados } } : {}),
      ...(q ? filtroBusqueda(q) : {}),
    };

    const [total, vinculos] = await Promise.all([
      prisma.vinculoComercial.count({ where }),
      prisma.vinculoComercial.findMany({
        where,
        orderBy: [{ FechaEstado: "desc" }, { Id: "desc" }],
        skip: params.skip,
        take: params.limit,
        select: SELECT_VINCULO,
      }),
    ]);

    // Clientes asociados: un solo pedido, siempre filtrado por el tenant de la sesión
    const clienteIds = vinculos
      .map((v) => v.PersonaClienteId)
      .filter((x): x is bigint => x !== null);
    const personas = clienteIds.length
      ? await prisma.persona.findMany({
          where: { Id: { in: clienteIds }, TenantId: ProveedorTenantId },
          select: { Id: true, Nombre: true, Apellido: true },
        })
      : [];
    const personaPorId = new Map(personas.map((p) => [String(p.Id), p]));

    const data = await Promise.all(
      vinculos.map(async (v) => {
        const tienda = await datosTienda(prisma, v.TiendaTenantId, v.SucursalEntregaId);
        const persona = v.PersonaClienteId
          ? personaPorId.get(String(v.PersonaClienteId))
          : undefined;
        return {
          ...filaVinculo(v),
          tienda: tienda
            ? {
                nombre: tienda.nombreFantasia ?? tienda.razonSocial,
                razonSocial: tienda.razonSocial,
                cuit: tienda.cuit,
                localidad: tienda.localidad,
                sucursalEntrega: tienda.sucursalEntrega,
              }
            : null,
          cliente: persona ? clienteResumen(persona) : null,
        };
      }),
    );

    return NextResponse.json(createPaginationResponse(data, total, params));
  } catch (error) {
    return handleError(error);
  }
}

/**
 * `?Id=`: el vínculo con los datos de la tienda (D10) y `clientesSugeridos`: clientes
 * del proveedor con el mismo CUIT que la tienda y sin vínculo.
 *
 * `{ ...fila, tienda: { nombre, ...datosTienda } | null, cliente, clientesSugeridos:
 * [{ id, nombre, mail }] }`.
 */
async function detalle(ProveedorTenantId: bigint, id: bigint) {
  const vinculo = await prisma.vinculoComercial.findFirst({
    where: { Id: id, ProveedorTenantId },
    select: SELECT_VINCULO,
  });
  if (!vinculo) throw createError.notFound("Vínculo no encontrado");

  const tienda = await datosTienda(
    prisma,
    vinculo.TiendaTenantId,
    vinculo.SucursalEntregaId,
  );

  const cliente = vinculo.PersonaClienteId
    ? await prisma.persona.findFirst({
        where: { Id: vinculo.PersonaClienteId, TenantId: ProveedorTenantId },
        select: { Id: true, Nombre: true, Apellido: true },
      })
    : null;

  // Sugeridos: mismo CUIT (la tienda tiene que tener uno válido, D14), sin otro vínculo
  const sugeridos =
    tienda && cuitValido(tienda.cuit)
      ? await prisma.persona.findMany({
          where: {
            TenantId: ProveedorTenantId,
            EstaEliminado: false,
            Dni: normalizarCuit(tienda.cuit),
            Persona_Cliente: { is: { Vinculo: { is: null } } },
          },
          orderBy: { Id: "asc" },
          take: 20,
          select: { Id: true, Nombre: true, Apellido: true, Mail: true },
        })
      : [];

  return NextResponse.json({
    ...filaVinculo(vinculo),
    tienda: tienda
      ? { nombre: tienda.nombreFantasia ?? tienda.razonSocial, ...tienda }
      : null,
    cliente: cliente ? clienteResumen(cliente) : null,
    clientesSugeridos: sugeridos.map((p) => ({
      ...clienteResumen(p),
      mail: p.Mail,
    })),
  });
}

type Tx = Prisma.TransactionClient;

/**
 * Aplica las condiciones al cliente existente con las reglas de CTA-001: el plazo
 * requiere la cuenta corriente (la nueva o la que ya tenía) y se borra si se apaga;
 * la lista de precios tiene que ser del proveedor.
 */
async function aplicarCondiciones(
  tx: Tx,
  tenantId: number,
  personaClienteId: bigint,
  condiciones: NonNullable<PatchVinculoInput["condiciones"]>,
) {
  const actual = await tx.persona_Cliente.findUnique({
    where: { Id: personaClienteId },
    select: { ActivarCtaCte: true },
  });
  const ctaCteQuedaActiva = condiciones.activarCtaCte ?? actual?.ActivarCtaCte ?? false;
  if (condiciones.diasPlazoPago != null && !ctaCteQuedaActiva) {
    throw createError.validation(MENSAJE_PLAZO_SIN_CTA_CTE);
  }

  if (condiciones.listaPrecioId) {
    await assertReferenciasDelTenant(
      tenantId,
      { listaPrecioIds: [condiciones.listaPrecioId] },
      tx,
    );
  }

  const data: Prisma.Persona_ClienteUpdateInput = {};
  if (condiciones.activarCtaCte !== undefined) data.ActivarCtaCte = condiciones.activarCtaCte;
  // El plazo se guarda tal cual llega; al apagar la cuenta corriente se borra
  if (condiciones.activarCtaCte === false) data.DiasPlazoPago = null;
  else if (condiciones.diasPlazoPago !== undefined) {
    data.DiasPlazoPago = condiciones.diasPlazoPago;
  }
  if (condiciones.tieneLimiteCompra !== undefined) {
    data.TieneLimiteCompra = condiciones.tieneLimiteCompra;
  }
  if (condiciones.montoMaximoCtaCte !== undefined) {
    data.MontoMaximoCtaCte = new Prisma.Decimal(condiciones.montoMaximoCtaCte);
  }
  if (condiciones.listaPrecioId !== undefined) {
    data.ListaPrecio = condiciones.listaPrecioId
      ? { connect: { Id: BigInt(condiciones.listaPrecioId) } }
      : { disconnect: true };
  }

  if (Object.keys(data).length > 0) {
    await tx.persona_Cliente.update({ where: { Id: personaClienteId }, data });
  }
}

/** Cliente que queda asociado al aprobar: uno existente o uno creado desde la tienda. */
async function resolverCliente(
  tx: Tx,
  params: {
    tenantId: number;
    vinculoId: bigint;
    tiendaTenantId: bigint;
    cliente: NonNullable<PatchVinculoInput["cliente"]>;
    condiciones: PatchVinculoInput["condiciones"];
  },
): Promise<{ id: bigint; nombre: string; creado: boolean }> {
  const { tenantId, cliente, condiciones } = params;

  if ("personaClienteId" in cliente) {
    const personaClienteId = BigInt(cliente.personaClienteId);
    await assertClienteDelTenant(tenantId, personaClienteId, tx);

    const persona = await tx.persona.findFirst({
      where: { Id: personaClienteId, TenantId: BigInt(tenantId) },
      select: { Id: true, Nombre: true, Apellido: true },
    });
    if (!persona) {
      throw createError.validation(
        "El cliente elegido no existe o está inactivo en este comercio",
      );
    }
    if (esConsumidorFinal(persona)) {
      throw createError.validation(
        "El Consumidor Final no puede vincularse con una tienda",
      );
    }

    // R3: un cliente tiene como mucho un vínculo
    const otro = await tx.vinculoComercial.findUnique({
      where: { PersonaClienteId: personaClienteId },
      select: { Id: true },
    });
    if (otro && otro.Id !== params.vinculoId) {
      throw createError.conflict(MENSAJE_CLIENTE_YA_VINCULADO);
    }

    if (condiciones) await aplicarCondiciones(tx, tenantId, personaClienteId, condiciones);
    return { id: personaClienteId, nombre: nombreCliente(persona), creado: false };
  }

  // Crear el cliente con los datos de la tienda (D8, D13)
  const completado = cliente.crear;
  const creado = await crearClienteDesdeTienda(tx, {
    proveedorTenantId: tenantId,
    tiendaTenantId: params.tiendaTenantId,
    completado: {
      mail: completado.mail,
      localidadId: completado.localidadId,
      condicionIvaId: completado.condicionIvaId,
    },
    condiciones: condiciones
      ? {
          listaPrecioId: condiciones.listaPrecioId,
          activarCtaCte: condiciones.activarCtaCte,
          tieneLimiteCompra: condiciones.tieneLimiteCompra,
          montoMaximoCtaCte: condiciones.montoMaximoCtaCte,
          diasPlazoPago: condiciones.diasPlazoPago,
        }
      : undefined,
  });
  return {
    id: BigInt(creado.id),
    nombre: nombreCliente({ Nombre: creado.nombre, Apellido: creado.apellido }),
    creado: true,
  };
}

/** Texto del aviso a la tienda (D11). */
function mensajeAviso(
  accion: PatchVinculoInput["accion"],
  proveedor: string,
  motivo: string | null,
): string {
  switch (accion) {
    case "APROBAR":
      return `${proveedor} aprobó tu solicitud`;
    case "RECHAZAR":
      return motivo
        ? `${proveedor} rechazó tu solicitud: ${motivo}`
        : `${proveedor} rechazó tu solicitud`;
    case "SUSPENDER":
      return `${proveedor} suspendió el vínculo: ${motivo ?? ""}`.trim();
    case "BLOQUEAR":
      return `${proveedor} bloqueó el vínculo: ${motivo ?? ""}`.trim();
    case "REACTIVAR":
      return `${proveedor} reactivó el vínculo`;
  }
}

/**
 * Avisa a los administradores de la tienda (D11, PD8). Nunca frena la operación:
 * un aviso que no sale se registra y listo. Es la única escritura en el otro
 * comercio que la spec permite (R2).
 */
async function avisarATienda(
  tenantId: number,
  tiendaTenantId: bigint,
  vinculoId: bigint,
  accion: PatchVinculoInput["accion"],
  motivo: string | null,
) {
  try {
    const proveedor =
      (await nombrePublicoProveedor(prisma, tenantId))?.nombre ?? "Tu proveedor";
    await notificarAdministradores(tiendaTenantId, {
      tipo: ESTADO_AVISO[accion].tipo,
      titulo: ESTADO_AVISO[accion].titulo,
      mensaje: mensajeAviso(accion, proveedor, motivo),
      accionUrl: "/compras/marketplace/proveedores",
      entidadTipo: "VinculoComercial",
      entidadId: String(vinculoId),
    });
  } catch (error) {
    console.error("[vinculos] No se pudo avisar a la tienda:", error);
  }
}

/** ¿Es el error de unicidad de Prisma (P2002)? */
function esViolacionDeUnico(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * PATCH `{ id, accion, motivo?, cliente?, condiciones? }`: cambia el estado del
 * vínculo (D2). Responde `{ id, estado, motivoEstado, fechaEstado, cliente:
 * { id, nombre } | null, clienteCreado }`.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VINCULOS,
      tipoComercio: "PROVEEDOR",
    });
    const ProveedorTenantId = BigInt(tenantId);

    const body = patchVinculoSchema.parse(await req.json().catch(() => null));
    const { accion } = body;
    const vinculoId = BigInt(body.id);
    const motivo = body.motivo?.trim() || null;

    const resultado = await prisma.$transaction(async (tx) => {
      const vinculo = await tx.vinculoComercial.findFirst({
        where: { Id: vinculoId, ProveedorTenantId },
        select: { Id: true, Estado: true, TiendaTenantId: true, PersonaClienteId: true },
      });
      if (!vinculo) throw createError.notFound("Vínculo no encontrado");

      // R7: solo las transiciones de D2 (409 con el estado actual)
      const estadoNuevo = transicion(
        vinculo.Estado,
        accion,
        "PROVEEDOR",
      );
      if (motivoObligatorio(accion) && !motivo) {
        throw createError.validation("Indicá el motivo");
      }

      let cliente: { id: bigint; nombre: string; creado: boolean } | null = null;
      if (accion === "APROBAR") {
        if (!body.cliente) {
          throw createError.validation(
            "Elegí un cliente existente o creá uno nuevo para aprobar la solicitud",
          );
        }
        cliente = await resolverCliente(tx, {
          tenantId,
          vinculoId,
          tiendaTenantId: vinculo.TiendaTenantId,
          cliente: body.cliente,
          condiciones: body.condiciones,
        });
      }

      // PD1: cambio condicional por el estado que leímos; si otro cambió antes, 409
      const ahora = new Date();
      let actualizadas: { count: number };
      try {
        actualizadas = await tx.vinculoComercial.updateMany({
          where: { Id: vinculoId, ProveedorTenantId, Estado: vinculo.Estado },
          data: {
            Estado: estadoNuevo,
            ...(cliente ? { PersonaClienteId: cliente.id } : {}),
            // Aprobar y reactivar limpian el motivo; rechazar, suspender y bloquear lo guardan
            MotivoEstado:
              accion === "APROBAR" || accion === "REACTIVAR" ? null : motivo,
            FechaEstado: ahora,
            UsuarioEstadoId: BigInt(usuarioId),
          },
        });
      } catch (error) {
        // R3: PersonaClienteId único (dos aprobaciones del mismo cliente a la vez)
        if (esViolacionDeUnico(error)) {
          throw createError.conflict(MENSAJE_CLIENTE_YA_VINCULADO);
        }
        throw error;
      }
      if (actualizadas.count === 0) {
        throw createError.conflict(MENSAJE_VINCULO_CAMBIO, {
          estadoActual: vinculo.Estado,
        });
      }

      // SPEC-PROV-012 D1: el cliente nuevo empieza a seguir; reactivar no lo vuelve a crear (PD3)
      if (accion === "APROBAR") {
        await asegurarSeguimiento(tx, {
          proveedorTenantId: ProveedorTenantId,
          tiendaTenantId: vinculo.TiendaTenantId,
        });
      }

      return {
        tiendaTenantId: vinculo.TiendaTenantId,
        estado: estadoNuevo,
        motivoEstado:
          accion === "APROBAR" || accion === "REACTIVAR" ? null : motivo,
        fechaEstado: ahora,
        cliente,
        personaClienteId: cliente?.id ?? vinculo.PersonaClienteId,
      };
    });

    // Aviso a la tienda (D11): después de confirmar, sin frenar la respuesta si falla
    await avisarATienda(
      tenantId,
      resultado.tiendaTenantId,
      vinculoId,
      accion,
      resultado.motivoEstado,
    );

    return NextResponse.json({
      id: Number(vinculoId),
      estado: resultado.estado,
      motivoEstado: resultado.motivoEstado,
      fechaEstado: resultado.fechaEstado,
      cliente: resultado.cliente
        ? { id: Number(resultado.cliente.id), nombre: resultado.cliente.nombre }
        : null,
      clienteCreado: resultado.cliente?.creado ?? false,
    });
  } catch (error) {
    return handleError(error);
  }
}
