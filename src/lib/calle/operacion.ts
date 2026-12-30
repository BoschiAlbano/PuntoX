/**
 * Clave por envío (SPEC-CALLE-002 PQ2): si el teléfono pierde la señal y reintenta, el servidor
 * devuelve lo que ya hizo en vez de repetirlo. La usan los pedidos, los cobros, los gastos, las paradas y las cargas.
 */
import { createHash } from "node:crypto";
import type { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import type { ContextoCalle } from "./contexto";

type Tx = Prisma.TransactionClient;

/** Huella de lo enviado, para no confundir un reintento con otro envío. */
const huellaDe = (contenido: unknown) =>
  createHash("sha256").update(JSON.stringify(contenido)).digest("hex");

/**
 * Ejecuta `hacer` una sola vez por clave, dentro de la transacción del llamador. `contenido` es lo
 * que define el envío: con la misma clave y otro contenido, 409. La respuesta tiene que ser JSON.
 */
export async function unaSolaVez<T extends object>(
  tx: Tx,
  ctx: Pick<ContextoCalle, "tenantId" | "usuarioId">,
  envio: { clave: string; tipo: string; contenido: unknown },
  hacer: () => Promise<T>,
): Promise<{ respuesta: T; repetida: boolean }> {
  const clave = { TenantId: ctx.tenantId, UsuarioId: ctx.usuarioId, Clave: envio.clave };
  await bloquearClave(tx, `calle:${ctx.tenantId}:${ctx.usuarioId}:${envio.clave}`);
  const huella = huellaDe([envio.tipo, envio.contenido]);

  const previa = await tx.operacionCalle.findUnique({
    where: { TenantId_UsuarioId_Clave: clave },
    select: { Resultado: true },
  });
  if (previa) {
    const guardado = previa.Resultado as unknown as { huella: string; respuesta: T };
    if (guardado.huella !== huella) {
      throw createError.conflict("Este envío ya se usó para otra cosa: volvé a enviarlo", {
        motivo: "CLAVE_USADA",
      });
    }
    return { respuesta: guardado.respuesta, repetida: true };
  }

  const respuesta = await hacer();
  await tx.operacionCalle.create({
    data: {
      ...clave,
      Tipo: envio.tipo,
      Resultado: { huella, respuesta } as unknown as Prisma.InputJsonObject,
    },
  });
  return { respuesta, repetida: false };
}
