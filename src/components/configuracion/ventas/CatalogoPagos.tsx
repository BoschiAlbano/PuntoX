"use client";

import { useState } from "react";
import { Button, Input, addToast } from "@heroui/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, X } from "lucide-react";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { CLAVE_MEDIOS_PAGO } from "@/hooks/useMediosPago";
import { ToggleRow } from "./VentasPrimitives";

const LIMITE = 100;

interface Fila {
  Id: number;
  EstaEliminado: boolean;
  Descripcion: string | null;
  Nombre?: string;
}

interface Props {
  icon: React.ElementType;
  titulo: string;
  descripcion: string;
  /** Lo que se nombra en los botones: "tarjeta", "plataforma". */
  singular: string;
  ejemplo: string;
  ruta: "/api/tarjetas" | "/api/plataformas-pago";
  /** Campo de la API con el nombre visible. */
  campo: "Descripcion" | "Nombre";
  maximo: number;
  puedeEditar: boolean;
}

/** Lista de tarjetas o de plataformas: agregar, renombrar y activar o desactivar (SPEC-PAGO-001). */
export function CatalogoPagos({
  icon,
  titulo,
  descripcion,
  singular,
  ejemplo,
  ruta,
  campo,
  maximo,
  puedeEditar,
}: Props) {
  const queryClient = useQueryClient();
  const [nuevo, setNuevo] = useState("");
  const [editando, setEditando] = useState<{ id: number; nombre: string } | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: [ruta],
    queryFn: async ({ signal }): Promise<{ data: Fila[]; pagination: { total: number } }> => {
      const res = await fetch(`${ruta}?incluirInactivos=true&limit=${LIMITE}`, { signal });
      if (!res.ok) throw new Error("No se pudo cargar la lista");
      return res.json();
    },
  });

  const guardar = useMutation({
    mutationFn: async ({ metodo, body, id }: { metodo: string; body?: object; id?: number }) => {
      const res = await fetch(id ? `${ruta}?Id=${id}` : ruta, {
        method: metodo,
        ...(body
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
          : {}),
      });
      if (!res.ok) {
        throw new Error(extractErrorMessage(await res.json().catch(() => null), "No se pudo guardar"));
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [ruta] });
      queryClient.invalidateQueries({ queryKey: CLAVE_MEDIOS_PAGO });
    },
    onError: (error: Error) =>
      addToast({ title: "No se pudo guardar", description: error.message, color: "danger" }),
  });

  const agregar = () => {
    const nombre = nuevo.trim();
    if (!nombre || guardar.isPending) return;
    guardar.mutate({ metodo: "POST", body: { [campo]: nombre } }, { onSuccess: () => setNuevo("") });
  };
  const renombrar = () => {
    const nombre = editando?.nombre.trim();
    if (!editando || !nombre || guardar.isPending) return;
    guardar.mutate(
      { metodo: "PATCH", body: { Id: editando.id, [campo]: nombre } },
      { onSuccess: () => setEditando(null) },
    );
  };

  const filas = data?.data ?? [];

  return (
    <ToggleRow icon={icon} title={titulo} description={descripcion}>
      {isLoading && <p className="text-xs text-slate-500">Cargando…</p>}
      {isError && (
        <p role="alert" className="text-xs text-red-700">
          No se pudo cargar la lista. Actualizá la página para volver a intentar.
        </p>
      )}
      {data && filas.length === 0 && (
        <p className="text-xs text-slate-500">Todavía no cargaste ninguna {singular}.</p>
      )}
      {filas.length > 0 && (
        <ul className="max-h-64 max-w-xl divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
          {filas.map((fila) => {
            const nombre = fila[campo] ?? "";
            const enEdicion = editando?.id === fila.Id;
            return (
              <li key={fila.Id} className="flex min-h-11 items-center gap-2 px-3 py-1.5">
                {enEdicion ? (
                  <>
                    <Input
                      size="sm"
                      variant="bordered"
                      autoFocus
                      aria-label={`Nuevo nombre de ${nombre}`}
                      maxLength={maximo}
                      value={editando.nombre}
                      onValueChange={(v) => setEditando({ id: fila.Id, nombre: v })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") renombrar();
                        if (e.key === "Escape") setEditando(null);
                      }}
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      aria-label="Guardar nombre"
                      isDisabled={!editando.nombre.trim() || guardar.isPending}
                      onPress={renombrar}
                    >
                      <Check size={15} />
                    </Button>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      aria-label="Descartar el cambio"
                      onPress={() => setEditando(null)}
                    >
                      <X size={15} />
                    </Button>
                  </>
                ) : (
                  <>
                    <span
                      className={`min-w-0 flex-1 truncate text-sm ${
                        fila.EstaEliminado ? "text-slate-500" : "font-medium text-slate-700"
                      }`}
                    >
                      {nombre}
                      {fila.EstaEliminado && " (desactivada)"}
                    </span>
                    {puedeEditar && (
                      <>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="light"
                          aria-label={`Cambiar el nombre de ${nombre}`}
                          onPress={() => setEditando({ id: fila.Id, nombre })}
                        >
                          <Pencil size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="light"
                          aria-label={`${fila.EstaEliminado ? "Activar" : "Desactivar"} ${nombre}`}
                          className="font-medium text-slate-600"
                          isDisabled={guardar.isPending}
                          onPress={() => guardar.mutate({ metodo: "DELETE", id: fila.Id })}
                        >
                          {fila.EstaEliminado ? "Activar" : "Desactivar"}
                        </Button>
                      </>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {data && data.pagination.total > filas.length && (
        <p className="mt-1 text-xs text-slate-500">
          Se muestran {filas.length} de {data.pagination.total}.
        </p>
      )}
      {puedeEditar && (
        <div className="mt-2 flex max-w-xl items-center gap-2">
          <Input
            size="sm"
            variant="bordered"
            aria-label={`Nombre de la nueva ${singular}`}
            placeholder={ejemplo}
            maxLength={maximo}
            value={nuevo}
            onValueChange={setNuevo}
            onKeyDown={(e) => {
              if (e.key === "Enter") agregar();
            }}
          />
          <Button
            size="sm"
            variant="flat"
            className="shrink-0 font-semibold"
            startContent={<Plus size={14} />}
            isDisabled={!nuevo.trim() || guardar.isPending}
            onPress={agregar}
          >
            Agregar {singular}
          </Button>
        </div>
      )}
    </ToggleRow>
  );
}
