"use client";

/**
 * Hooks de las pantallas de transferencias (SPEC-STOCK-001, §5.2). El comercio y la sucursal
 * salen de la sesión en el servidor; la sucursal activa va en las claves para no mezclar datos.
 */
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import type {
  AccionTransferencia,
  ArticuloTransferible,
  CuerpoBorrador,
  SucursalRef,
  Sugerencia,
  Transferencia,
} from "./tipos";

export const TRANSFERENCIAS_QUERY_KEY = "transferencias-stock";
const DETALLE_QUERY_KEY = "transferencia-stock-detalle";
export const URL_TRANSFERENCIAS = "/api/sucursales/transferencias";
export const RUTA_TRANSFERENCIAS = "/sucursales/transferencias";

/** Error de la API, con los renglones que no alcanzan cuando es por stock. */
export class ErrorTransferencia extends Error {
  constructor(
    mensaje: string,
    readonly faltantes: { articuloId: number; disponible: number }[] = [],
  ) {
    super(mensaje);
  }
}

async function pedir<T>(url: string, porDefecto: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const error = payload?.error;
    const mensaje = error?.details?.issues?.[0]?.message ?? error?.message;
    throw new ErrorTransferencia(
      typeof mensaje === "string" ? mensaje : porDefecto,
      Array.isArray(error?.details?.faltantes) ? error.details.faltantes : [],
    );
  }
  return payload.data as T;
}

const enviarJson = (method: "POST" | "PATCH", body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Sucursal activa y qué puede hacer el usuario. */
export function useSesionTransferencias() {
  const sucursalId = useUserStore((s) => Number(s.currentBranch?.Id) || null);
  const sucursal = useUserStore((s) => s.currentBranch?.Nombre ?? "");
  const esAdministrador = useUserStore((s) =>
    s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN"),
  );
  const puedeEscribir = useUserStore((s) => s.permissions.includes("transferencias:set")) || esAdministrador;
  return { sucursalId, sucursal, esAdministrador, puedeEscribir };
}

export function useDestinos() {
  const { sucursalId } = useSesionTransferencias();
  return useQuery<SucursalRef[]>({
    queryKey: ["transferencias-destinos", sucursalId],
    queryFn: () => pedir(`${URL_TRANSFERENCIAS}/destinos`, "No se pudieron cargar las sucursales"),
    enabled: sucursalId !== null,
  });
}

/** El administrador la ve aunque no sea de la sucursal activa (llega desde un aviso). */
export function useTransferencia(id: number) {
  const { sucursalId, esAdministrador } = useSesionTransferencias();
  return useQuery<Transferencia>({
    queryKey: [DETALLE_QUERY_KEY, id, sucursalId],
    queryFn: () =>
      pedir(
        `${URL_TRANSFERENCIAS}?Id=${id}${esAdministrador ? "&todas=true" : ""}`,
        "No se pudo cargar la transferencia",
      ),
    enabled: sucursalId !== null,
  });
}

const urlArticulos = (q: string, destinoId: number) =>
  `${URL_TRANSFERENCIAS}/articulos?q=${encodeURIComponent(q)}&sucursalDestinoId=${destinoId}`;

const consultaArticulos = (q: string, destinoId: number, sucursalId: number | null) => ({
  queryKey: ["transferencias-articulos", sucursalId, destinoId, q],
  queryFn: () => pedir<ArticuloTransferible[]>(urlArticulos(q, destinoId), "No se pudo buscar"),
  staleTime: 5_000,
});

export function useBuscarTransferibles(q: string, destinoId: number | null) {
  const { sucursalId } = useSesionTransferencias();
  return useQuery({
    ...consultaArticulos(q, destinoId ?? 0, sucursalId),
    enabled: destinoId !== null && q.length >= 2,
  });
}

/** Búsqueda inmediata, para el Enter del lector de códigos. */
export function useBuscarAhora(destinoId: number | null) {
  const { sucursalId } = useSesionTransferencias();
  const queryClient = useQueryClient();
  return useCallback(
    async (q: string) =>
      destinoId === null ? [] : queryClient.fetchQuery(consultaArticulos(q, destinoId, sucursalId)),
    [destinoId, queryClient, sucursalId],
  );
}

export function useSugerencia() {
  return useMutation({
    mutationFn: (destinoId: number) =>
      pedir<Sugerencia>(
        `${URL_TRANSFERENCIAS}/sugerencia?sucursalDestinoId=${destinoId}`,
        "No se pudo completar con lo que falta",
      ),
  });
}

function useInvalidar() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: [TRANSFERENCIAS_QUERY_KEY] });
    queryClient.invalidateQueries({ queryKey: [DETALLE_QUERY_KEY] });
  };
}

type Hecha = { id: number; numero: number };

export function useCrearTransferencia() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (cuerpo: CuerpoBorrador) =>
      pedir<Hecha>(URL_TRANSFERENCIAS, "No se pudo guardar el borrador", enviarJson("POST", cuerpo)),
    onSettled: invalidar,
  });
}

/** También refresca si falla: un 409 es que otra persona ya la movió. */
export function useAccionTransferencia() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, ...accion }: { id: number } & AccionTransferencia) =>
      pedir<Hecha>(`${URL_TRANSFERENCIAS}/${id}`, "No se pudo completar la acción", enviarJson("PATCH", accion)),
    onSettled: invalidar,
  });
}
