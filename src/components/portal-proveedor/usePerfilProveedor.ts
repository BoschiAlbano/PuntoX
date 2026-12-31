"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { useUserStore } from "@/store/useUserStore";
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
  // Directorio (SPEC-PROV-011): aparecer en el directorio y qué precios ve quien no es cliente
  mostrarEnDirectorio?: boolean;
  preciosPublicos?: "OCULTOS" | "LISTA_POR_DEFECTO";
  // Módulo de preventa (SPEC-CALLE-001)
  moduloPreventaActivo?: boolean;
  // Aviso de visita (SPEC-CALLE-002)
  avisarVisita?: boolean;
  // Reparto y cobros en la calle (SPEC-CALLE-003)
  pedirComprobanteEntrega?: boolean;
  preventistaCobra?: boolean;
  // Entrega en el momento (SPEC-CALLE-002)
  entregaEnCalle?: boolean;
  // Vender desde el vehículo (SPEC-CALLE-004)
  autoventa?: boolean;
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
    onSuccess: (perfil, cambios) => {
      // El PATCH devuelve el perfil ya guardado: se vuelca en la caché sin releer
      queryClient.setQueryData<PerfilProveedorCompletoDto>(
        PERFIL_PROVEEDOR_QUERY_KEY,
        (anterior) => (anterior ? { ...anterior, perfil } : anterior),
      );
      // El menú Preventa aparece o se va en el momento, sin volver a iniciar sesión
      if (cambios.moduloPreventaActivo !== undefined) {
        useUserStore.setState(({ tenant }) => ({
          tenant: tenant && {
            ...tenant,
            PerfilProveedor: {
              ...tenant.PerfilProveedor,
              ModuloPreventaActivo: perfil.moduloPreventaActivo,
            },
          },
        }));
      }
    },
  });

  // Pedir la verificación (POST): el servidor revalida lo que falta (400 con details.faltan)
  const pedirVerificacion = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${URL_PERFIL}/verificacion`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        throw await errorDeRespuesta(res, "No se pudo pedir la verificación");
      }
      return res.json().catch(() => null);
    },
    // El estado y lo que falta cambian: se vuelve a leer el perfil completo
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PERFIL_PROVEEDOR_QUERY_KEY }),
  });

  return { query, guardar, pedirVerificacion };
}
