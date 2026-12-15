/**
 * Nombre para mostrar de un cliente del proveedor (SPEC-PROV-003).
 *
 * Los clientes creados desde una tienda llevan el apellido "-" (el schema lo exige,
 * ver `clienteDesdeTienda.ts`): se muestran solo con la razón social.
 */
import { APELLIDO_COMERCIO } from "./clienteDesdeTienda";

export function nombreCliente(persona: {
  Nombre: string;
  Apellido: string;
}): string {
  const apellido = persona.Apellido.trim();
  const nombre = persona.Nombre.trim();
  return !apellido || apellido === APELLIDO_COMERCIO
    ? nombre
    : `${nombre} ${apellido}`;
}
