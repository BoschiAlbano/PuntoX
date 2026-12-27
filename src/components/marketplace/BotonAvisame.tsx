"use client";

/**
 * "Avisame cuando haya" en un artículo sin stock (SPEC-PROV-012, D10): se pide y se quita, sea cliente
 * o no. Los avisos pedidos salen de una sola consulta por pantalla, compartida entre las tarjetas.
 */
import { Button, addToast } from "@heroui/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Check } from "lucide-react";
import { enviar, leer, usePuedeEscribirMarketplace, type ErrorApi } from "@/hooks/useMarketplace";

const RUTA = "/api/marketplace/avisos-reposicion";
const AVISOS_QUERY_KEY = ["marketplace", "avisos-reposicion"] as const;

interface Props {
  publicacionId: number;
  descripcion: string;
}

function Boton({ publicacionId, descripcion }: Props) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<number[], ErrorApi>({
    queryKey: AVISOS_QUERY_KEY,
    // Que cada tarjeta que se monta no la vuelva a pedir
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const res = await fetch(RUTA, { credentials: "include" });
      const cuerpo = await leer<{ publicacionIds: number[] }>(res, "No se pudieron cargar tus avisos");
      return cuerpo.publicacionIds;
    },
  });
  const pedido = data?.includes(publicacionId) ?? false;

  const marcar = (valor: boolean) =>
    queryClient.setQueryData<number[]>(AVISOS_QUERY_KEY, (previos = []) => {
      const otros = previos.filter((id) => id !== publicacionId);
      return valor ? [...otros, publicacionId] : otros;
    });

  const cambiar = useMutation<{ pedido: boolean }, ErrorApi, boolean>({
    mutationFn: async (pedir) =>
      leer(
        pedir
          ? await enviar(RUTA, "POST", { publicacionId })
          : await fetch(`${RUTA}?publicacionId=${publicacionId}`, {
              method: "DELETE",
              credentials: "include",
            }),
        pedir ? "No se pudo pedir el aviso" : "No se pudo quitar el aviso",
      ),
    onMutate: (pedir) => {
      marcar(pedir);
    },
    onSuccess: (respuesta) => {
      marcar(respuesta.pedido);
    },
    onError: (error, pedir) => {
      marcar(!pedir);
      const yaHay = error.status === 409;
      addToast({
        title: yaHay ? "Ya hay stock" : "No se guardó el cambio",
        description: yaHay ? `${descripcion} ya tiene stock. Actualizá la página para verlo.` : error.message,
        color: yaHay ? "warning" : "danger",
      });
    },
  });

  return (
    <Button
      size="sm"
      variant={pedido ? "flat" : "bordered"}
      color={pedido ? "success" : "primary"}
      className="h-auto min-h-8 w-full whitespace-normal py-1"
      isDisabled={isLoading || cambiar.isPending}
      startContent={
        pedido ? <Check size={14} className="shrink-0" aria-hidden /> : <BellRing size={14} className="shrink-0" aria-hidden />
      }
      aria-label={
        pedido ? `Te avisamos cuando haya ${descripcion}. Quitar aviso` : `Avisame cuando haya ${descripcion}`
      }
      onPress={() => cambiar.mutate(!pedido)}
    >
      {pedido ? "Te avisamos · Quitar" : "Avisame cuando haya"}
    </Button>
  );
}

/** Sin `marketplace:set` no se muestra ni se consulta nada. */
export function BotonAvisame(props: Props) {
  return usePuedeEscribirMarketplace() ? <Boton {...props} /> : null;
}
