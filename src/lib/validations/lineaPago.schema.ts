import { z } from "zod";
import {
  MAXIMO_CUOTAS,
  MAXIMO_CUPON,
  TIPOS_TARJETA,
  esMedioValido,
  problemasDeLinea,
  type OperacionPago,
} from "@/lib/pagos/medios";

const id = (mensaje: string) =>
  z.number({ message: mensaje }).int(mensaje).positive(mensaje).nullish();

/**
 * Una línea de pago (SPEC-PAGO-001). Un campo que la operación no admite se
 * rechaza con su nombre: nunca se ignora en silencio ni se repite su valor.
 */
export function lineaPagoSchema(
  operacion: OperacionPago,
  {
    exigirSubtipo = true,
    controlarMedio = true,
  }: {
    exigirSubtipo?: boolean;
    /** `false`: el medio que no va en la operación lo rechaza quien la registra, con su propio mensaje. */
    controlarMedio?: boolean;
  } = {},
) {
  return z
    .strictObject(
      {
        tipoPago: z.number({ message: "Medio de pago inválido" }),
        monto: z
          .number({ message: "El monto del pago tiene que ser un número" })
          .positive("El monto del pago tiene que ser mayor a cero")
          .max(999_999_999_999, "El monto del pago no puede exceder el límite permitido"),
        tipoTarjeta: z
          .enum(TIPOS_TARJETA, { message: "El tipo de tarjeta tiene que ser crédito o débito" })
          .nullish(),
        tarjetaId: id("Tarjeta no válida"),
        cuponPago: z
          .string({ message: "El cupón tiene que ser un texto" })
          .trim()
          .max(MAXIMO_CUPON, `El cupón puede tener hasta ${MAXIMO_CUPON} caracteres`)
          .nullish(),
        cantidadCuotas: z
          .number({ message: "Las cuotas tienen que ser un número entero" })
          .int("Las cuotas tienen que ser un número entero")
          .min(1, "Las cuotas tienen que ser al menos 1")
          .max(MAXIMO_CUOTAS, `Se admiten hasta ${MAXIMO_CUOTAS} cuotas`)
          .nullish(),
        plataformaPagoId: id("Plataforma no válida"),
        chequeId: id("Cheque no válido"),
        clienteId: id("Cliente no válido"),
      },
      {
        error: (issue) =>
          issue.code === "unrecognized_keys"
            ? `Campo no admitido en el pago: ${(issue.keys as string[]).join(", ")}`
            : undefined,
      },
    )
    .superRefine((linea, ctx) => {
      for (const p of problemasDeLinea(linea, operacion, { exigirSubtipo })) {
        if (p.campo === "tipoPago" && !controlarMedio && esMedioValido(linea.tipoPago)) continue;
        ctx.addIssue({ code: "custom", path: [p.campo], message: p.mensaje });
      }
    });
}

export type LineaPagoInput = z.output<ReturnType<typeof lineaPagoSchema>>;
