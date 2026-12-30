import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS, GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { DETALLE_TARJETA, guardarLineaDePago, validarLineasDePago } from "@/lib/pagos/lineas";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";
import type { Prisma } from "../../../../prisma/generated/prisma";

/**
 * Gastos de caja (SPEC-CAJA-001 T11).
 *
 * Alta, edición y baja siguen el contrato común de los writers de caja: dentro de la
 * transacción, primero `configurarTimeoutLocks`, después `exigirCajaParaEscritura`
 * (autorización compartida + lock exclusivo `caja:{tenant}:{sucursal}` + caja abierta
 * re-resuelta) y recién ahí el reclamo condicional y las escrituras. Ninguna lectura
 * previa a la transacción autoriza nada: solo sirve para saber qué sucursal bloquear.
 */

type Tx = Prisma.TransactionClient;

/** Tiempo máximo de la transacción (mayor que el `lock_timeout` de 5 s, que corta primero). */
const OPCIONES_TX = { timeout: 30_000 } as const;

const MENSAJE_GASTO_CAMBIADO =
  "El gasto ya fue modificado o eliminado, o su caja ya se cerró";

/** Campo de `Caja` con el total de salidas de cada medio de pago. */
const CAMPO_SALIDA_CAJA: Record<number, keyof Prisma.CajaUpdateManyMutationInput> = {
  [TIPO_PAGO.EFECTIVO]: "TotalSalidaEfectivo",
  [TIPO_PAGO.TARJETA]: "TotalSalidaTarjeta",
  [TIPO_PAGO.CHEQUE]: "TotalSalidaCheque",
  [TIPO_PAGO.CUENTA_CORRIENTE]: "TotalSalidaCtaCte",
  [TIPO_PAGO.TRANSFERENCIA]: "TotalSalidaTransf",
};

type PagoGasto = { tipoPago: number; monto: number };

/**
 * Junta los pagos por medio: dos líneas del mismo medio suman un solo monto, así cada
 * medio actualiza su salida (Caja y DetalleCaja) una única vez. Redondea a centavos
 * solo al sumar, para no arrastrar error de coma flotante.
 */
function agruparPorMedio(pagos: PagoGasto[]): PagoGasto[] {
  const porMedio = new Map<number, number>();
  for (const p of pagos) {
    const previo = porMedio.get(p.tipoPago);
    porMedio.set(
      p.tipoPago,
      previo === undefined ? p.monto : Math.round((previo + p.monto) * 100) / 100,
    );
  }
  return Array.from(porMedio, ([tipoPago, monto]) => ({ tipoPago, monto }));
}

/** Arma el `data` del update de `Caja` con los totales de salida (un `increment`/`decrement` por medio). */
function totalesSalidaCaja(
  pagos: PagoGasto[],
  operacion: "increment" | "decrement",
): Prisma.CajaUpdateManyMutationInput {
  const data: Record<string, { increment: number } | { decrement: number }> = {};
  for (const p of agruparPorMedio(pagos)) {
    const campo = CAMPO_SALIDA_CAJA[p.tipoPago];
    if (!campo) continue;
    data[campo] = operacion === "increment" ? { increment: p.monto } : { decrement: p.monto };
  }
  return data as Prisma.CajaUpdateManyMutationInput;
}

/**
 * Aplica los totales de salida a la caja con `updateMany` condicionado a que siga
 * abierta. Si afecta 0 filas la caja se cerró en el medio: 409 y rollback.
 */
async function actualizarSalidasCaja(
  tx: Tx,
  params: { cajaId: bigint; tenantId: bigint; data: Prisma.CajaUpdateManyMutationInput },
) {
  if (Object.keys(params.data).length === 0) return;
  const res = await tx.caja.updateMany({
    where: { Id: params.cajaId, TenantId: params.tenantId, FechaCierre: null },
    data: params.data,
  });
  if (res.count === 0) {
    throw createError.conflict("La caja ya fue cerrada: no se puede modificar el gasto");
  }
}

/**
 * Mueve el `DetalleCaja` del medio de pago por un gasto (misma lógica que el pago a proveedores).
 * - "salida": el gasto saca plata, el detalle baja (`decrement`) o se crea con monto negativo.
 * - "reversa": se deshace una salida, el detalle sube (`increment`). Si no hay fila para
 *   ese medio no hay nada que revertir, así que no se crea ninguna.
 */
async function moverDetalleCaja(
  tx: Tx,
  params: {
    cajaId: bigint;
    tenantId: bigint;
    tipoPago: number;
    monto: number;
    modo: "salida" | "reversa";
  },
) {
  const { cajaId, tenantId, tipoPago, monto, modo } = params;
  if (!(monto > 0)) return;

  const existente = await tx.detalleCaja.findFirst({
    where: { CajaId: cajaId, TipoPago: tipoPago, TenantId: tenantId, EstaEliminado: false },
  });

  if (existente) {
    await tx.detalleCaja.update({
      where: { Id: existente.Id },
      data: { Monto: modo === "salida" ? { decrement: monto } : { increment: monto } },
    });
  } else if (modo === "salida") {
    await tx.detalleCaja.create({
      data: {
        CajaId: cajaId,
        TipoPago: tipoPago,
        TenantId: tenantId,
        EstaEliminado: false,
        Monto: -monto,
      },
    });
  }
}

/** Mueve el `DetalleCaja` de todos los medios del gasto, una vez por medio. */
async function moverDetalleDePagos(
  tx: Tx,
  params: {
    cajaId: bigint;
    tenantId: bigint;
    pagos: PagoGasto[];
    modo: "salida" | "reversa";
  },
) {
  for (const p of agruparPorMedio(params.pagos)) {
    await moverDetalleCaja(tx, {
      cajaId: params.cajaId,
      tenantId: params.tenantId,
      tipoPago: p.tipoPago,
      monto: p.monto,
      modo: params.modo,
    });
  }
}

// CAJA-PAY-01: un gasto a cuenta corriente exige acreedor y contrato de deuda, que hoy
// no existen en gastos. Hasta definirlos no se acepta (REGLAS_PAGO.GASTO).
const gastoSchema = (opciones?: { exigirSubtipo: boolean }) =>
  z.object({
    conceptoGastoId: z.number().int().positive(),
    descripcion: z.string().min(1, "La descripción es requerida"),
    pagos: z.array(lineaPagoSchema("GASTO", opciones)).min(1, "Debe agregar al menos un pago"),
  });

export const createGastoSchema = gastoSchema();
/** Al editar, un pago anterior con tarjeta puede no tener crédito o débito: se controla con el gasto leído. */
const updateGastoSchema = gastoSchema({ exigirSubtipo: false });

/** Id numérico positivo de un parámetro de URL, o null si no es válido. */
function parsearId(valor: string | null): bigint | null {
  if (!valor || !/^\d{1,18}$/.test(valor.trim())) return null;
  const id = BigInt(valor.trim());
  return id > BigInt(0) ? id : null;
}

/** `Number(v)` o null si el valor no existe (gastos históricos sin autor o sin sucursal). */
function numeroONull(valor: bigint | null | undefined): number | null {
  return valor === null || valor === undefined ? null : Number(valor);
}

/** Lee y valida el body JSON con el schema de gastos (antes de abrir la transacción). */
async function leerBodyGasto(req: NextRequest, schema = createGastoSchema) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw createError.validation("El cuerpo de la solicitud no es un JSON válido");
  }
  return schema.parse(body);
}

/** Verifica que el concepto exista en el comercio (se llama ya dentro de la transacción). */
async function exigirConcepto(tx: Tx, tenantId: bigint, conceptoGastoId: number) {
  const concepto = await tx.conceptoGastos.findFirst({
    where: { Id: BigInt(conceptoGastoId), TenantId: tenantId, EstaEliminado: false },
  });
  if (!concepto) throw createError.notFound("Concepto de gasto no encontrado");
}

/**
 * Lee el gasto a mutar solo para saber de qué sucursal es (la de su caja) y bloquearla.
 * NO autoriza: la autorización, la caja y el estado se resuelven de nuevo dentro de la
 * transacción. Devuelve null si no existe en el comercio, si está dado de baja o si el
 * pedido trae una sucursal explícita distinta de la del gasto.
 */
async function ubicarGastoAMutar(
  req: NextRequest,
  tenantId: bigint,
  gastoId: bigint,
) {
  const gasto = await prisma.gasto.findFirst({
    where: { Id: gastoId, TenantId: tenantId, EstaEliminado: false },
    select: {
      Id: true,
      CajaId: true,
      Caja: { select: { SucursalId: true } },
      GastoCalle: { select: { Rendicion: { select: { Numero: true } } } },
    },
  });
  if (!gasto) return null;
  // Cambiarlo dejaría de cuadrar la rendición con la que entró (SPEC-CALLE-003)
  if (gasto.GastoCalle) {
    throw createError.conflict(
      `Este gasto entró con la rendición N.º ${gasto.GastoCalle.Rendicion.Numero}: no se puede cambiar ni eliminar`,
    );
  }

  // Sucursal explícita en la URL (la pantalla la manda al editar): si no coincide con la
  // del gasto, es un gasto ajeno a esa sucursal. La sucursal que se bloquea siempre es la del gasto.
  const pedida = parsearId(req.nextUrl.searchParams.get("sucursalId"));
  const sucursalDelGasto = gasto.Caja.SucursalId;
  if (pedida !== null && sucursalDelGasto !== null && pedida !== sucursalDelGasto) {
    return null;
  }

  return { gasto, sucursalDelGasto };
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId: sucursalHeader, user } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA,
    });

    if (!user) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const searchParams = req.nextUrl.searchParams;
    const gastoId = searchParams.get("id");

    if (!gastoId) {
      return NextResponse.json(
        { error: "ID del gasto es requerido" },
        { status: 400 },
      );
    }
    const gastoIdBig = parsearId(gastoId);
    if (gastoIdBig === null) {
      return NextResponse.json({ error: "ID del gasto inválido" }, { status: 400 });
    }

    // Sucursal autorizada: la del pedido (verificada) o, si no viene, la del header
    // `x-sucursal-id` que ya validó getAuthContext.
    const sucursalParam = searchParams.get("sucursalId");
    let sucursalId: bigint | null = null;
    if (sucursalParam) {
      const pedida = parsearId(sucursalParam);
      if (pedida === null) throw createError.validation("La sucursal no es válida");
      const access = await verifyUserBranchAccess(BigInt(tenantId), user.id, pedida);
      sucursalId = access?.sucursal.Id ?? null;
    } else if (sucursalHeader > 0) {
      sucursalId = BigInt(sucursalHeader);
    }
    if (sucursalId === null) {
      throw createError.validation("Indicá la sucursal del gasto");
    }

    const gasto = await prisma.gasto.findFirst({
      where: {
        Id: gastoIdBig,
        TenantId: BigInt(tenantId),
        SucursalId: sucursalId,
        EstaEliminado: false,
      },
      include: {
        ConceptoGastos: {
          select: { Id: true, Descripcion: true },
        },
        FormaPago: {
          where: { EstaEliminado: false },
          include: {
            FormaPago_Tarjeta: DETALLE_TARJETA,
          },
        },
        Caja: {
          select: {
            Id: true,
            FechaApertura: true,
            FechaCierre: true,
            MontoInicial: true,
          },
        },
        // Autor del gasto: null en los históricos (nunca se completó con backfill)
        Usuario: {
          select: { Id: true, Nombre: true },
        },
      },
    });

    if (!gasto) {
      return NextResponse.json(
        { error: "Gasto no encontrado" },
        { status: 404 },
      );
    }

    return NextResponse.json({
      gasto: {
        ...gasto,
        Id: Number(gasto.Id),
        CajaId: Number(gasto.CajaId),
        ConceptoGastoId: Number(gasto.ConceptoGastoId),
        TenantId: Number(gasto.TenantId),
        SucursalId: numeroONull(gasto.SucursalId),
        UsuarioId: numeroONull(gasto.UsuarioId),
        Usuario: gasto.Usuario
          ? { Id: Number(gasto.Usuario.Id), Nombre: gasto.Usuario.Nombre }
          : null,
        FormaPago: gasto.FormaPago.map((p) => ({
          ...p,
          Id: Number(p.Id),
          GastoId: Number(p.GastoId),
          TenantId: Number(p.TenantId),
          TipoPago: Number(p.TipoPago),
          Monto: Number(p.Monto),
        })),
        Caja: gasto.Caja
          ? {
              ...gasto.Caja,
              Id: Number(gasto.Caja.Id),
              MontoInicial: Number(gasto.Caja.MontoInicial),
            }
          : null,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId: sucursalHeader, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    if (!user) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    // Sucursal del gasto: la del pedido o, si no viene, la del header. No autoriza
    // nada: el acceso y la caja se resuelven dentro de la transacción.
    const sucursalId =
      parsearId(req.nextUrl.searchParams.get("sucursalId")) ??
      (sucursalHeader > 0 ? BigInt(sucursalHeader) : null);
    if (sucursalId === null) {
      throw createError.validation("Indicá la sucursal del gasto");
    }

    const data = await leerBodyGasto(req);

    // Calcular monto total
    const montoTotal =
      Math.round(data.pagos.reduce((acc, p) => acc + p.monto, 0) * 100) / 100;

    const tenant = BigInt(tenantId);

    const result = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);

      // Autorización + lock de sucursal + caja abierta (de cualquier usuario si es COMPARTIDA)
      const sesion = await exigirCajaParaEscritura(
        tx,
        { tenantId: tenant, usuarioId: BigInt(usuarioId), sucursalId },
        { permisoDominio: SET_PERMISSIONS.CAJA },
      );
      const cajaId = sesion.caja.Id;

      await exigirConcepto(tx, tenant, data.conceptoGastoId);

      const lineas = await validarLineasDePago(tx, data.pagos, {
        tenantId: tenant,
        operacion: "GASTO",
      });

      // 1. Crear Gasto. El autor sale de la sesión, nunca del body.
      const nuevoGasto = await tx.gasto.create({
        data: {
          TenantId: tenant,
          SucursalId: sucursalId,
          CajaId: cajaId,
          UsuarioId: BigInt(usuarioId),
          ConceptoGastoId: BigInt(data.conceptoGastoId),
          Fecha: new Date(),
          Descripcion: data.descripcion,
          Monto: montoTotal,
          EstaEliminado: false,
        },
      });

      // 2. Crear Formas de Pago asociadas al Gasto
      for (const linea of lineas) {
        await guardarLineaDePago(tx, linea, { tenantId: tenant, gastoId: nuevoGasto.Id });
      }

      // 3. Actualizar totales de la CAJA (Salidas), condicionado a que siga abierta
      await actualizarSalidasCaja(tx, {
        cajaId,
        tenantId: tenant,
        data: totalesSalidaCaja(data.pagos, "increment"),
      });

      // 4. Detalle de caja por medio de pago (salida = monto negativo)
      await moverDetalleDePagos(tx, {
        cajaId,
        tenantId: tenant,
        pagos: data.pagos,
        modo: "salida",
      });

      return nuevoGasto;
    }, OPCIONES_TX);

    return NextResponse.json({
      gasto: {
        ...result,
        Id: Number(result.Id),
        CajaId: Number(result.CajaId),
        ConceptoGastoId: Number(result.ConceptoGastoId),
        TenantId: Number(result.TenantId),
        UsuarioId: numeroONull(result.UsuarioId),
      },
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

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId, usuarioId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    if (!user) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const gastoIdParam = req.nextUrl.searchParams.get("id");
    if (!gastoIdParam) {
      return NextResponse.json(
        { error: "ID del gasto es requerido" },
        { status: 400 },
      );
    }
    const gastoId = parsearId(gastoIdParam);
    if (gastoId === null) {
      return NextResponse.json({ error: "ID del gasto inválido" }, { status: 400 });
    }

    const tenant = BigInt(tenantId);

    // Solo para saber qué sucursal bloquear (la de la caja del gasto); no autoriza.
    const ubicado = await ubicarGastoAMutar(req, tenant, gastoId);
    if (!ubicado) {
      return NextResponse.json(
        { error: "Gasto no encontrado" },
        { status: 404 },
      );
    }
    if (ubicado.sucursalDelGasto === null) {
      throw createError.conflict(
        "El gasto pertenece a una caja sin sucursal asignada: no se puede eliminar",
      );
    }
    const sucursalId = ubicado.sucursalDelGasto;

    await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);

      const sesion = await exigirCajaParaEscritura(
        tx,
        { tenantId: tenant, usuarioId: BigInt(usuarioId), sucursalId },
        { permisoDominio: SET_PERMISSIONS.CAJA },
      );
      const cajaId = sesion.caja.Id;

      // El gasto tiene que ser de la caja abierta de su sucursal; si no, su caja ya cerró.
      if (ubicado.gasto.CajaId !== cajaId) {
        throw createError.conflict("No se puede eliminar un gasto de una caja cerrada");
      }

      // 0. Reclamar la baja: primera escritura, condicional (gasto vigente y de la caja
      // abierta). Si otro DELETE/PUT ya lo tocó, o la caja cerró, no hay filas y no se
      // revierte nada (evita descontar dos veces).
      const reclamo = await tx.gasto.updateMany({
        where: {
          Id: gastoId,
          TenantId: tenant,
          EstaEliminado: false,
          CajaId: cajaId,
          Caja: { FechaCierre: null },
        },
        data: { EstaEliminado: true },
      });
      if (reclamo.count === 0) {
        throw createError.conflict(MENSAJE_GASTO_CAMBIADO);
      }

      // Pagos vigentes leídos ya con el gasto reclamado (un PUT concurrente pudo cambiarlos)
      const pagos = await tx.formaPago.findMany({
        where: { GastoId: gastoId, TenantId: tenant, EstaEliminado: false },
      });
      const pagosGasto = pagos.map((p) => ({ tipoPago: p.TipoPago, monto: Number(p.Monto) }));

      // 1. Revertir totales de la CAJA: como se elimina el gasto, la salida disminuye.
      await actualizarSalidasCaja(tx, {
        cajaId,
        tenantId: tenant,
        data: totalesSalidaCaja(pagosGasto, "decrement"),
      });

      // 2. Revertir el detalle de caja por medio de pago
      await moverDetalleDePagos(tx, {
        cajaId,
        tenantId: tenant,
        pagos: pagosGasto,
        modo: "reversa",
      });

      // 3. Soft Delete FormaPago (el gasto ya quedó eliminado con el reclamo)
      await tx.formaPago.updateMany({
        where: { GastoId: gastoId, TenantId: tenant, EstaEliminado: false },
        data: { EstaEliminado: true },
      });
    }, OPCIONES_TX);

    return NextResponse.json({ message: "Gasto eliminado correctamente" });
  } catch (error) {
    return handleError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { tenantId, usuarioId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    if (!user) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const gastoIdParam = req.nextUrl.searchParams.get("id");
    if (!gastoIdParam) {
      return NextResponse.json(
        { error: "ID del gasto es requerido" },
        { status: 400 },
      );
    }
    const gastoId = parsearId(gastoIdParam);
    if (gastoId === null) {
      return NextResponse.json({ error: "ID del gasto inválido" }, { status: 400 });
    }

    const data = await leerBodyGasto(req, updateGastoSchema);

    const tenant = BigInt(tenantId);

    // Solo para saber qué sucursal bloquear (la de la caja del gasto); no autoriza.
    const ubicado = await ubicarGastoAMutar(req, tenant, gastoId);
    if (!ubicado) {
      return NextResponse.json(
        { error: "Gasto no encontrado" },
        { status: 404 },
      );
    }
    if (ubicado.sucursalDelGasto === null) {
      throw createError.conflict(
        "El gasto pertenece a una caja sin sucursal asignada: no se puede modificar",
      );
    }
    const sucursalId = ubicado.sucursalDelGasto;

    const montoTotal =
      Math.round(data.pagos.reduce((acc, p) => acc + p.monto, 0) * 100) / 100;

    const result = await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);

      const sesion = await exigirCajaParaEscritura(
        tx,
        { tenantId: tenant, usuarioId: BigInt(usuarioId), sucursalId },
        { permisoDominio: SET_PERMISSIONS.CAJA },
      );
      const cajaId = sesion.caja.Id;

      // El gasto tiene que ser de la caja abierta de su sucursal; si no, su caja ya cerró.
      if (ubicado.gasto.CajaId !== cajaId) {
        throw createError.conflict("No se puede modificar un gasto de una caja cerrada");
      }

      // 0. Reclamar el gasto: primera escritura, condicional (vigente y de la caja
      // abierta). Ya aplica los datos nuevos; si otro DELETE/PUT lo tocó antes o la caja
      // cerró, no hay filas y se corta con 409 sin tocar la caja. El autor no cambia.
      const reclamo = await tx.gasto.updateMany({
        where: {
          Id: gastoId,
          TenantId: tenant,
          EstaEliminado: false,
          CajaId: cajaId,
          Caja: { FechaCierre: null },
        },
        data: {
          ConceptoGastoId: BigInt(data.conceptoGastoId),
          Descripcion: data.descripcion,
          Monto: montoTotal,
          // Fecha: se mantiene la original
        },
      });
      if (reclamo.count === 0) {
        throw createError.conflict(MENSAJE_GASTO_CAMBIADO);
      }

      // El concepto nuevo tiene que existir en el comercio (si no, rollback del reclamo)
      await exigirConcepto(tx, tenant, data.conceptoGastoId);

      // Pagos anteriores vigentes, leídos con el gasto ya reclamado
      const pagosAnteriores = (
        await tx.formaPago.findMany({
          where: { GastoId: gastoId, TenantId: tenant, EstaEliminado: false },
          include: { FormaPago_Tarjeta: { select: { TarjetaId: true } } },
        })
      ).map((p) => ({
        tipoPago: p.TipoPago,
        monto: Number(p.Monto),
        tipoTarjeta: p.TipoTarjeta,
        tarjetaId: p.FormaPago_Tarjeta?.TarjetaId ? Number(p.FormaPago_Tarjeta.TarjetaId) : null,
        plataformaPagoId: p.PlataformaPagoId ? Number(p.PlataformaPagoId) : null,
        plataformaNombre: p.PlataformaNombre ?? undefined,
      }));

      // Lo que el gasto ya tenía se puede conservar aunque hoy esté deshabilitado (SPEC-PAGO-001 PD9)
      const lineas = await validarLineasDePago(tx, data.pagos, {
        tenantId: tenant,
        operacion: "GASTO",
        anteriores: pagosAnteriores,
      });

      // 1. Revertir impacto de pagos ANTERIORES en la caja (eran salidas: DECREMENTAR)
      await actualizarSalidasCaja(tx, {
        cajaId,
        tenantId: tenant,
        data: totalesSalidaCaja(pagosAnteriores, "decrement"),
      });

      // 1b. Revertir el detalle de caja de los pagos anteriores
      await moverDetalleDePagos(tx, {
        cajaId,
        tenantId: tenant,
        pagos: pagosAnteriores,
        modo: "reversa",
      });

      // 2. Eliminar (soft delete) las formas de pago anteriores
      await tx.formaPago.updateMany({
        where: { GastoId: gastoId, TenantId: tenant, EstaEliminado: false },
        data: { EstaEliminado: true },
      });

      // 3. Gasto ya actualizado en el reclamo (paso 0): se relee para devolverlo
      const gastoActualizado = await tx.gasto.findFirstOrThrow({
        where: { Id: gastoId, TenantId: tenant },
      });

      // 4. Crear NUEVAS Formas de Pago
      for (const linea of lineas) {
        await guardarLineaDePago(tx, linea, { tenantId: tenant, gastoId: gastoActualizado.Id });
      }

      // 5. Aplicar impacto de NUEVOS pagos en la caja (sumar a salida). La caja no cambia.
      await actualizarSalidasCaja(tx, {
        cajaId,
        tenantId: tenant,
        data: totalesSalidaCaja(data.pagos, "increment"),
      });

      // 6. Detalle de caja de los NUEVOS pagos (salida = monto negativo)
      await moverDetalleDePagos(tx, {
        cajaId,
        tenantId: tenant,
        pagos: data.pagos,
        modo: "salida",
      });

      return gastoActualizado;
    }, OPCIONES_TX);

    return NextResponse.json({
      gasto: {
        ...result,
        Id: Number(result.Id),
        CajaId: Number(result.CajaId),
        ConceptoGastoId: Number(result.ConceptoGastoId),
        TenantId: Number(result.TenantId),
        UsuarioId: numeroONull(result.UsuarioId),
      },
      message: "Gasto actualizado correctamente",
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
