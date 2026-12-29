"use client";

/** Aparte de `useRendiciones`: el menú se carga en todas las pantallas y no necesita lo demás. */
import { useQuery } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";

export const RENDICIONES_QUERY_KEY = "rendiciones";

/** Cuántas hay, para el menú. Si la API no lo da (sin permiso), no se muestra nada. */
export function useCantidadRendiciones(p: { estado: string; enabled: boolean; refrescar: boolean }) {
  const sucursal = useUserStore().currentBranch?.Id;
  const { data } = useQuery<number>({
    queryKey: [RENDICIONES_QUERY_KEY, "cantidad", sucursal, p.estado],
    queryFn: async () => {
      const res = await fetch(`/api/rendiciones?soloCantidad=true&estado=${p.estado}`, {
        credentials: "include",
      });
      return res.ok ? ((await res.json()).total ?? 0) : 0;
    },
    enabled: p.enabled,
    refetchInterval: p.enabled && p.refrescar ? 60_000 : false,
    refetchIntervalInBackground: false,
    staleTime: 10_000,
  });
  return p.enabled ? data : undefined;
}
