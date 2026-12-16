"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import type {
  PerfilProveedorCompletoDto,
  PerfilProveedorDto,
} from "@/lib/proveedor/perfil";

export type { PerfilProveedorCompletoDto, PerfilProveedorDto };

/** Lo que se puede cambiar del perfil (el depósito solo si cambió). */
export interface CambiosPerfilProveedor {
  descripcion?: string | null;
  depositoPedidosId?: number;
  // Pedidos (SPEC-PROV-005): monto mínimo (D5), condiciones (D6), tolerancia y revisión (D7), retiro (D17)
  montoMinimoPedido?: number;
  aceptaContraEntrega?: boolean;
  aceptaAnticipado?: boolean;
  diasToleranciaDeudaVencida?: number;
  revisarTodosLosPedidos?: boolean;
  permiteRetiro?: boolean;
  // Reserva (SPEC-PROV-006, D11): días de vigencia, 0 = no vence
  diasVigenciaReserva?: number;
}

export const PERFIL_PROVEEDOR_QUERY_KEY = ["portal-proveedor", "perfil"] as const;
const URL_PERFIL = "/api/portal-proveedor/perfil";

/** Lee el cuerpo de una respuesta fallida y arma un Error con el mensaje de la API. */
async function errorDeRespuesta(res: Response, porDefecto: string): Promise<Error> {
  const payload = await res.json().catch(() => null);
  return new Error(extractErrorMessage(payload, porDefecto));
}

/**
 * Perfil comercial del proveedor: lectura (`GET`) y guardado parcial (`PATCH`).
 * El comercio sale de la sesión en el servidor; acá no se manda nunca.
 */
export function usePerfilProveedor() {
  const queryClient = useQueryClient();

  const query = useQuery<PerfilProveedorCompletoDto>({
    queryKey: PERFIL_PROVEEDOR_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(URL_PERFIL, { credentials: "include" });
      if (!res.ok) {
        throw await errorDeRespuesta(res, "No se pudo cargar el perfil comercial");
      }
      return res.json();
    },
  });

  const guardar = useMutation({
    mutationFn: async (cambios: CambiosPerfilProveedor) => {
      const res = await fetch(URL_PERFIL, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambios),
      });
      if (!res.ok) {
        throw await errorDeRespuesta(res, "No se pudo guardar el perfil comercial");
      }
      const body = (await res.json()) as { perfil: PerfilProveedorDto };
      return body.perfil;
    },
    onSuccess: (perfil) => {
      // El PATCH devuelve el perfil ya guardado: se vuelca en la caché sin releer
      queryClient.setQueryData<PerfilProveedorCompletoDto>(
        PERFIL_PROVEEDOR_QUERY_KEY,
        (anterior) => (anterior ? { ...anterior, perfil } : anterior),
      );
    },
  });

  return { query, guardar };
}
