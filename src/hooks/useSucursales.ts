import { useQuery } from "@tanstack/react-query";

/** Como la devuelve GET /api/sucursales (el Id va con mayúscula). */
export interface Sucursal {
  Id: number;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  esPrincipal: boolean;
  estaActiva: boolean;
  /** Override de modalidad de caja (null = hereda la del comercio). */
  modalidadCajaPropia?: "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO" | null;
  /** La modalidad que rige hoy en la sucursal. */
  modalidadCajaEfectiva?: "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO";
  /** true si la sucursal usa la del comercio. */
  modalidadHeredada?: boolean;
  fechaCreacion: string;
  cantidadUsuarios: number;
}

export const fetchSucursales = async (): Promise<Sucursal[]> => {
  const res = await fetch("/api/sucursales");
  if (!res.ok) throw new Error("Error fetching sucursales");
  const data = await res.json();
  return Array.isArray(data?.data) ? data.data : (Array.isArray(data?.sucursales) ? data.sucursales : []);
};

export function useSucursales() {
  return useQuery({
    queryKey: ["sucursales"],
    queryFn: fetchSucursales,
  });
}
