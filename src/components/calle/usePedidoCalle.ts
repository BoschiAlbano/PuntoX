"use client";

/** Validar, enviar y buscar artículos de un pedido de la calle (SPEC-CALLE-002 D7, D8, D12). */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/useDebounce";
import type { useBorradorCalle } from "@/store/useBorradorCalle";
import { ErrorCalle, pedirCalle, useRefrescarCalle, type Articulo } from "./api";
import type { UbicacionTelefono } from "./useUbicacion";

export interface Validacion {
  puedeGuardar: boolean;
  errores: { codigo: string; texto: string; articuloId?: number }[];
  renglones: {
    articuloId: number;
    precioUnitario: number | null;
    precioLista: number | null;
    tramos: { cantidad: number; precioUnitario: number; promocion: string | null }[];
    ahorro: number;
    subtotal: number;
    disponible: number | null;
    aReponer: number;
    /** Lo que lleva en su carga; ausente si no lleva (PQ1) */
    enTuCarga?: number;
    error: string | null;
  }[];
  total: number;
  montoMinimo: number;
  faltante: number;
  /** Por qué va a quedar en revisión; `null`: entra directo */
  detalleRevision: string | null;
  /** Al agregar: cómo queda el pedido entero */
  totalPedido?: number;
}

export interface Enviado {
  id: number;
  numeroTexto: string;
  enRevision: boolean;
  detalleRevision: string | null;
  total: number;
  hayAReponer: boolean;
}

export interface ResultadoArticulos {
  articulos: Articulo[];
  exactoId: number | null;
}

type Borrador = ReturnType<typeof useBorradorCalle>;

/** El destino del envío: un pedido nuevo o uno que ya existe. */
function envioPara(
  clienteId: number,
  pedidoId: number | null,
  datos: { clave: string; renglones: { articuloId: number; cantidad: number }[]; condicionPago: string | null },
) {
  const { condicionPago, ...comun } = datos;
  return pedidoId === null
    ? { ruta: "pedidos", metodo: "POST" as const, cuerpo: { ...comun, clienteId, condicionPago } }
    : { ruta: `pedidos/${pedidoId}`, metodo: "PATCH" as const, cuerpo: { ...comun, accion: "AGREGAR" } };
}

/** Solo artículo y cantidad: el teléfono no manda precios (R2). */
const paraEnviar = (renglones: Borrador["renglones"]) =>
  renglones.map(({ articuloId, cantidad }) => ({ articuloId, cantidad }));

export function useValidacion(
  clienteId: number,
  pedidoId: number | null,
  borrador: Borrador,
  condicionPago: string | null,
) {
  const actual = JSON.stringify([paraEnviar(borrador.renglones), condicionPago]);
  const consultado = useDebounce(actual, 350);
  const [renglones, condicion] = JSON.parse(consultado) as [
    { articuloId: number; cantidad: number }[],
    string | null,
  ];
  const listo = renglones.length > 0 && (pedidoId !== null || condicion !== null);
  const consulta = useQuery({
    networkMode: "always",
    staleTime: 0,
    refetchOnMount: true,
    retryOnMount: true,
    retry: false,
    enabled: listo,
    queryKey: ["calle", "validar", clienteId, pedidoId, consultado],
    // Mientras se recalcula se siguen viendo los precios anteriores, pero no se puede enviar
    placeholderData: (anterior: Validacion | undefined) => anterior,
    queryFn: () => {
      const { ruta, metodo, cuerpo } = envioPara(clienteId, pedidoId, {
        clave: "validar-sin-guardar",
        renglones,
        condicionPago: condicion,
      });
      return pedirCalle<Validacion>(`${ruta}?validar=true`, { metodo, cuerpo });
    },
  });
  const vigente =
    listo && actual === consultado && !consulta.isFetching && !consulta.isPlaceholderData && !consulta.error;
  return {
    datos: borrador.renglones.length > 0 ? consulta.data : undefined,
    /** Los datos son de lo que está en pantalla. */
    vigente,
    calculando: borrador.renglones.length > 0 && (actual !== consultado || consulta.isFetching),
    error: consulta.isFetching ? null : consulta.error,
    reintentar: consulta.refetch,
  };
}

export function useEnviar(
  clienteId: number,
  pedidoId: number | null,
  borrador: Borrador,
  ubicacion: () => Promise<UbicacionTelefono | undefined>,
) {
  const refrescar = useRefrescarCalle();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    // Reintentar lo decide la persona: la clave del borrador hace que sea el mismo envío
    retry: false,
    mutationFn: async (p: { condicionPago: string | null; totalVisto: number | undefined }) => {
      const punto = await ubicacion();
      // La clave ya está guardada en el teléfono antes de salir, por si se cierra la pantalla
      borrador.guardar({ sinConfirmar: true, condicionPago: p.condicionPago });
      const { ruta, metodo, cuerpo } = envioPara(clienteId, pedidoId, {
        clave: borrador.borrador!.clave,
        renglones: paraEnviar(borrador.renglones),
        condicionPago: p.condicionPago,
      });
      const notas = borrador.borrador?.notas.trim();
      return pedirCalle<Enviado>(ruta, {
        metodo,
        cuerpo: {
          ...cuerpo,
          ...(pedidoId === null && notas && { notas }),
          ...(p.totalVisto !== undefined && { totalVisto: p.totalVisto }),
          ...(punto && { ubicacion: punto }),
        },
      });
    },
    onSuccess: () => {
      borrador.borrar();
      void refrescar();
    },
    onError: (e) => {
      const sinRespuesta = !(e instanceof ErrorCalle) || e.status === 0 || e.status >= 500;
      if (sinRespuesta) return;
      // El servidor contestó que no: el pedido no se guardó y se puede corregir
      if (e.motivo === "CLAVE_USADA") borrador.renovarClave();
      else borrador.guardar({});
      void queryClient.invalidateQueries({ queryKey: ["calle", "validar"] });
    },
  });
}

const urlArticulos = (clienteId: number, q: string) =>
  `articulos?clienteId=${clienteId}&q=${encodeURIComponent(q)}`;

export function useBuscarArticulos(clienteId: number) {
  const [texto, setTexto] = useState("");
  const q = useDebounce(texto.trim(), 350);
  const consulta = useQuery({
    networkMode: "always",
    staleTime: 0,
    refetchOnMount: true,
    retryOnMount: true,
    retry: false,
    enabled: q.length >= 2,
    placeholderData: undefined,
    queryKey: ["calle", "articulos", clienteId, q],
    queryFn: () => pedirCalle<ResultadoArticulos>(urlArticulos(clienteId, q)),
  });
  return { texto, setTexto, activa: texto.trim().length >= 2, consulta };
}

export const buscarCodigo = (clienteId: number, codigo: string) =>
  pedirCalle<ResultadoArticulos>(urlArticulos(clienteId, codigo));

export const useRepetir = (clienteId: number) =>
  useMutation({
    networkMode: "always",
    mutationFn: () =>
      pedirCalle<{ pedido: { numeroTexto: string; fecha: string } | null; articulos: Articulo[] }>(
        `articulos?clienteId=${clienteId}&repetir=true`,
      ),
  });
