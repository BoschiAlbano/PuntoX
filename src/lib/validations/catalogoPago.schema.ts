import { z } from "zod";
import { contieneNumeroDeTarjeta } from "@/lib/pagos/medios";

const sinNumeroDeTarjeta = (texto: string) => !contieneNumeroDeTarjeta(texto);
const MENSAJE_TARJETA = "No puede contener un número de tarjeta";
const id = z.number({ message: "Id inválido" }).int("Id inválido").positive("Id inválido");

const texto = (campo: string, maximo: number) =>
  z
    .string({ message: `${campo} tiene que ser un texto` })
    .trim()
    .min(1, `${campo} no puede estar vacío`)
    .max(maximo, `${campo} puede tener hasta ${maximo} caracteres`)
    .refine(sinNumeroDeTarjeta, MENSAJE_TARJETA);

/** Etiqueta libre de tarjeta: "Visa", "Posnet mostrador" (PAGO-P07). */
export const crearTarjetaSchema = z.strictObject({ Descripcion: texto("El nombre", 250) });
export const editarTarjetaSchema = crearTarjetaSchema.extend({ Id: id });

/** Plataforma de cobro: "Mercado Pago", "Payway" (PAGO-P04). */
export const crearPlataformaSchema = z.strictObject({
  Nombre: texto("El nombre", 80),
  Descripcion: z
    .string({ message: "La descripción tiene que ser un texto" })
    .trim()
    .max(250, "La descripción puede tener hasta 250 caracteres")
    .refine(sinNumeroDeTarjeta, MENSAJE_TARJETA)
    .transform((v) => v || null)
    .nullish(),
});
export const editarPlataformaSchema = crearPlataformaSchema.extend({ Id: id });
