/** Perfiles de balanza (SPEC-VENT-002 §7.3). Corregir un modelo es corregir su perfil. */
import type { FormatoPeso, Protocolo } from "./lectores";

export type IdPerfil =
  | "cuora"
  | "systel-b"
  | "systel-b2"
  | "systel-a"
  | "systel-d"
  | "systel-c"
  | "texto";

/** Lo que se puede cambiar desde la pantalla. */
export interface DatosBalanza extends FormatoPeso {
  perfil: IdPerfil;
  baudRate: number;
  dataBits: 7 | 8;
  parity: "none" | "even" | "odd";
  stopBits: 1 | 2;
  /** Solo la Cuora. */
  direccion?: number;
  /** Solo "Otra, por texto": bytes en hexadecimal; vacío si la balanza manda sola. */
  pedidoPropio?: string;
}

export interface Perfil {
  id: IdPerfil;
  nombre: string;
  protocolo: Protocolo;
  /** Pedido de peso; `null` si depende de los datos. */
  pedido: number[] | null;
  sinConfirmar?: boolean;
  datos: DatosBalanza;
}

const comunes = {
  baudRate: 9600,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
  unidad: "kg",
  decimales: 3,
} as const;

const perfil = (
  id: IdPerfil,
  nombre: string,
  protocolo: Protocolo,
  pedido: number[] | null,
  datos: Partial<DatosBalanza> = {},
): Perfil => ({ id, nombre, protocolo, pedido, datos: { ...comunes, ...datos, perfil: id } });

/** En el orden en que los prueba "Detectar": la Cuora primero (§7.3). */
export const PERFILES: Perfil[] = [
  {
    ...perfil("cuora", "Systel Cuora / Cuora Max", "cuora", null, {
      baudRate: 115200,
      direccion: 0,
    }),
    sinConfirmar: true,
  },
  perfil("systel-b", "Systel, protocolo B", "systel-b", [0x07]),
  perfil("systel-b2", "Systel, protocolo B (pedido doble)", "systel-b", [0x07, 0x07]),
  perfil("systel-a", "Systel, protocolo A", "systel-a", [0x05]),
  perfil("systel-d", "Systel, protocolo D (CAS)", "systel-d", [0x57]),
  perfil("systel-c", "Systel, protocolo C (Torrey)", "systel-c", [0x50]),
  perfil("texto", "Otra, por texto", "texto", null, { desde: 0, largo: 6, pedidoPropio: "" }),
];

export const DIRECCIONES_CUORA = [0, 1, 2, 3];
/** Una orden de la Cuora lleva 3 bytes o más: así no se puede armar ninguna (PD12). */
const MAXIMO_PEDIDO_PROPIO = 2;

export function perfilDe(id: IdPerfil): Perfil {
  const encontrado = PERFILES.find((p) => p.id === id);
  if (!encontrado) throw new Error(`Perfil de balanza desconocido: ${id}`);
  return encontrado;
}

/** Pedido propio en hexadecimal ("05" o "07 07"); `null` si no es válido. */
export function leerPedidoPropio(texto: string): number[] | null {
  const partes = texto.trim() ? texto.trim().split(/\s+/) : [];
  if (partes.length > MAXIMO_PEDIDO_PROPIO) return null;
  return partes.every((p) => /^[0-9a-f]{2}$/i.test(p)) ? partes.map((p) => parseInt(p, 16)) : null;
}

/** Bytes que se envían para pedir el peso; vacío si la balanza manda sola. */
export function pedidoDe(datos: DatosBalanza): number[] {
  const { id, pedido } = perfilDe(datos.perfil);
  if (id === "cuora") {
    const direccion = datos.direccion ?? 0;
    return [direccion, 0x01, direccion ^ 0x01];
  }
  return pedido ?? leerPedidoPropio(datos.pedidoPropio ?? "") ?? [];
}

/** Dice qué está mal en los datos, o `null` si se pueden usar. */
export function errorEnDatos(datos: DatosBalanza): string | null {
  const entero = (n: unknown, min: number, max: number) =>
    Number.isInteger(n) && (n as number) >= min && (n as number) <= max;

  if (!PERFILES.some((p) => p.id === datos.perfil)) return "Elegí un modelo de balanza.";
  if (!entero(datos.baudRate, 300, 921_600)) return "La velocidad no es válida.";
  if (![7, 8].includes(datos.dataBits) || ![1, 2].includes(datos.stopBits)) {
    return "Los bits de datos o de parada no son válidos.";
  }
  if (!["none", "even", "odd"].includes(datos.parity)) return "La paridad no es válida.";
  if (!["kg", "g"].includes(datos.unidad)) return "La unidad no es válida.";
  if (!entero(datos.decimales, 0, 4)) return "Los decimales van de 0 a 4.";
  if (datos.perfil === "cuora" && !entero(datos.direccion, 0, 3)) {
    return "La dirección va de 0 a 3.";
  }
  if (datos.perfil === "texto") {
    if (!entero(datos.desde, 0, 60)) return "La posición del peso va de 0 a 60.";
    if (!entero(datos.largo, 1, 12)) return "El largo del peso va de 1 a 12.";
    if (leerPedidoPropio(datos.pedidoPropio ?? "") === null) {
      return "El pedido admite hasta 2 bytes en hexadecimal, por ejemplo 05.";
    }
  }
  return null;
}
