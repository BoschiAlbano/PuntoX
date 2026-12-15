"use client";

/**
 * Campos que el proveedor completa cuando a la tienda le faltan datos para crear
 * su cliente (SPEC-PROV-003, D8 y D13): mail, localidad y condición de IVA.
 * Solo se muestran los que la API pidió (`details.faltan`).
 */
import { Input, Select, SelectItem } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";

export interface DatosFaltantes {
  mail: string;
  provinciaId: number | null;
  departamentoId: number | null;
  localidadId: number | null;
  condicionIvaId: number | null;
}

export const DATOS_FALTANTES_VACIOS: DatosFaltantes = {
  mail: "",
  provinciaId: null,
  departamentoId: null,
  localidadId: null,
  condicionIvaId: null,
};

interface Props {
  /** Nombres que devolvió la API: `mail`, `localidadId`, `condicionIvaId`. */
  faltan: string[];
  valor: DatosFaltantes;
  onChange: (cambios: Partial<DatosFaltantes>) => void;
}

const triggerCls =
  "bg-white border border-[#e5e7eb] shadow-none hover:border-[#e0e0e0] data-[focus=true]:border-[#67afc3]";
const inputCls = {
  inputWrapper:
    "bg-white border border-[#e5e7eb] shadow-none hover:border-[#e0e0e0] focus-within:!border-[#67afc3]",
};

async function pedirLista(url: string, clave?: string): Promise<any[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("No se pudo cargar la lista");
  const data = await res.json();
  if (Array.isArray(data)) return data;
  return clave && Array.isArray(data?.[clave]) ? data[clave] : [];
}

export function CamposFaltantesTienda({ faltan, valor, onChange }: Props) {
  const pideMail = faltan.includes("mail");
  const pideLocalidad = faltan.includes("localidadId");
  const pideCondicion = faltan.includes("condicionIvaId");

  const { data: condiciones = [], isLoading: cargandoCondiciones } = useQuery({
    queryKey: ["condiciones-iva"],
    queryFn: () => pedirLista("/api/condiciones-iva", "condicionesIva"),
    enabled: pideCondicion,
  });
  const { data: provincias = [], isLoading: cargandoProvincias } = useQuery({
    queryKey: ["provincias"],
    queryFn: () => pedirLista("/api/provincias"),
    enabled: pideLocalidad,
  });
  const { data: departamentos = [], isLoading: cargandoDepartamentos } = useQuery({
    queryKey: ["departamentos", valor.provinciaId],
    queryFn: () => pedirLista(`/api/departamentos?provinciaId=${valor.provinciaId}`),
    enabled: pideLocalidad && !!valor.provinciaId,
  });
  const { data: localidades = [], isLoading: cargandoLocalidades } = useQuery({
    queryKey: ["localidades", valor.departamentoId],
    queryFn: () => pedirLista(`/api/localidades?departamentoId=${valor.departamentoId}`),
    enabled: pideLocalidad && !!valor.departamentoId,
  });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {pideMail && (
        <Input
          label="Email del cliente *"
          type="email"
          placeholder="cliente@ejemplo.com"
          value={valor.mail}
          onValueChange={(mail) => onChange({ mail })}
          isRequired
          classNames={inputCls}
          className="sm:col-span-2"
        />
      )}

      {pideCondicion && (
        <Select
          label="Condición IVA *"
          placeholder="Condición frente al IVA"
          selectedKeys={valor.condicionIvaId ? [String(valor.condicionIvaId)] : []}
          onSelectionChange={(keys) => {
            const val = Array.from(keys)[0];
            onChange({ condicionIvaId: val ? Number(val) : null });
          }}
          isLoading={cargandoCondiciones}
          isRequired
          classNames={{ trigger: triggerCls }}
          className="sm:col-span-2"
        >
          {condiciones.map((c: any) => (
            <SelectItem
              key={String(c.id ?? c.Id)}
              textValue={c.descripcion ?? c.Descripcion}
            >
              {c.descripcion ?? c.Descripcion}
            </SelectItem>
          ))}
        </Select>
      )}

      {pideLocalidad && (
        <>
          <Select
            label="Provincia"
            placeholder="Elegí una provincia"
            selectedKeys={valor.provinciaId ? [String(valor.provinciaId)] : []}
            onSelectionChange={(keys) => {
              const val = Array.from(keys)[0];
              if (val) {
                onChange({
                  provinciaId: Number(val),
                  departamentoId: null,
                  localidadId: null,
                });
              }
            }}
            isLoading={cargandoProvincias}
            classNames={{ trigger: triggerCls }}
          >
            {provincias.map((p: any) => (
              <SelectItem key={String(p.Id)} textValue={p.Descripcion}>
                {p.Descripcion}
              </SelectItem>
            ))}
          </Select>
          <Select
            label="Departamento"
            placeholder="Elegí un departamento"
            selectedKeys={valor.departamentoId ? [String(valor.departamentoId)] : []}
            onSelectionChange={(keys) => {
              const val = Array.from(keys)[0];
              if (val) onChange({ departamentoId: Number(val), localidadId: null });
            }}
            isDisabled={!valor.provinciaId}
            isLoading={cargandoDepartamentos}
            classNames={{ trigger: triggerCls }}
          >
            {departamentos.map((d: any) => (
              <SelectItem key={String(d.Id)} textValue={d.Descripcion}>
                {d.Descripcion}
              </SelectItem>
            ))}
          </Select>
          <Select
            label="Localidad *"
            placeholder="Elegí una localidad"
            selectedKeys={valor.localidadId ? [String(valor.localidadId)] : []}
            onSelectionChange={(keys) => {
              const val = Array.from(keys)[0];
              if (val) onChange({ localidadId: Number(val) });
            }}
            isDisabled={!valor.departamentoId}
            isLoading={cargandoLocalidades}
            isRequired
            classNames={{ trigger: triggerCls }}
            className="sm:col-span-2"
          >
            {localidades.map((l: any) => (
              <SelectItem key={String(l.Id)} textValue={l.Descripcion}>
                {l.Descripcion}
              </SelectItem>
            ))}
          </Select>
        </>
      )}
    </div>
  );
}

/** ¿Están completos los datos que pidió la API? */
export function faltantesCompletos(faltan: string[], valor: DatosFaltantes): boolean {
  if (faltan.includes("mail") && !valor.mail.trim()) return false;
  if (faltan.includes("localidadId") && !valor.localidadId) return false;
  if (faltan.includes("condicionIvaId") && !valor.condicionIvaId) return false;
  return true;
}
