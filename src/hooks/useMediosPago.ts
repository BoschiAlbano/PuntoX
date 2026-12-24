import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MEDIOS_PAGO } from "@/lib/pagos/medios";

export const CLAVE_MEDIOS_PAGO = ["medios-pago"] as const;

export interface OpcionCatalogo {
  id: number;
  nombre: string;
}

export interface MediosPagoComercio {
  habilitados: number[];
  /** `null`: el valor guardado no corresponde a ningún medio. */
  porDefecto: { venta: number | null; compra: number | null };
  tarjetas: OpcionCatalogo[];
  plataformas: OpcionCatalogo[];
}

/** Hasta que responde el servidor (o si falla) se ofrecen todos: el que decide es el servidor. */
const SIN_DATOS: MediosPagoComercio = {
  habilitados: [...MEDIOS_PAGO],
  porDefecto: { venta: MEDIOS_PAGO[0], compra: MEDIOS_PAGO[0] },
  tarjetas: [],
  plataformas: [],
};

/** Medios habilitados, medio por defecto y catálogos activos del comercio (SPEC-PAGO-001 PD6). */
export function useMediosPago({ enabled = true }: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: CLAVE_MEDIOS_PAGO,
    queryFn: async ({ signal }): Promise<MediosPagoComercio> => {
      const res = await fetch("/api/medios-pago", { signal });
      if (!res.ok) throw new Error("No se pudieron cargar los medios de pago");
      const datos = await res.json();
      // Sin una lista válida se ofrecen todos, en vez de dejar la pantalla sin cobrar
      if (!Array.isArray(datos?.habilitados)) throw new Error("Respuesta de medios de pago inválida");
      return datos;
    },
    enabled,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  return {
    ...(data ?? SIN_DATOS),
    /** Para volver a pedir la lista si el servidor rechazó un medio. */
    refrescar: () => queryClient.invalidateQueries({ queryKey: CLAVE_MEDIOS_PAGO }),
  };
}
