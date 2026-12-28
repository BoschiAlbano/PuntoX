"use client";

/** Campos y piezas que comparten las pantallas de preventa. */
import type { ReactNode } from "react";
import { Button, Checkbox, CheckboxGroup, Select, SelectItem } from "@heroui/react";
import { DIAS_SEMANA } from "@/components/portal-proveedor/reparto/tipos";
import type { ListaPreventistas } from "./tipos";

export function SelectorDias({
  label = "Días de visita",
  description,
  dias,
  onChange,
  error,
  isDisabled,
}: {
  label?: string;
  description?: string;
  dias: number[];
  onChange: (dias: number[]) => void;
  error?: string | null;
  isDisabled?: boolean;
}) {
  return (
    <CheckboxGroup
      label={label}
      description={description}
      orientation="horizontal"
      value={dias.map(String)}
      onValueChange={(v) => onChange(v.map(Number).sort((a, b) => a - b))}
      isInvalid={!!error}
      errorMessage={error}
      isDisabled={isDisabled}
      classNames={{ wrapper: "flex-wrap gap-x-4 gap-y-2" }}
    >
      {DIAS_SEMANA.map((d) => (
        <Checkbox key={d.valor} value={String(d.valor)}>
          {d.largo}
        </Checkbox>
      ))}
    </CheckboxGroup>
  );
}

export interface Opcion {
  id: number;
  nombre: string;
}

/** Selector de una opción o ninguna. `vacio` es lo que se lee sin elegir. */
export function SelectorOpcion({
  label,
  vacio,
  opciones,
  valor,
  onChange,
  description,
  isDisabled,
  className,
  size,
}: {
  label: string;
  vacio: string;
  opciones: Opcion[];
  valor: number | null;
  onChange: (id: number | null) => void;
  description?: string;
  isDisabled?: boolean;
  className?: string;
  size?: "sm" | "md";
}) {
  const items = [{ id: 0, nombre: vacio }, ...opciones];
  return (
    <Select
      label={label}
      description={description}
      items={items}
      selectedKeys={[String(valor ?? 0)]}
      disallowEmptySelection
      onSelectionChange={(claves) => onChange(Number([...claves][0] ?? 0) || null)}
      isDisabled={isDisabled}
      className={className}
      size={size}
    >
      {(o) => <SelectItem key={String(o.id)}>{o.nombre}</SelectItem>}
    </Select>
  );
}

/** Los preventistas, más el ya asignado si dejó de serlo: así se ve quién estaba. */
export function opcionesDePreventista(
  lista: ListaPreventistas | undefined,
  actual?: { id: number; nombre: string; vigente: boolean } | null,
): Opcion[] {
  const opciones: Opcion[] = lista?.data ?? [];
  if (!actual || opciones.some((o) => o.id === actual.id)) return opciones;
  return [...opciones, { id: actual.id, nombre: `${actual.nombre}${lista ? " (ya no es preventista)" : ""}` }];
}

export function MensajeError({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
    >
      {children}
    </p>
  );
}

/** Cargando, error con reintento o el contenido. */
export function EstadoConsulta({
  consulta,
  children,
}: {
  consulta: { isLoading: boolean; error: Error | null; refetch: () => unknown };
  children: ReactNode;
}) {
  if (consulta.isLoading) {
    return (
      <p role="status" className="py-10 text-center text-sm text-slate-500">
        Cargando…
      </p>
    );
  }
  if (consulta.error) {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center">
        <MensajeError>{consulta.error.message}</MensajeError>
        <Button size="sm" variant="flat" onPress={() => consulta.refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}

export const BOTON_PRINCIPAL = "bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white";

export const mensajeDe = (e: unknown, porDefecto: string) =>
  e instanceof Error ? e.message : porDefecto;
