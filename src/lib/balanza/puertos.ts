/** Acceso a Web Serial y elección del puerto (SPEC-VENT-002, PD16). */
import { serialSimulado, simulacionActiva } from "./simulador";

/** `null` si el navegador no tiene Web Serial (R17). */
export function obtenerSerial(): Serial | null {
  if (simulacionActiva()) return serialSimulado().serial;
  return typeof navigator === "undefined" ? null : (navigator.serial ?? null);
}

/** Un puerto que no es USB no dice cuál es: todos esos son "com". */
export function idPuerto(puerto: PuertoSerie): string {
  if ("simulado" in puerto) return "simulada";
  const { usbVendorId, usbProductId } = puerto.getInfo();
  if (usbVendorId === undefined) return "com";
  const hex = (n = 0) => n.toString(16).padStart(4, "0");
  return `${hex(usbVendorId)}:${hex(usbProductId)}`;
}

/** El único puerto permitido que coincide; con varios no se adivina. */
export async function buscarPuerto(
  serial: Serial,
  id: string,
  elegido: PuertoSerie | null = null,
): Promise<PuertoSerie | null> {
  const puertos = await serial.getPorts();
  if (elegido && puertos.includes(elegido)) return elegido;
  const iguales = puertos.filter((p) => idPuerto(p) === id);
  return iguales.length === 1 ? iguales[0] : null;
}

/** Abre la ventana del navegador; `null` si el usuario la cierra. Solo desde un clic. */
export async function pedirPuerto(serial: Serial): Promise<PuertoSerie | null> {
  try {
    return await serial.requestPort();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return null;
    throw error;
  }
}
