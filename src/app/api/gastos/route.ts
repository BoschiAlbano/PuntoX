import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { buscarCajaAbierta } from "@/lib/caja/buscarCajaAbierta";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { PERMISSIONS, SET_PERMISSIONS, GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import type { Prisma } from "../../../../prisma/generated/prisma";

type Tx = Prisma.TransactionClient;

/** Campo de `Caja` con el total de salidas de cada medio de pago. */
const CAMPO_SALIDA_CAJA: Record<number, keyof Prisma.CajaUpdateInput> = {
  [TIPO_PAGO.EFECTIVO]: "TotalSalidaEfectivo",
  [TIPO_PAGO.TARJETA]: "TotalSalidaTarjeta",
  [TIPO_PAGO.CHEQUE]: "TotalSalidaCheque",
  [TIPO_PAGO.CUENTA_CORRIENTE]: "TotalSalidaCtaCte",
  [TIPO_PAGO.TRANSFERENCIA]: "TotalSalidaTransf",
};

/**
 * Arma el `data` del `caja.update` para los totales de salida. Si hay varios pagos del
 * mismo medio, se suman en un solo `increment`/`decrement` (no se pisan). Con un pago
 * por medio el resultado es el mismo de siempre.
 */
function totalesSalidaCaja(
  pagos: { tipoPago: number; monto: number }[],
  operacion: "increment" | "decrement",
): Prisma.CajaUpdateInput {
  const acumulado = new Map<keyof Prisma.CajaUpdateInput, number>();
  for (const p of pagos) {
    const campo = CAMPO_SALIDA_CAJA[p.tipoPago];
    if (!campo) continue;
    const previo = acumulado.get(campo);
    // Redondeo a centavos solo al sumar, para no arrastrar error de coma flotante
    acumulado.set(
      campo,
      previo === undefined ? p.monto : Math.round((previo + p.monto) * 100) / 100,
    );
  }

  const data: Record<string, { increment: number } | { decrement: number }> = {};
  for (const [campo, monto] of acumulado) {
    data[campo] = operacion === "increment" ? { increment: monto } : { decrement: monto };
  }
  return data as Prisma.CajaUpdateInput;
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

export const createGastoSchema = z.object({
  conceptoGastoId: z.number(),
  descripcion: z.string().min(1, "La descripción es requerida"),
  pagos: z
    .array(
      z.object({
        tipoPago: z.number(),
        monto: z
          .number()
          .min(0.01)
          .max(999_999_999_999, "El monto de pago no puede exceder el límite"),
      }),
    )
    .min(1, "Debe agregar al menos un pago"),
});

export async function GET(req: NextRequest) {
  try {
    const { tenantId, user } = await getAuthContext({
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

    const gasto = await prisma.gasto.findFirst({
      where: {
        Id: BigInt(gastoId),
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      include: {
        ConceptoGastos: {
          select: { Id: true, Descripcion: true },
        },
        FormaPago: {
          where: { EstaEliminado: false },
        },
        Caja: {
          select: {
            Id: true,
            FechaApertura: true,
            FechaCierre: true,
            MontoInicial: true,
          },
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
    const { tenantId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
    });

    if (!user) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const usuario = await prisma.usuario.findFirst({
      where: { AuthUserId: user.id, EstaEliminado: false },
      select: { Id: true },
    });

    if (!usuario) {
      return NextResponse.json(
        { error: "Usuario no encontrado" },
        { status: 401 },
      );
    }

    const sucursalIdParam = req.nextUrl.searchParams.get("sucursalId");

    let sucursalId: bigint | null = null;

    if (sucursalIdParam) {
      const access = await verifyUserBranchAccess(
        BigInt(tenantId),
        user.id,
        sucursalIdParam,
      );
      if (access) {
        sucursalId = access.sucursal.Id;
      }
    }

    // Caja abierta del usuario en la sucursal del gasto (D8). Sin sucursal no
    // hay caja que buscar: responde el mismo mensaje de siempre.
    const cajaAbierta = sucursalId
      ? await buscarCajaAbierta({
          tenantId: BigInt(tenantId),
          usuarioId: usuario.Id,
          sucursalId,
        })
      : null;

    if (!cajaAbierta) {
      return NextResponse.json(
        { error: "No tienes una caja abierta en esta sucursal" },
        { status: 400 },
      );
    }

    const body = await req.json();
    const data = createGastoSchema.parse(body);

    // Calcular monto total
    const montoTotal = data.pagos.reduce((acc, p) => acc + p.monto, 0);

    // Verificar concepto
    const concepto = await prisma.conceptoGastos.findFirst({
      where: {
        Id: BigInt(data.conceptoGastoId),
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
    });

    if (!concepto) {
      return NextResponse.json(
        { error: "Concepto de gasto no encontrado" },
        { status: 404 },
      );
    }

    // Transacción para consistencia
    const result = await prisma.$transaction(async (tx) => {
      // 1. Crear Gasto
      const nuevoGasto = await tx.gasto.create({
        data: {
          TenantId: BigInt(tenantId),
          SucursalId: sucursalId,
          CajaId: cajaAbierta.Id,
          ConceptoGastoId: BigInt(data.conceptoGastoId),
          Fecha: new Date(),
          Descripcion: data.descripcion,
          Monto: montoTotal,
          EstaEliminado: false,
        },
      });

      // 2. Crear Formas de Pago asociadas al Gasto
      await tx.formaPago.createMany({
        data: data.pagos.map((p) => ({
          TenantId: BigInt(tenantId),
          GastoId: nuevoGasto.Id,
          TipoPago: p.tipoPago,
          Monto: p.monto,
          EstaEliminado: false,
        })),
      });

      // 3. Actualizar totales de la CAJA (Salidas)
      const updates = totalesSalidaCaja(data.pagos, "increment");

      if (Object.keys(updates).length > 0) {
        await tx.caja.update({
          where: { Id: cajaAbierta.Id },
          data: updates,
        });
      }

      // 4. Detalle de caja por medio de pago (salida = monto negativo)
      for (const p of data.pagos) {
        await moverDetalleCaja(tx, {
          cajaId: cajaAbierta.Id,
          tenantId: BigInt(tenantId),
          tipoPago: p.tipoPago,
          monto: p.monto,
          modo: "salida",
        });
      }

      return nuevoGasto;
    });

    return NextResponse.json({
      gasto: {
        ...result,
        Id: Number(result.Id),
        CajaId: Number(result.CajaId),
        ConceptoGastoId: Number(result.ConceptoGastoId),
        TenantId: Number(result.TenantId),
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
    const { tenantId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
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

    // Buscar el gasto (404 y caja cerrada); los pagos a revertir se leen dentro de la transacción
    const gasto = await prisma.gasto.findFirst({
      where: {
        Id: BigInt(gastoId),
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      include: {
        Caja: true, // Para verificar estado de la caja si es necesario
      },
    });

    if (!gasto) {
      return NextResponse.json(
        { error: "Gasto no encontrado" },
        { status: 404 },
      );
    }

    // Opcional: Validar si la caja está cerrada.
    // Si la caja ya está cerrada, quizás no deberíamos permitir eliminar el gasto
    // porque alteraría los totales de un cierre pasado.
    if (gasto.Caja.FechaCierre) {
      return NextResponse.json(
        { error: "No se puede eliminar un gasto de una caja cerrada" },
        { status: 400 },
      );
    }

    await prisma.$transaction(async (tx) => {
      // 0. Reclamar la baja: primera escritura, condicional. Si otro DELETE/PUT ya
      // tocó el gasto, no hay filas y no se revierte nada (evita descontar dos veces).
      const reclamo = await tx.gasto.updateMany({
        where: { Id: gasto.Id, TenantId: BigInt(tenantId), EstaEliminado: false },
        data: { EstaEliminado: true },
      });
      if (reclamo.count === 0) {
        throw createError.conflict("El gasto ya fue modificado o eliminado");
      }

      // Pagos vigentes leídos ya con el gasto reclamado (un PUT concurrente pudo cambiarlos)
      const pagos = await tx.formaPago.findMany({
        where: { GastoId: gasto.Id, TenantId: BigInt(tenantId), EstaEliminado: false },
      });

      // 1. Revertir totales de la CAJA -> RESTAR lo que se había sumado a salida
      // Como estamos eliminando el gasto, la "Salida" disminuye, por lo tanto "decrement".
      const updates = totalesSalidaCaja(
        pagos.map((p) => ({ tipoPago: p.TipoPago, monto: Number(p.Monto) })),
        "decrement",
      );

      if (Object.keys(updates).length > 0) {
        await tx.caja.update({
          where: { Id: gasto.CajaId },
          data: updates,
        });
      }

      // 2. Revertir el detalle de caja por medio de pago
      for (const p of pagos) {
        await moverDetalleCaja(tx, {
          cajaId: gasto.CajaId,
          tenantId: BigInt(tenantId),
          tipoPago: p.TipoPago,
          monto: Number(p.Monto),
          modo: "reversa",
        });
      }

      // 3. Soft Delete FormaPago (el gasto ya quedó eliminado con el reclamo)
      await tx.formaPago.updateMany({
        where: { GastoId: gasto.Id },
        data: { EstaEliminado: true },
      });
    });

    return NextResponse.json({ message: "Gasto eliminado correctamente" });
  } catch (error) {
    return handleError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { tenantId, user } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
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

    const body = await req.json();
    const data = createGastoSchema.parse(body); // Reusing create schema as structure is same

    // Buscar el gasto existente
    const gastoExistente = await prisma.gasto.findFirst({
      where: {
        Id: BigInt(gastoId),
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      include: {
        Caja: true,
      },
    });

    if (!gastoExistente) {
      return NextResponse.json(
        { error: "Gasto no encontrado" },
        { status: 404 },
      );
    }

    if (gastoExistente.Caja.FechaCierre) {
      return NextResponse.json(
        { error: "No se puede modificar un gasto de una caja cerrada" },
        { status: 400 },
      );
    }

    const montoTotal = data.pagos.reduce((acc, p) => acc + p.monto, 0);

    // Verificar concepto
    const concepto = await prisma.conceptoGastos.findFirst({
      where: {
        Id: BigInt(data.conceptoGastoId),
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
    });

    if (!concepto) {
      return NextResponse.json(
        { error: "Concepto de gasto no encontrado" },
        { status: 404 },
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      // 0. Reclamar el gasto: primera escritura, condicional (EstaEliminado = false).
      // Ya aplica los datos nuevos del gasto; si otro DELETE/PUT lo tocó antes, no hay
      // filas y se corta con 409 sin tocar la caja. Mientras dura la transacción la fila
      // queda bloqueada, así que un PUT/DELETE concurrente espera y ve el resultado ya confirmado.
      const reclamo = await tx.gasto.updateMany({
        where: {
          Id: gastoExistente.Id,
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
        },
        data: {
          ConceptoGastoId: BigInt(data.conceptoGastoId),
          Descripcion: data.descripcion,
          Monto: montoTotal,
          // Fecha: se mantiene la original
        },
      });
      if (reclamo.count === 0) {
        throw createError.conflict("El gasto ya fue modificado o eliminado");
      }

      // Pagos anteriores vigentes, leídos con el gasto ya reclamado (no el dato previo a la transacción)
      const pagosAnteriores = await tx.formaPago.findMany({
        where: {
          GastoId: gastoExistente.Id,
          TenantId: BigInt(tenantId),
          EstaEliminado: false,
        },
      });

      // 1. Revertir impacto de pagos ANTERIORES en la caja (Restar lo sumado)
      // Como eran salidas, "revertir" significa DECREMENTAR la salida.
      const reverseUpdates = totalesSalidaCaja(
        pagosAnteriores.map((p) => ({ tipoPago: p.TipoPago, monto: Number(p.Monto) })),
        "decrement",
      );

      if (Object.keys(reverseUpdates).length > 0) {
        await tx.caja.update({
          where: { Id: gastoExistente.CajaId },
          data: reverseUpdates,
        });
      }

      // 1b. Revertir el detalle de caja de los pagos anteriores
      for (const p of pagosAnteriores) {
        await moverDetalleCaja(tx, {
          cajaId: gastoExistente.CajaId,
          tenantId: BigInt(tenantId),
          tipoPago: p.TipoPago,
          monto: Number(p.Monto),
          modo: "reversa",
        });
      }

      // 2. Eliminar (soft delete) las formas de pago anteriores
      await tx.formaPago.updateMany({
        where: { GastoId: gastoExistente.Id },
        data: { EstaEliminado: true },
      });

      // 3. Gasto ya actualizado en el reclamo (paso 0): se relee para devolverlo
      const gastoActualizado = await tx.gasto.findFirstOrThrow({
        where: { Id: gastoExistente.Id, TenantId: BigInt(tenantId) },
      });

      // 4. Crear NUEVAS Formas de Pago
      await tx.formaPago.createMany({
        data: data.pagos.map((p) => ({
          TenantId: BigInt(tenantId),
          GastoId: gastoActualizado.Id,
          TipoPago: p.tipoPago,
          Monto: p.monto,
          EstaEliminado: false,
        })),
      });

      // 5. Aplicar impacto de NUEVOS pagos en la caja (Sumar a salida)
      const forwardUpdates = totalesSalidaCaja(data.pagos, "increment");

      if (Object.keys(forwardUpdates).length > 0) {
        await tx.caja.update({
          where: { Id: gastoExistente.CajaId }, // La caja no cambia
          data: forwardUpdates,
        });
      }

      // 6. Detalle de caja de los NUEVOS pagos (salida = monto negativo)
      for (const p of data.pagos) {
        await moverDetalleCaja(tx, {
          cajaId: gastoExistente.CajaId,
          tenantId: BigInt(tenantId),
          tipoPago: p.tipoPago,
          monto: p.monto,
          modo: "salida",
        });
      }

      return gastoActualizado;
    });

    return NextResponse.json({
      gasto: {
        ...result,
        Id: Number(result.Id),
        CajaId: Number(result.CajaId),
        ConceptoGastoId: Number(result.ConceptoGastoId),
        TenantId: Number(result.TenantId),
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
