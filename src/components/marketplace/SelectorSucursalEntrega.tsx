"use client";

/**
 * Selector de la sucursal de la tienda que recibe los pedidos (SPEC-PROV-003, D1, R8).
 * Muestra solo las sucursales activas del comercio.
 */
import { Select, SelectItem } from "@heroui/react";
import { useSucursalesEntrega } from "@/hooks/useMarketplace";

interface Props {
  /** Id elegido, o `null`. */
  value: number | null;
  onChange: (id: number) => void;
  label?: string;
  isDisabled?: boolean;
}

export function SelectorSucursalEntrega({
  value,
  onChange,
  label = "Sucursal de entrega",
  isDisabled,
}: Props) {
  // Solo trae las activas (R8), con el permiso de marketplace
  const { data: activas = [], isLoading, isError } = useSucursalesEntrega();

  return (
    <Select
      label={label}
      placeholder={isLoading ? "Cargando sucursales…" : "Elegí la sucursal que recibe"}
      variant="bordered"
      isRequired
      isDisabled={isDisabled}
      isLoading={isLoading}
      isInvalid={isError}
      errorMessage={isError ? "No se pudieron cargar las sucursales" : undefined}
      selectedKeys={value !== null ? [String(value)] : []}
      onSelectionChange={(claves) => {
        const clave = [...claves][0];
        if (clave !== undefined) onChange(Number(clave));
      }}
      disallowEmptySelection
    >
      {activas.map((s) => (
        <SelectItem key={String(s.id)} textValue={s.nombre}>
          {s.nombre}
        </SelectItem>
      ))}
    </Select>
  );
}
