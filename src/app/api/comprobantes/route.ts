import { PermisoError } from "@/lib/requirePermiso";
import { alcanceComprobantes, consultarListado } from "@/lib/comprobantes/listado";
import { listadoComprobantesSchema } from "@/lib/validations/listadoComprobantes.schema";
import { DETALLE_TARJETA } from "@/lib/pagos/lineas";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma"; // Assuming this is the correct path for prisma client
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { respuestaDeErrorTexto } from "@/lib/errors/respuestaTexto";
import { GET_PERMISSIONS, SET_PERMISSIONS, TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { TIPOS_COMPROBANTE_FISCAL } from "@/lib/constants/afip";
import { createError } from "@/lib/errors/types";
import {
  exigirCapacidadFiscal,
  resolverAutorizacionFiscal,
} from "@/lib/facturacion/autorizacionFiscal";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import { rechazarPostergacion } from "@/lib/facturacion/politicaAutorizacion.db";
import { createComprobanteBaseSchema } from "@/lib/services/comprobantes";
import { disponiblesPorLinea } from "@/lib/comprobantes/notaCredito";
import { acreditadoDe, aLineaFactura } from "@/lib/comprobantes/notaCredito.db";
import { devueltoDe, SELECT_DEVUELTO } from "@/lib/comprobantes/devolucion.db";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";
import { crearVenta } from "@/lib/ventas/crearVenta";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { consultarSesionCaja } from "@/lib/caja/sesionCaja";
import {
  avisarFactura,
  facturaLista,
  prepararVentaPedido,
} from "@/lib/pedidos/facturarPedido";
import { z } from "zod";

/** Id del pedido B2B que se factura (SPEC-PROV-006 D4): entero positivo, opcional. */
const pedidoB2BIdSchema = z.number().int().positive().nullish();

/**
 * ¿Puede el usuario facturar un pedido B2B? (SPEC-PROV-006 D4, D14, PD5)
 *
 * - Con `pedidos_b2b:set` (o administrador / superadmin): sí.
 * - Sin ese permiso: alcanza con una caja abierta en la sucursal activa (D14, CAJA-3);
 *   la sucursal del depósito la controla `prepararVentaPedido()`.
 *   Si su caja está abierta en OTRA sucursal, 409 con el nombre; sin caja, 403.
 *
 * La escritura de la venta vuelve a exigir la caja dentro de su transacción.
 */
async function exigirPermisoParaFacturarPedido(params: {
  tenantId: number;
  authUserId: string;
  usuarioId: bigint;
  sucursalId: bigint;
  isAdministrador: boolean;
  isSuperAdmin: boolean;
  permissions: string[];
}): Promise<void> {
  if (params.isAdministrador || params.isSuperAdmin) return;
  if (params.permissions.includes(SET_PERMISSIONS.PEDIDOS_B2B)) return;

  // El JWT puede estar viejo: se relee de la base antes de negar el permiso
  try {
    const { calcularPermisosUsuario } = await import("@/lib/auth/updateUserPermissions");
    const actuales = await calcularPermisosUsuario(params.authUserId);
    if (
      actuales.isAdministrador ||
      actuales.isSuperAdmin ||
      actuales.permisos.includes(SET_PERMISSIONS.PEDIDOS_B2B)
    ) {
      return;
    }
  } catch {
    // Si no se puede releer, se sigue por la vía de la caja
  }

  const sesion = await consultarSesionCaja(prisma, {
    tenantId: params.tenantId,
    usuarioId: params.usuarioId,
    sucursalId: params.sucursalId,
  });
  if (sesion.caja && sesion.capacidades.operar) return;

  // ¿Tiene su caja abierta en otra sucursal? Se le dice cuál
  const enOtra = await prisma.caja.findFirst({
    where: {
      TenantId: BigInt(params.tenantId),
      UsuarioAperturaId: params.usuarioId,
      SucursalId: { not: params.sucursalId },
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    },
    select: { Sucursal: { select: { Nombre: true } } },
  });
  if (enOtra) {
    throw createError.conflict(
      `Tu caja está abierta en ${enOtra.Sucursal?.Nombre ?? "otra sucursal"}: cambiá a esa sucursal`,
    );
  }
  throw createError.forbidden(
    "Para facturar un pedido necesitás el permiso de pedidos o tener una caja abierta en esta sucursal",
  );
}

/** Lo que se muestra de la factura que corrige una nota de crédito o débito. */
const SELECT_FACTURA_ASOCIADA = {
  Id: true,
  Numero: true,
  TipoComprobante: true,
  Comprobante_Factura: {
    include: { Persona_Cliente: { include: { Persona: true } } },
  },
} as const;

/** Lo que se muestra del presupuesto o remito que corrige una devolución, y su cliente. */
const SELECT_ORIGEN_DEVOLUCION = {
  Id: true,
  Numero: true,
  TipoComprobante: true,
  Comprobante_Presupuesto: {
    include: { Persona_Cliente: { include: { Persona: true } } },
  },
  Comprobante_Remito: {
    include: { Persona_Cliente: { include: { Persona: true } } },
  },
} as const;

/** Tipos que se corrigen con una devolución: presupuesto y remito de venta. */
const TIPOS_ORIGEN_DEVOLUCION: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
];

// POST: Crear comprobante (venta)
export async function POST(req: NextRequest) {
  try {
    const {
      tenantId,
      user,
      sucursalId: ctxSucursalId,
      isAdministrador,
      isSuperAdmin,
      permissions,
    } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VENTAS,
    });

    const usuario = await prisma.usuario.findFirst({
      where: { AuthUserId: user.id, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: {
          where: {
            EsDefault: true,
          },
          select: {
            EsDefault: true,
            SucursalId: true,
          },
          take: 1,
        },
      },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );
    }

    const body = await req.json();
    const parsed = createComprobanteBaseSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Datos inválidos",
          details: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    // La sucursal activa viene del header (ya validada); sin header, la por defecto
    const sucursalId = ctxSucursalId
      ? BigInt(ctxSucursalId)
      : usuario.Sucursales[0]?.SucursalId;

    if (!sucursalId) {
      return NextResponse.json(
        { error: "Error, Sucursal no encontrada" },
        { status: 401 },
      );
    }

    // Una venta no se deja para autorizar después: se rechaza en lugar de ignorarlo (SPEC-FISC-005)
    await rechazarPostergacion(
      { tenantId: BigInt(tenantId), usuarioId: usuario.Id, sucursalId },
      body,
    );

    // Factura de un pedido B2B (SPEC-PROV-006 D4): el schema no es estricto y descartaría el campo
    const pedidoParseado = pedidoB2BIdSchema.safeParse(
      (body as { pedidoB2BId?: unknown } | null)?.pedidoB2BId,
    );
    if (!pedidoParseado.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: pedidoParseado.error.issues },
        { status: 400 },
      );
    }
    const pedidoB2BId = pedidoParseado.data ?? null;

    // Primero el permiso y después el pedido: quien no puede facturar no se entera si existe
    let ventaPedido: Awaited<ReturnType<typeof prepararVentaPedido>> | null = null;
    if (pedidoB2BId !== null) {
      await exigirPermisoParaFacturarPedido({
        tenantId,
        authUserId: user.id,
        usuarioId: usuario.Id,
        sucursalId,
        isAdministrador,
        isSuperAdmin,
        permissions,
      });
      ventaPedido = await prepararVentaPedido(prisma, {
        tenantId,
        usuarioId: usuario.Id,
        sucursalId,
        pedidoId: pedidoB2BId,
        datosVenta: parsed.data,
      });
    }

    const { comprobante: resultado, esDiferido, fiscal, arcaCompat, avisosStock } = await crearVenta({
      tenantId,
      usuarioId: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      sucursalId,
      datos: parsed.data,
      ...(ventaPedido && { opciones: ventaPedido.opciones, alConfirmar: ventaPedido.alConfirmar }),
    });

    // Después del commit y de ARCA: link de la factura y aviso a la tienda (nunca lanza).
    // Si la factura todavía no tiene CAE, el aviso queda pendiente para la tarea diaria.
    if (ventaPedido) {
      await avisarFactura(prisma, {
        pedidoId: ventaPedido.pedido.id,
        tenantId,
        usuarioId: usuario.Id,
        autorizado: facturaLista(fiscal.estadoVisible),
        origen: req.nextUrl.origin,
      });
    }

    return NextResponse.json(
      {
        comprobante: {
          id: Number(resultado.Id),
          numero: resultado.Numero,
          tipoComprobante: resultado.TipoComprobante,
          total: Number(resultado.Total),
          fecha: resultado.Fecha.toISOString(),
          esDiferido,
          // Campos de siempre, calculados desde el estado fiscal real (SPEC-FISC-003)
          ...arcaCompat,
          fiscal,
          // Foto de lo que se imprime, leída después de ARCA para que traiga
          // la retomada al autorizar (null si falla: la pantalla usa lo actual)
          datosImpresion: await datosImpresionDeComprobanteONulo(resultado.Id, BigInt(tenantId)),
        },
        // Se vendió por encima del disponible con stock negativo permitido (SPEC-PROV-005 D25);
        // sin avisos la respuesta queda igual que antes (R9)
        ...(avisosStock && avisosStock.length > 0 && { avisosStock }),
        // Solo cuando se facturó un pedido B2B
        ...(ventaPedido && {
          pedidoB2B: { id: ventaPedido.pedido.id, numeroTexto: ventaPedido.pedido.numeroTexto },
        }),
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    return respuestaDeErrorTexto(error);
  }
}

/** El detalle lo ve quien vende (`ventas:get`) o quien consulta comprobantes (SPEC-FISC-004 PD1). */
async function sesionParaDetalle(req: NextRequest) {
  try {
    return await getAuthContext({ req, permission: GET_PERMISSIONS.VENTAS });
  } catch (error) {
    if (!(error instanceof PermisoError) || error.status !== 403) throw error;
    return getAuthContext({ req, permission: GET_PERMISSIONS.COMPROBANTES });
  }
}

/** Listado general paginado (SPEC-FISC-004): `comprobantes:get`, solo sucursales con acceso. */
async function listar(req: NextRequest) {
  const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
    req,
    permission: GET_PERMISSIONS.COMPROBANTES,
  });
  const filtros = listadoComprobantesSchema.parse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  const [alcance, arcaActiva] = await Promise.all([
    alcanceComprobantes(prisma, { tenantId, usuarioId, isAdministrador, isSuperAdmin }),
    isFacturacionElectronicaHabilitada(BigInt(tenantId)),
  ]);
  const { data, total } = await consultarListado(prisma, alcance, filtros, {
    arcaActiva,
    ahora: new Date(),
  });
  return NextResponse.json({
    data,
    pagination: {
      total,
      page: filtros.page,
      limit: filtros.limit,
      totalPages: Math.ceil(total / filtros.limit),
    },
    arcaActiva,
  });
}

/** Sin `id`, el listado; con `id`, un comprobante. */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    const detalle = url.searchParams.get("detalle") === "true";
    if (!id) return await listar(req);

    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await sesionParaDetalle(req);

    const tenantIdBigInt = BigInt(tenantId);

    // Fetch comprobante with all related data
    const comprobante = await prisma.comprobante.findUnique({
      where: {
        Id: BigInt(id),
        TenantId: tenantIdBigInt,
      },
      include: {
        // Sin detalle, solo lo mínimo de la FE para calcular el estado visible
        ...(!detalle && {
          FacturaElectronica: {
            select: { Estado: true, EstadoTecnico: true, CAE: true, CbteNumero: true },
          },
        }),
        // Include common relations if detalle is true
        ...(detalle && {
          DetalleComprobante: true,
          FormaPago: { include: { FormaPago_Tarjeta: DETALLE_TARJETA } },
          FacturaElectronica: true,
          Comprobante_Factura: {
            include: {
              Persona_Cliente: { include: { Persona: true } },
            },
          },
          Comprobante_CuentaCorriente: {
            include: {
              Persona_Cliente: { include: { Persona: true } },
            },
          },
          // Nota de Crédito / Débito: la factura que corrige
          Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
            include: {
              Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
                select: SELECT_FACTURA_ASOCIADA,
              },
            },
          },
          Comprobante_NotaDebito: {
            include: { FacturaAsociada: { select: SELECT_FACTURA_ASOCIADA } },
          },
          // Factura: sus notas de crédito (con cantidades) y de débito
          Comprobante_NotaCredito_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            where: {
              Comprobante_Comprobante_NotaCredito_IdToComprobante: { EstaEliminado: false },
            },
            select: {
              Comprobante_Comprobante_NotaCredito_IdToComprobante: {
                select: {
                  Id: true,
                  Numero: true,
                  Total: true,
                  DetalleComprobante: {
                    where: { EstaEliminado: false },
                    select: { ArticuloId: true, Cantidad: true },
                  },
                },
              },
            },
          },
          NotasDebito: {
            where: { Comprobante: { EstaEliminado: false } },
            select: {
              Comprobante: {
                select: { Id: true, Numero: true, Total: true, Fecha: true },
              },
            },
          },
          // Presupuesto y remito: su cliente (para ofrecer o no la cuenta corriente al devolver)
          Comprobante_Presupuesto: {
            include: { Persona_Cliente: { include: { Persona: true } } },
          },
          Comprobante_Remito: {
            include: { Persona_Cliente: { include: { Persona: true } } },
          },
          // Presupuesto o remito: sus devoluciones (con cantidades, SPEC-COMP-003 PD6)
          Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante: {
            where: {
              Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false },
            },
            select: {
              Comprobante_Comprobante_Devolucion_IdToComprobante: {
                select: {
                  Id: true,
                  Numero: true,
                  Total: true,
                  Fecha: true,
                  DetalleComprobante: SELECT_DEVUELTO.Comprobante_Comprobante_Devolucion_IdToComprobante
                    .select.DetalleComprobante,
                },
              },
            },
          },
          // Devolución: el presupuesto o remito que corrige, con su cliente
          Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
            include: {
              Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
                select: SELECT_ORIGEN_DEVOLUCION,
              },
            },
          },
        }),
      },
    });

    if (!comprobante) {
      return NextResponse.json(
        { error: "Comprobante no encontrado" },
        { status: 404 },
      );
    }

    // Además del comercio, el usuario tiene que poder ver la sucursal del comprobante
    // (ADMINISTRADOR y SUPERADMIN, todas las de su comercio). `ventas:get` se mantiene.
    // Un comprobante viejo sin sucursal solo lo ven ADMINISTRADOR y SUPERADMIN.
    const tieneAcceso =
      comprobante.SucursalId == null
        ? isAdministrador || isSuperAdmin
        : (
            await resolverAutorizacionFiscal(prisma, {
              tenantId,
              usuarioId,
              sucursalId: comprobante.SucursalId,
            })
          ).accesoSucursal;
    if (!tieneAcceso) {
      throw createError.forbidden("No tenés acceso a la sucursal de este comprobante");
    }

    // Estado fiscal que ve el operador (los 8 de SPEC-FISC-003 §8.1). Una factura sin FE
    // en un comercio que no emite con ARCA es "No aplica", igual que la respuesta de la venta.
    const feDelComprobante = (comprobante as any).FacturaElectronica;
    const esTipoFiscal = (TIPOS_COMPROBANTE_FISCAL as readonly number[]).includes(
      comprobante.TipoComprobante,
    );
    const requiereArca =
      esTipoFiscal &&
      (!!feDelComprobante || (await isFacturacionElectronicaHabilitada(tenantIdBigInt)));
    const estadoVisible = estadoVisibleDe(feDelComprobante, { requiereArca });
    // Sin detalle no se devuelve la FE: era solo para calcular el estado
    const { FacturaElectronica: _fe, ...comprobanteBase } = comprobante as any;
    const comprobanteRespuesta = detalle ? comprobante : comprobanteBase;

    // Factura que corrige (si es Nota de Crédito o de Débito)
    const asociada =
      (comprobante as any).Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
        ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante ??
      (comprobante as any).Comprobante_NotaDebito?.FacturaAsociada ??
      null;

    // Devolución: el presupuesto o remito que corrige (con su cliente)
    const origenDevolucion =
      (comprobante as any).Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante
        ?.Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante ?? null;

    // Resolve Cliente for convenience
    let cliente = null;
    let clienteCtaCteHabilitada = false;
    const clienteFactura =
      (comprobante as any).Comprobante_Factura?.Persona_Cliente ??
      asociada?.Comprobante_Factura?.Persona_Cliente ??
      (comprobante as any).Comprobante_Presupuesto?.Persona_Cliente ??
      (comprobante as any).Comprobante_Remito?.Persona_Cliente ??
      origenDevolucion?.Comprobante_Presupuesto?.Persona_Cliente ??
      origenDevolucion?.Comprobante_Remito?.Persona_Cliente;
    if (clienteFactura) {
      cliente = clienteFactura.Persona;
      clienteCtaCteHabilitada = !!clienteFactura.ActivarCtaCte;
    } else if (comprobante.Comprobante_CuentaCorriente) {
      cliente = (comprobante.Comprobante_CuentaCorriente as any).Persona_Cliente
        .Persona;
    }

    const facturaAsociada = asociada
      ? {
          id: Number(asociada.Id),
          numero: asociada.Numero,
          tipoComprobante: asociada.TipoComprobante,
        }
      : null;
    const notasDebito = ((comprobante as any).NotasDebito ?? []).map(
      (n: { Comprobante: { Id: bigint; Numero: number; Total: unknown; Fecha: Date } }) => ({
        id: Number(n.Comprobante.Id),
        numero: n.Comprobante.Numero,
        total: Number(n.Comprobante.Total),
        fecha: n.Comprobante.Fecha,
      }),
    );

    const creditos: any[] =
      (comprobante as any)
        .Comprobante_NotaCredito_Comprobante_NotaCredito_ComprobanteIdToComprobante ?? [];
    const notasCredito = creditos.map((n) => {
      const c = n.Comprobante_Comprobante_NotaCredito_IdToComprobante;
      return { id: Number(c.Id), numero: c.Numero, total: Number(c.Total) };
    });
    // Factura: cuánto queda por acreditar de cada renglón (por Id de renglón)
    const disponibleNotaCredito = comprobante.Comprobante_Factura
      ? Object.fromEntries(
          disponiblesPorLinea(
            ((comprobante as any).DetalleComprobante ?? []).map(aLineaFactura),
            acreditadoDe(creditos),
          ),
        )
      : {};

    // Presupuesto o remito: sus devoluciones y cuánto queda por devolver de cada
    // renglón (por Id de renglón; lo devuelto se cuenta por artículo, como la NC)
    const devolucionesDb: any[] =
      (comprobante as any)
        .Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante ?? [];
    const devoluciones = devolucionesDb.map((d) => {
      const c = d.Comprobante_Comprobante_Devolucion_IdToComprobante;
      return {
        id: Number(c.Id),
        numero: c.Numero,
        total: Number(c.Total),
        fecha: c.Fecha,
      };
    });
    const disponibleDevolucion = TIPOS_ORIGEN_DEVOLUCION.includes(comprobante.TipoComprobante)
      ? Object.fromEntries(
          disponiblesPorLinea(
            ((comprobante as any).DetalleComprobante ?? []).map(aLineaFactura),
            devueltoDe(devolucionesDb),
          ),
        )
      : {};
    // Devolución: el comprobante que corrige
    const origenDeDevolucion = origenDevolucion
      ? {
          id: Number(origenDevolucion.Id),
          tipoComprobante: origenDevolucion.TipoComprobante,
          numero: origenDevolucion.Numero,
        }
      : null;

    return new NextResponse(
      JSON.stringify({
        ...comprobanteRespuesta,
        estadoVisible,
        cliente,
        clienteCtaCteHabilitada,
        facturaAsociada,
        notasDebito,
        notasCredito,
        disponibleNotaCredito,
        devoluciones,
        disponibleDevolucion,
        origenDevolucion: origenDeDevolucion,
        // Datos que se imprimen: la foto de la emisión o, si no hay, los actuales
        datosImpresion: await datosImpresionDeComprobanteONulo(comprobante.Id, tenantIdBigInt),
      }),
      {
        headers: { "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    return handleError(error);
  }
}

/** Subestados técnicos en los que se puede corregir fecha o tipo (SPEC-FISC-003 §9.3). */
const ESTADOS_CORREGIBLES = [
  "RECHAZO_ARCA_CONFIRMADO",
  "ERROR_PREVALIDACION",
  "NO_SOLICITADA",
] as const;

// PATCH: corregir fecha o tipo de un comprobante rechazado por ARCA, con error de
// prevalidación o que todavía no se solicitó. El intento viejo queda en el historial
// (IntentoFacturaElectronica); acá solo se limpia lo que la FE tenía de ese intento.
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMPROBANTES,
    });

    const body = await req.json();
    const { comprobanteId, fecha, tipoComprobante } = body;

    if (!comprobanteId || (!fecha && !tipoComprobante)) {
      return NextResponse.json(
        { error: "comprobanteId y fecha o tipoComprobante son requeridos" },
        { status: 400 },
      );
    }

    const tenantIdBigInt = BigInt(tenantId);
    const comprobanteIdBigInt = BigInt(comprobanteId);

    // Buscar el comprobante
    const comprobante = await prisma.comprobante.findUnique({
      where: {
        Id: comprobanteIdBigInt,
        TenantId: tenantIdBigInt,
      },
      include: {
        FacturaElectronica: true,
      },
    });

    if (!comprobante) {
      return NextResponse.json(
        { error: "Comprobante no encontrado" },
        { status: 404 },
      );
    }

    // Permiso releído de la base y acceso a la sucursal DEL comprobante
    // (el header x-sucursal-id no alcanza)
    // (un comprobante viejo sin sucursal solo lo corrige ADMINISTRADOR o SUPERADMIN)
    if (comprobante.SucursalId == null) {
      if (!isAdministrador && !isSuperAdmin) {
        throw createError.forbidden("No tenés permiso para corregir este comprobante");
      }
    } else {
      const autorizacion = await resolverAutorizacionFiscal(prisma, {
        tenantId,
        usuarioId,
        sucursalId: comprobante.SucursalId,
      });
      exigirCapacidadFiscal(
        autorizacion,
        "gestionarComprobantes",
        "No tenés permiso para corregir comprobantes de esta sucursal",
      );
    }

    // Solo se corrige con FE y en un estado que nunca tuvo (o ya perdió) un envío en vuelo
    const fe = comprobante.FacturaElectronica;
    // Sin registro también se corrige si es una factura o nota que falta autorizar ("No")
    const faltaAutorizar =
      !fe &&
      (TIPOS_COMPROBANTE_FISCAL as readonly number[]).includes(comprobante.TipoComprobante) &&
      (await isFacturacionElectronicaHabilitada(tenantIdBigInt));
    if (!fe && !faltaAutorizar) {
      return NextResponse.json(
        { error: "Este comprobante no tiene factura electrónica asociada" },
        { status: 400 },
      );
    }

    const corregible =
      !fe ||
      (fe.Estado !== "AUTORIZADO" &&
        (ESTADOS_CORREGIBLES as readonly string[]).includes(fe.EstadoTecnico));
    if (!corregible) {
      throw createError.conflict(
        `Solo se puede corregir un comprobante rechazado por ARCA, con error de validación o sin solicitar. Estado actual: ${estadoVisibleDe(fe)}.`,
      );
    }

    const updateData: any = {};

    if (fecha) {
      // "AAAA-MM-DD" se guarda al mediodía de Argentina (15:00 UTC): así
      // cualquier conversión de zona da el mismo día. Con hora, se respeta.
      const fechaDate = /^\d{4}-\d{2}-\d{2}$/.test(String(fecha))
        ? new Date(`${fecha}T12:00:00-03:00`)
        : new Date(fecha);
      if (isNaN(fechaDate.getTime())) {
        return NextResponse.json(
          { error: "Fecha inválida" },
          { status: 400 },
        );
      }
      updateData.Fecha = fechaDate;
    }

    if (tipoComprobante) {
      // Solo se cambia entre Factura A/B/C: las notas de crédito y débito
      // toman su letra de la factura asociada.
      const FACTURAS: number[] = [
        TIPO_COMPROBANTE_VENTA.FACTURA_A,
        TIPO_COMPROBANTE_VENTA.FACTURA_B,
        TIPO_COMPROBANTE_VENTA.FACTURA_C,
      ];
      const tipoValido =
        FACTURAS.includes(Number(tipoComprobante)) &&
        FACTURAS.includes(comprobante.TipoComprobante);
      if (!tipoValido) {
        return NextResponse.json(
          { error: "Tipo de comprobante inválido" },
          { status: 400 },
        );
      }
      updateData.TipoComprobante = tipoComprobante;
    }

    const eraRechazo = fe?.EstadoTecnico === "RECHAZO_ARCA_CONFIRMADO";

    await prisma.$transaction(async (tx) => {
      if (!fe) {
        // Condicional: si entre medio se pidió la autorización, ya tiene registro y no se toca
        const corregido = await tx.comprobante.updateMany({
          where: {
            Id: comprobanteIdBigInt,
            TenantId: tenantIdBigInt,
            FacturaElectronica: { is: null },
          },
          data: updateData,
        });
        if (corregido.count !== 1) {
          throw createError.conflict(
            "El comprobante cambió de estado mientras se corregía. Volvé a abrirlo y reintentá.",
          );
        }
        return;
      }

      // Condicional: si entre la lectura y acá otro proceso tomó la FE (reproceso,
      // lote), no se pisa nada
      const limpia = await tx.facturaElectronica.updateMany({
        where: {
          Id: fe.Id,
          Estado: { not: "AUTORIZADO" },
          EstadoTecnico: { in: [...ESTADOS_CORREGIBLES] },
        },
        data: {
          Estado: "PENDIENTE",
          EstadoTecnico: "NO_SOLICITADA",
          CbteNumero: null,
          CAE: null,
          CAEFchVto: null,
          Resultado: null,
          Observaciones: null,
          IntentoVigenteId: null,
          // Identidad del intento viejo: el próximo la congela de nuevo al reservar
          CuitEmisor: null,
          EntornoProduccion: null,
          CbteFch: null,
          FechaAutorizacionArca: null,
          // Request/response del rechazo ya están en el intento (PayloadNormalizado y Evidencia)
          ...(eraRechazo && fe.IntentoVigenteId != null && {
            RequestXml: null,
            ResponseXml: null,
          }),
        },
      });
      if (limpia.count !== 1) {
        throw createError.conflict(
          "El comprobante cambió de estado mientras se corregía. Volvé a abrirlo y reintentá.",
        );
      }

      await tx.comprobante.update({
        where: { Id: comprobanteIdBigInt },
        data: updateData,
      });

      // Constancia en el historial: cuelga del intento vigente o, si no hay, del último
      const intentoId =
        fe.IntentoVigenteId ??
        (
          await tx.intentoFacturaElectronica.findFirst({
            where: { ComprobanteId: comprobanteIdBigInt, TenantId: tenantIdBigInt },
            orderBy: { IntentoNumero: "desc" },
            select: { Id: true },
          })
        )?.Id;
      if (intentoId != null) {
        await tx.eventoIntentoFiscal.create({
          data: {
            TenantId: tenantIdBigInt,
            IntentoId: intentoId,
            Tipo: "OBSERVACION",
            UsuarioId: BigInt(usuarioId),
            Mensaje: "Se corrigió el comprobante para volver a solicitar la autorización",
            Evidencia: {
              accion: "CORRECCION_COMPROBANTE",
              estadoTecnicoAnterior: fe.EstadoTecnico,
              ...(fecha && {
                fecha: {
                  antes: comprobante.Fecha.toISOString(),
                  despues: updateData.Fecha.toISOString(),
                },
              }),
              ...(tipoComprobante && {
                tipoComprobante: {
                  antes: comprobante.TipoComprobante,
                  despues: Number(tipoComprobante),
                },
              }),
            },
          },
        });
      }
    });

    return NextResponse.json({
      message: "Comprobante actualizado correctamente",
      ...(fecha && { fecha: updateData.Fecha }),
      ...(tipoComprobante && { tipoComprobante }),
    });
  } catch (error) {
    return handleError(error);
  }
}
