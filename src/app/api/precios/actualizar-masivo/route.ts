import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { exigirPuedeAvisar } from "@/lib/precios/aviso";
import { aplicarAhora, programarCambio, type SinCambio } from "@/lib/precios/cambios";
import { actualizarPreciosMasivoSchema } from "@/lib/validations/actualizar-precios.schema";

/** Una actualización de todo el catálogo se escribe en una sola transacción. */
export const maxDuration = 60;

const ERROR_SIN_CAMBIO = {
  SIN_PRECIOS:
    "No hay precios para actualizar. Los artículos seleccionados no tienen precios en listas activas, o todos los cálculos resultaron inválidos.",
  SIN_DIFERENCIAS: "Con esta regla no cambia ningún precio: no hay nada para programar.",
};

function respuestaSinCambio(r: SinCambio) {
  if (r.motivo === "SIN_ARTICULOS") {
    return NextResponse.json(
      { error: "No se encontraron artículos válidos para actualizar" },
      { status: 404 },
    );
  }
  return NextResponse.json(
    { error: ERROR_SIN_CAMBIO[r.motivo], detalles: r.detalles },
    { status: 422 },
  );
}

/**
 * PATCH /api/precios/actualizar-masivo
 *
 * Aplica una regla de precios a N artículos, en el momento o, con `vigenteDesde`,
 * programada para otro día (SPEC-PREC-001). Las dos quedan en el historial.
 *
 * Sobre listas, el ajuste se aplica al % de ganancia (no al precio final) y el
 * precio final se recalcula desde el costo; sin costo el artículo se omite. Solo
 * actualiza precios que ya existen: nunca agrega un artículo a una lista.
 *
 * Body: { articuloIds, objetivo, listaPrecioId, tipo, valor, redondear, redondeoTipo,
 *         vigenteDesde?, descripcion?, aviso?: { audiencia, audienciaRefIds } }
 *
 * `aviso` manda enseguida un comunicado a los clientes: solo un proveedor (400), con
 * `comunicados:set` (403) y con cupo hoy (429, no se guarda nada). La respuesta dice cómo quedó.
 */
export async function PATCH(req: NextRequest) {
  try {
    const sesion = await getAuthContext({ req, permission: SET_PERMISSIONS.PRODUCTOS });
    const input = actualizarPreciosMasivoSchema.parse(await req.json().catch(() => null));
    if (input.aviso) exigirPuedeAvisar(sesion);
    const ctx = { tenantId: sesion.tenantId, usuarioId: sesion.usuarioId };

    const { vigenteDesde } = input;
    const resultado = vigenteDesde
      ? await programarCambio(ctx, { ...input, vigenteDesde })
      : await aplicarAhora(ctx, input);
    if (resultado.motivo !== null) return respuestaSinCambio(resultado);

    const { motivo: _motivo, advertencias, ...datos } = resultado;
    return NextResponse.json({
      success: true,
      ...datos,
      ...(advertencias.length > 0 && { advertencias }),
    });
  } catch (error) {
    return handleError(error);
  }
}
