"use client";

/**
 * Selector de localidad por búsqueda (escribís dos letras y elegís).
 * Se usa cuando al proveedor le falta la localidad para crear el proveedor
 * local de la tienda (SPEC-PROV-003, D7, D13).
 */
import { useState } from "react";
import { Autocomplete, AutocompleteItem } from "@heroui/react";
import { useBuscarLocalidades } from "@/hooks/useMarketplace";
import { useDebounce } from "@/hooks/useDebounce";

interface Props {
  /** Id elegido, o `null`. */
  value: number | null;
  onChange: (id: number | null) => void;
  label?: string;
  isInvalid?: boolean;
  errorMessage?: string;
}

export function SelectorLocalidad({
  value,
  onChange,
  label = "Localidad",
  isInvalid,
  errorMessage,
}: Props) {
  const [texto, setTexto] = useState("");
  const buscado = useDebounce(texto, 300);
  const { data: localidades = [], isFetching } = useBuscarLocalidades(buscado);

  return (
    <Autocomplete
      label={label}
      placeholder="Escribí el nombre de la localidad"
      variant="bordered"
      inputValue={texto}
      onInputChange={setTexto}
      selectedKey={value !== null ? String(value) : null}
      onSelectionChange={(clave) => onChange(clave === null ? null : Number(clave))}
      items={localidades}
      isLoading={isFetching}
      isInvalid={isInvalid}
      errorMessage={errorMessage}
      allowsCustomValue={false}
      menuTrigger="input"
      listboxProps={{ emptyContent: "Escribí al menos dos letras" }}
    >
      {(loc) => (
        <AutocompleteItem
          key={String(loc.Id)}
          textValue={loc.Descripcion}
          description={[loc.Departamento?.Descripcion, loc.Departamento?.Provincia?.Descripcion]
            .filter(Boolean)
            .join(", ")}
        >
          {loc.Descripcion}
        </AutocompleteItem>
      )}
    </Autocomplete>
  );
}
