/**
 * Estado del formulario del proveedor local de la tienda y su traducción al
 * cuerpo de la API (SPEC-PROV-003, D7, D13). Funciones puras.
 */
import type {
  EleccionProveedorLocalDto,
  ProveedorLocalSugeridoDto,
} from "@/hooks/useMarketplace";

/** Lo que muestra el selector: un proveedor suyo o "crear uno nuevo". */
export interface EstadoProveedorLocal {
  modo: "existente" | "crear";
  proveedorId: number | null;
  /** Solo se piden si la API dice que faltan (D13). */
  mail: string;
  localidadId: number | null;
  condicionIvaId: number | null;
}

/** Con sugeridos arranca en el primero; sin ellos, en "crear". */
export function estadoInicialProveedorLocal(
  sugeridos: ProveedorLocalSugeridoDto[],
): EstadoProveedorLocal {
  const primero = sugeridos[0];
  return {
    modo: primero ? "existente" : "crear",
    proveedorId: primero ? primero.id : null,
    mail: "",
    localidadId: null,
    condicionIvaId: null,
  };
}

/**
 * Cuerpo `proveedorLocal` para el POST. En "crear" solo manda lo que se completó
 * (si el proveedor no tiene todo, la API responde 400 con `details.faltan`).
 */
export function aEleccion(estado: EstadoProveedorLocal): EleccionProveedorLocalDto {
  if (estado.modo === "existente" && estado.proveedorId !== null) {
    return { proveedorId: estado.proveedorId };
  }
  const crear: { mail?: string; localidadId?: number; condicionIvaId?: number } = {};
  if (estado.mail.trim()) crear.mail = estado.mail.trim();
  if (estado.localidadId !== null) crear.localidadId = estado.localidadId;
  if (estado.condicionIvaId !== null) crear.condicionIvaId = estado.condicionIvaId;
  return { crear };
}

/** `true` si el estado alcanza para mandar (hay un proveedor elegido o se crea uno). */
export function eleccionCompleta(estado: EstadoProveedorLocal): boolean {
  return estado.modo === "crear" || estado.proveedorId !== null;
}
