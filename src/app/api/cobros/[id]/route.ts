import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
  TIPO_MOVIMIENTO,
  SET_PERMISSIONS,
} from "@/lib/constants/comprobantes";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { rechazarPostergacion } from "@/lib/facturacion/politicaAutorizacion.db";
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { fijarVencimientoPago } from "@/lib/cuentaCorriente";
import { guardarLineaDePago, validarLineasDePago } from "@/lib/pagos/lineas";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";
import {
  respuestaFiscalSinEnvio,
  type CompatArca,
  type RespuestaFiscal,
} from "@/lib/facturacion/respuestaFiscal";

const cobrarSchema = z.object({
  formasPago: z.array(lineaPagoSchema("COBRO_DIFERIDO")).min(1, "Debe ingresar al menos una forma de pago"),
  clienteId: z.number().int().positive().optional(), // Solo si se cambia Consumidor Final
  tipoComprobante: z
    .number()
    .int()
    .refine(
      (v) =>
        [
          TIPO_COMPROBANTE_VENTA.FACTURA_A,
          TIPO_COMPROBANTE_VENTA.FACTURA_B,
          TIPO_COMPROBANTE_VENTA.FACTURA_C,
          TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
        ].includes(v as any),
      "Tipo de comprobante inválido",
    )
    .optional(),
});

/**
 * Campo acumulador de entrada de `Caja` según el medio. La cuenta corriente no
 * tiene: es crédito otorgado, no dinero recibido (SPEC-CAJA-001 plan, "Ledger y reportes").
 */
function campoEntradaCaja(tipoPago: number): string | undefined {
  switch (tipoPago) {
    case TIPO_PAGO.EFECTIVO:
      return "TotalEntradaEfectivo";
    case TIPO_PAGO.TARJETA:
      return "TotalEntradaTarjeta";
    case TIPO_PAGO.CHEQUE:
      return "TotalEntradaCheque";
    case TIPO_PAGO.TRANSFERENCIA:
      return "TotalEntradaTransf";
    default:
      return undefined;
  }
}

// POST /api/cobros/[id]
// Completa el cobro de un comprobante pendiente. Orden dentro de la transacción:
// timeout de locks -> autorización + lock de sucursal + caja abierta -> reclamo
// condicional de la factura -> escrituras. ARCA se llama después del commit.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    const { id } = await params;
    const comprobanteId = BigInt(id);
    const body = await req.json();
    const { formasPago, clienteId: nuevoClienteId, tipoComprobante: nuevoTipo } = cobrarSchema.parse(body);

    // Sucursal: la del header o, si no viene, la predeterminada del usuario (P5)
    let sucursalCobro = sucursalId ? BigInt(sucursalId) : null;
    if (!sucursalCobro) {
      const usuario = await prisma.usuario.findFirst({
        where: { Id: BigInt(usuarioId), TenantId: BigInt(tenantId), EstaEliminado: false },
        select: {
          Sucursales: { where: { EsDefault: true }, select: { SucursalId: true }, take: 1 },
        },
      });
      sucursalCobro = usuario?.Sucursales[0]?.SucursalId ?? null;
    }
    if (!sucursalCobro) throw createError.validation("No tenés una sucursal asignada");

    // Un cobro no se deja para autorizar después: se rechaza en lugar de ignorarlo (SPEC-FISC-005)
    await rechazarPostergacion(
      { tenantId: BigInt(tenantId), usuarioId: BigInt(usuarioId), sucursalId: sucursalCobro },
      body,
    );

    // Obtener el comprobante con su factura
    const comprobante = await prisma.comprobante.findFirst({
      where: {
        Id: comprobanteId,
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
        TipoComprobante: {
          in: [
            TIPO_COMPROBANTE_VENTA.FACTURA_A,
            TIPO_COMPROBANTE_VENTA.FACTURA_B,
            TIPO_COMPROBANTE_VENTA.FACTURA_C,
          ],
        },
      },
      include: {
        Comprobante_Factura: {
          include: {
            Persona_Cliente: {
              include: {
                Persona: {
                  select: { Id: true, Nombre: true, Apellido: true, Dni: true },
                },
              },
            },
          },
        },
        DetalleComprobante: {
          where: { EstaEliminado: false },
        },
      },
    });

    if (!comprobante) {
      return NextResponse.json(
        { error: "Comprobante no encontrado" },
        { status: 404 },
      );
    }

    const factura = comprobante.Comprobante_Factura;
    if (!factura || factura.Estado !== ESTADO_FACTURA.PENDIENTE) {
      return NextResponse.json(
        { error: "El comprobante no está en estado pendiente" },
        { status: 400 },
      );
    }

    // Una factura se cobra en la sucursal donde se emitió. Las históricas sin
    // sucursal se cobran en la del contexto (no se atribuyen a otra).
    if (comprobante.SucursalId !== null && comprobante.SucursalId !== sucursalCobro) {
      throw createError.conflict(
        "Esta factura es de otra sucursal: se cobra en la sucursal donde se emitió.",
      );
    }

    // Validar que el total de formasPago coincide con el total del comprobante
    const totalPagado = formasPago.reduce((acc, p) => acc + p.monto, 0);
    const totalComprobante = Number(comprobante.Total);
    if (Math.abs(totalPagado - totalComprobante) > 0.01) {
      return NextResponse.json(
        {
          error: `El total pagado ($${totalPagado.toFixed(2)}) no coincide con el total del comprobante ($${totalComprobante.toFixed(2)})`,
        },
        { status: 400 },
      );
    }

    // Cliente del cobro. El cliente solo se cambia desde Consumidor Final; en
    // cualquier otro caso queda el de la factura. Así el crédito en cuenta
    // corriente (medio 4) y la factura siempre son del MISMO cliente: si piden
    // cambiar el cliente de una factura que no es de Consumidor Final y hay
    // crédito, se rechaza (hallazgo 12).
    const clienteActual = factura.Persona_Cliente;
    const personaActual = clienteActual?.Persona;
    const clienteEsConsumidorFinal = esConsumidorFinal(personaActual);
    const hayCredito = formasPago.some(
      (fp) => fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE,
    );
    const pideOtroCliente =
      nuevoClienteId !== undefined && BigInt(nuevoClienteId) !== factura.ClienteId;

    if (pideOtroCliente && !clienteEsConsumidorFinal && hayCredito) {
      return NextResponse.json(
        {
          error:
            "Solo se puede cambiar el cliente de una factura de Consumidor Final: el crédito en cuenta corriente tiene que ser del cliente de la factura",
        },
        { status: 400 },
      );
    }

    // Si se cambia de cliente, validar contra el nuevo cliente
    const cambiaCliente = pideOtroCliente && clienteEsConsumidorFinal;
    let clienteParaValidar = clienteActual;
    if (cambiaCliente) {
      // El cliente nuevo tiene que ser de este comercio (antes no se
      // filtraba por tenant y el cobro podía quedar a nombre de un cliente
      // de otro comercio).
      const nuevoPersonaCliente = await prisma.persona_Cliente.findFirst({
        where: { Id: BigInt(nuevoClienteId!), Persona: { TenantId: BigInt(tenantId) } },
        select: {
          ActivarCtaCte: true,
          DiasPlazoPago: true,
          TieneLimiteCompra: true,
          MontoMaximoCtaCte: true,
        },
      });
      if (!nuevoPersonaCliente) {
        return NextResponse.json({ error: "Cliente no encontrado" }, { status: 404 });
      }
      clienteParaValidar = nuevoPersonaCliente as typeof clienteActual;
    }

    const clienteIdFinal = cambiaCliente ? BigInt(nuevoClienteId!) : factura.ClienteId;
    // Plazo del cliente que recibe el crédito (PQ1); el cliente de la factura ya
    // viene completo y el nuevo se pidió con `DiasPlazoPago`.
    const diasPlazoPago = clienteParaValidar?.DiasPlazoPago;

    for (const fp of formasPago) {
      if (fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE) {
        if (!clienteParaValidar?.ActivarCtaCte) {
          return NextResponse.json(
            { error: "El cliente no tiene habilitada la cuenta corriente" },
            { status: 400 },
          );
        }
        if (clienteParaValidar?.TieneLimiteCompra) {
          const margen = Number(clienteParaValidar.MontoMaximoCtaCte ?? 0);
          if (fp.monto > margen) {
            return NextResponse.json(
              {
                error: `El monto excede el margen disponible del cliente ($${margen.toFixed(2)})`,
              },
              { status: 400 },
            );
          }
        }
      }
    }

    // Acumuladores de entrada de la caja: solo dinero recibido. La parte a
    // crédito (medio 4) no suma. Varias líneas del mismo medio suman una vez por campo.
    const incrementosCaja: Record<string, number> = {};
    const montoPorMedio = new Map<number, number>();
    for (const fp of formasPago) {
      const campo = campoEntradaCaja(fp.tipoPago);
      if (!campo) continue;
      incrementosCaja[campo] = (incrementosCaja[campo] ?? 0) + fp.monto;
      montoPorMedio.set(fp.tipoPago, (montoPorMedio.get(fp.tipoPago) ?? 0) + fp.monto);
    }

    const tenant = BigInt(tenantId);
    const actor = BigInt(usuarioId);

    // Ejecutar en transacción
    const result = await prisma.$transaction(
      async (tx) => {
      // 0. Timeout de locks, autorización, lock de sucursal y caja abierta. Es
      // lo primero: la caja de la sucursal se resuelve acá adentro, nunca antes.
      await configurarTimeoutLocks(tx);
      const sesion = await exigirCajaParaEscritura(
        tx,
        { tenantId: tenant, usuarioId: actor, sucursalId: sucursalCobro },
        { permisoDominio: SET_PERMISSIONS.CAJA },
      );
      const caja = sesion.caja;

      // 0b. Medios habilitados, tarjetas y plataformas del comercio (SPEC-PAGO-001).
      const lineas = await validarLineasDePago(tx, formasPago, {
        tenantId: tenant,
        operacion: "COBRO_DIFERIDO",
      });

      // 1. Reclamo del cobro. Si dos pedidos llegan a la vez, solo uno pasa la
      // factura de PENDIENTE a CONFIRMADO; el otro no encuentra filas y se corta
      // antes de crear pagos o movimientos. Filtra por comercio y por la
      // sucursal de la factura (null para las históricas sin sucursal).
      const reclamo = await tx.comprobante_Factura.updateMany({
        where: {
          Id: comprobanteId,
          Estado: ESTADO_FACTURA.PENDIENTE,
          Comprobante: { TenantId: tenant, SucursalId: comprobante.SucursalId },
        },
        data: { Estado: ESTADO_FACTURA.CONFIRMADO },
      });
      if (reclamo.count === 0) {
        throw createError.conflict("Este comprobante ya fue cobrado");
      }

      // 2. Acumuladores de la caja, condicionados a que siga abierta en esta
      // sucursal. Sin filas afectadas la caja se cerró: 409 y rollback.
      const whereCaja = {
        Id: caja.Id,
        TenantId: tenant,
        SucursalId: sucursalCobro,
        FechaCierre: null,
      };
      const campos = Object.entries(incrementosCaja);
      const afectadas =
        campos.length > 0
          ? (
              await tx.caja.updateMany({
                where: whereCaja,
                data: Object.fromEntries(
                  campos.map(([campo, monto]) => [campo, { increment: monto }]),
                ),
              })
            ).count
          : await tx.caja.count({ where: whereCaja });
      if (afectadas === 0) {
        throw createError.conflict(
          "La caja se cerró mientras se registraba el cobro: recargá y volvé a intentar",
        );
      }

      // 3. Cambiar cliente si corresponde (solo desde Consumidor Final)
      if (cambiaCliente) {
        await tx.comprobante_Factura.update({
          where: { Id: comprobanteId },
          data: { ClienteId: clienteIdFinal },
        });
      }

      // Cambiar tipo de comprobante si se solicita
      if (nuevoTipo !== undefined) {
        await tx.comprobante.update({
          where: { Id: comprobanteId },
          data: { TipoComprobante: nuevoTipo },
        });
      }

      // 4. Crear FormaPago records (la fuente de los importes por medio)
      for (const fp of lineas) {
        const formaPago = await guardarLineaDePago(tx, fp, { tenantId: tenant, comprobanteId });

        if (fp.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE) {
          await tx.formaPago_CtaCte.create({
            data: {
              Id: formaPago.Id,
              ClienteId: clienteIdFinal,
            },
          });
        }
      }

      // 4b. PQ1: la parte en cuenta corriente vence el día del cobro (hora
      // Argentina) + el plazo del cliente, que es cuando el comercio da el
      // crédito. Solo completa el que falta (R13), filtrando por comercio.
      if (
        hayCredito &&
        comprobante.FechaVencimientoPago == null &&
        diasPlazoPago !== null &&
        diasPlazoPago !== undefined
      ) {
        await fijarVencimientoPago(tx, {
          tenantId: tenant,
          comprobanteId,
          fecha: sumarDias(fechaArgentina(new Date()), diasPlazoPago),
        });
      }

      // 5. Movimiento: evento de caja con la sucursal y el operador efectivo
      await tx.movimiento.create({
        data: {
          CajaId: caja.Id,
          TenantId: tenant,
          UsuarioId: actor,
          ComprobanteId: comprobanteId,
          Monto: comprobante.Total,
          Fecha: new Date(),
          Descripcion: `Cobro diferido - Comp #${Number(comprobante.Numero)}`,
          TipoMovimiento: TIPO_MOVIMIENTO.ENTRADA,
          EstaEliminado: false,
          SucursalId: sucursalCobro,
        },
      });

      // 6. DetalleCaja por medio (solo dinero recibido, sin el crédito)
      for (const [tipoPago, monto] of montoPorMedio) {
        const existingDetalle = await tx.detalleCaja.findFirst({
          where: {
            CajaId: caja.Id,
            TipoPago: tipoPago,
            TenantId: tenant,
            EstaEliminado: false,
          },
        });

        if (existingDetalle) {
          await tx.detalleCaja.update({
            where: { Id: existingDetalle.Id },
            data: { Monto: { increment: monto } },
          });
        } else {
          await tx.detalleCaja.create({
            data: {
              CajaId: caja.Id,
              TipoPago: tipoPago,
              TenantId: tenant,
              Monto: monto,
              EstaEliminado: false,
            },
          });
        }
      }

      // Preparar datos del ticket
      const detalles = comprobante.DetalleComprobante;
      const persona =
        factura.Persona_Cliente?.Persona;

      return {
        comprobanteId: Number(comprobanteId),
        numero: Number(comprobante.Numero),
        tipoComprobante: Number(comprobante.TipoComprobante),
        total: Number(comprobante.Total),
        fecha: comprobante.Fecha,
        cliente: persona
          ? {
              Id: Number(persona.Id),
              Nombre: persona.Nombre,
              Apellido: persona.Apellido,
              Dni: persona.Dni,
            }
          : null,
        detalles: detalles.map((d) => ({
          Id: Number(d.Id),
          Descripcion: d.Descripcion,
          Cantidad: Number(d.Cantidad),
          Precio: Number(d.Precio),
          SubTotal: Number(d.SubTotal),
          Iva: { Porcentaje: Number(d.Iva) },
          PrecioCosto: Number(d.Costo),
          subtotal: Number(d.SubTotal),
          cantidad: Number(d.Cantidad),
          precio: Number(d.Precio),
        })),
        formasPago: formasPago.map((p) => ({
          tipoPago: p.tipoPago,
          monto: p.monto,
        })),
        subtotal: Number(comprobante.SubTotal),
        descuento: Number(comprobante.Descuento),
      };
      },
      { timeout: 30000 },
    );

    // ARCA: con "puesto de caja separado" la factura se emite en el mostrador
    // sin cobrar y recién se autoriza acá, al cobrarla (así no se pide CAE de
    // una venta que puede no cobrarse). Antes nunca se enviaba y quedaba sin
    // CAE. Igual que en una venta común: si ARCA falla, el cobro queda hecho
    // y la factura se verifica o reprocesa desde Caja (según su estado real).
    const arca = await autorizarCobroEnArca({
      comprobanteId,
      tenantId: BigInt(tenantId),
      usuarioId: BigInt(usuarioId),
      tipoComprobante: nuevoTipo ?? comprobante.TipoComprobante,
      sucursalId: comprobante.SucursalId ?? sucursalCobro,
    });

    // Datos que se imprimen (incluida la leyenda fiscal), leídos después de
    // ARCA para traer la foto retomada
    const datosImpresion = await datosImpresionDeComprobanteONulo(
      comprobanteId,
      BigInt(tenantId),
    );

    return NextResponse.json({
      cobro: { ...result, ...arca, datosImpresion },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Datos inválidos" },
        { status: 400 },
      );
    }
    return handleError(error);
  }
}

/**
 * Lo que el ticket y la pantalla necesitan de ARCA: los campos de siempre (`arcaStatus`,
 * `cae`…, ver `CompatArca`) más el bloque `fiscal` con el estado real (SPEC-FISC-003 T11).
 */
type ArcaCobro = CompatArca & {
  puntoVenta?: number;
  fiscal: RespuestaFiscal;
};

/**
 * Autoriza en ARCA la factura recién cobrada, si es un comprobante fiscal y el
 * comercio tiene la facturación electrónica habilitada. Usa el punto de venta
 * de la sucursal donde se emitió la factura. Nunca lanza: un error de ARCA no
 * deshace el cobro, y el resultado dice el estado REAL (no "rechazada" ante un corte
 * de red: ese caso es `Por verificar`).
 */
async function autorizarCobroEnArca({
  comprobanteId,
  tenantId,
  usuarioId,
  tipoComprobante,
  sucursalId,
}: {
  comprobanteId: bigint;
  tenantId: bigint;
  usuarioId: bigint;
  tipoComprobante: number;
  sucursalId: bigint | null;
}): Promise<ArcaCobro> {
  if (!requiereAutorizacionAfip(tipoComprobante)) {
    return aArcaCobro(respuestaFiscalSinEnvio("cobro", "No aplica"));
  }

  let habilitada = false;
  try {
    habilitada = await isFacturacionElectronicaHabilitada(tenantId);
  } catch (err) {
    console.error("[ARCA] No se pudo leer la configuración fiscal del cobro:", err);
    return aArcaCobro(
      respuestaFiscalSinEnvio("cobro", "No", {
        detalle: "no se pudo leer la configuración fiscal del comercio",
      }),
    );
  }
  if (!habilitada) {
    return aArcaCobro(
      respuestaFiscalSinEnvio("cobro", "No aplica", {
        mensaje: "El cobro quedó registrado. El comercio no tiene ARCA habilitada.",
      }),
    );
  }
  if (!sucursalId) {
    return aArcaCobro(
      respuestaFiscalSinEnvio("cobro", "No", {
        detalle:
          "no se pudo determinar la sucursal de la factura para elegir el punto de venta de ARCA",
      }),
    );
  }

  const { resultado, fiscal, compat } = await autorizarPostCommit({
    comprobanteId,
    tenantId,
    sucursalId,
    operacion: "cobro",
    usuarioId,
  });

  // El punto de venta es sólo para el ticket: si no se puede leer, no cambia el estado fiscal
  let puntoVenta: number | undefined;
  if (resultado?.success) {
    try {
      const fe = await prisma.facturaElectronica.findUnique({
        where: { ComprobanteId: comprobanteId },
        select: { PuntoVenta: true },
      });
      puntoVenta = fe?.PuntoVenta;
    } catch (err) {
      console.error("[ARCA] No se pudo leer el punto de venta del cobro:", err);
    }
  }
  return { ...compat, fiscal, puntoVenta };
}

function aArcaCobro(r: { fiscal: RespuestaFiscal; compat: CompatArca }): ArcaCobro {
  return { ...r.compat, fiscal: r.fiscal };
}
