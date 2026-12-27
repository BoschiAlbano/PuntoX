"use client";

/**
 * A quién va el comunicado (SPEC-PROV-012, D4): la audiencia y, si hace falta, sus localidades,
 * zonas o listas. Lo elegido en cada audiencia se conserva al cambiar de una a otra.
 */
import { Checkbox, CheckboxGroup, Chip, Radio, RadioGroup } from "@heroui/react";
import { BuscadorAsync } from "@/components/portal-proveedor/pedidos/BuscadorAsync";
import { useZonasActivas } from "@/components/portal-proveedor/reparto/useReparto";
import type { LocalidadOpcion } from "@/hooks/useMarketplace";
import { TEXTO_AUDIENCIA, type AudienciaConRefs, type AudienciaManual, type Ref } from "./tipos";
import { useListasDePrecios } from "./useComunicados";

export type RefsPorAudiencia = Record<AudienciaConRefs, Ref[]>;

const DESCRIPCION: Record<AudienciaManual, string> = {
  SEGUIDORES: "Clientes o no",
  CLIENTES: "Los que te siguen",
  LOCALIDADES: "Todos los que te siguen en esos lugares",
  ZONAS: "Solo clientes",
  LISTA_PRECIO: "Solo clientes",
};

const OPCIONES: OpcionAudiencia[] = (Object.keys(DESCRIPCION) as AudienciaManual[]).map((audiencia) => ({
  audiencia,
  titulo: TEXTO_AUDIENCIA[audiencia],
  descripcion: DESCRIPCION[audiencia],
}));

interface Props {
  audiencia: AudienciaManual;
  refs: RefsPorAudiencia;
  onAudiencia: (a: AudienciaManual) => void;
  onRefs: (a: AudienciaConRefs, refs: Ref[]) => void;
  isDisabled?: boolean;
  /** Pregunta que encabeza las opciones. */
  etiqueta?: string;
  /** Qué audiencias se ofrecen y cómo se explican. Por defecto, las de un comunicado. */
  opciones?: OpcionAudiencia[];
}

export interface OpcionAudiencia {
  audiencia: AudienciaManual;
  titulo: string;
  descripcion: string;
}

async function buscarLocalidades(q: string): Promise<LocalidadOpcion[]> {
  const res = await fetch(`/api/localidades?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error("No se pudieron cargar las localidades");
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

function Localidades({ elegidas, onChange, isDisabled }: ListaProps) {
  return (
    <div className="flex flex-col gap-2">
      <BuscadorAsync<LocalidadOpcion>
        etiqueta="Buscar localidad"
        placeholder="Escribí el nombre de la localidad"
        queryKey="comunicados-buscar-localidades"
        buscar={buscarLocalidades}
        idDe={(l) => Number(l.Id)}
        excluirIds={elegidas.map((l) => l.id)}
        isDisabled={isDisabled}
        renderOpcion={(l) => (
          <span className="flex flex-col">
            <span className="font-medium text-slate-800">{l.Descripcion}</span>
            <span className="text-[11px] text-slate-400">
              {[l.Departamento?.Descripcion, l.Departamento?.Provincia?.Descripcion].filter(Boolean).join(", ")}
            </span>
          </span>
        )}
        onElegir={(l) => onChange([...elegidas, { id: Number(l.Id), nombre: l.Descripcion }])}
      />
      {elegidas.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Localidades elegidas">
          {elegidas.map((l) => (
            <Chip
              key={l.id}
              size="sm"
              variant="flat"
              onClose={isDisabled ? undefined : () => onChange(elegidas.filter((x) => x.id !== l.id))}
            >
              {l.nombre}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

interface ListaProps {
  elegidas: Ref[];
  onChange: (refs: Ref[]) => void;
  isDisabled?: boolean;
}

/** Casillas de zonas o listas. */
function Casillas({
  etiqueta,
  opciones,
  cargando,
  error,
  vacio,
  elegidas,
  onChange,
  isDisabled,
}: ListaProps & { etiqueta: string; opciones: Ref[]; cargando: boolean; error: boolean; vacio: string }) {
  // Una zona o lista elegida antes y dada de baja sigue a la vista, para poder sacarla
  const fueraDeLista = elegidas.filter((e) => !opciones.some((o) => o.id === e.id));
  const todas = [...opciones, ...fueraDeLista];
  if (cargando) return <p className="text-sm text-slate-500">Cargando…</p>;
  if (todas.length === 0) {
    return (
      <p role={error ? "alert" : undefined} className="text-sm text-slate-500">
        {error ? "No pudimos cargar las opciones. Cerrá y probá de nuevo." : vacio}
      </p>
    );
  }
  return (
    <CheckboxGroup
      aria-label={etiqueta}
      orientation="horizontal"
      value={elegidas.map((e) => String(e.id))}
      onValueChange={(ids) => onChange(todas.filter((o) => ids.includes(String(o.id))))}
      isDisabled={isDisabled}
    >
      {todas.map((o) => (
        <Checkbox key={o.id} value={String(o.id)} size="sm">
          {o.nombre}
          {!error && fueraDeLista.includes(o) && " (ya no está activa)"}
        </Checkbox>
      ))}
    </CheckboxGroup>
  );
}

export function SelectorAudiencia({
  audiencia,
  refs,
  onAudiencia,
  onRefs,
  isDisabled,
  etiqueta = "¿A quién le llega?",
  opciones = OPCIONES,
}: Props) {
  const zonas = useZonasActivas(audiencia === "ZONAS");
  const listas = useListasDePrecios(audiencia === "LISTA_PRECIO");

  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        label={etiqueta}
        value={audiencia}
        onValueChange={(v) => onAudiencia(v as AudienciaManual)}
        isDisabled={isDisabled}
        classNames={{ label: "text-sm font-semibold text-slate-700", wrapper: "grid grid-cols-1 sm:grid-cols-2" }}
      >
        {opciones.map((o) => (
          <Radio key={o.audiencia} value={o.audiencia} description={o.descripcion}>
            {o.titulo}
          </Radio>
        ))}
      </RadioGroup>

      {audiencia === "LOCALIDADES" && (
        <Localidades
          elegidas={refs.LOCALIDADES}
          onChange={(r) => onRefs("LOCALIDADES", r)}
          isDisabled={isDisabled}
        />
      )}
      {audiencia === "ZONAS" && (
        <Casillas
          etiqueta="Zonas de reparto"
          opciones={(zonas.data ?? []).map((z) => ({ id: z.id, nombre: z.nombre }))}
          cargando={zonas.isLoading}
          error={zonas.isError}
          vacio="No encontramos zonas de reparto activas. Se cargan en Reparto."
          elegidas={refs.ZONAS}
          onChange={(r) => onRefs("ZONAS", r)}
          isDisabled={isDisabled}
        />
      )}
      {audiencia === "LISTA_PRECIO" && (
        <Casillas
          etiqueta="Listas de precios"
          opciones={listas.data ?? []}
          cargando={listas.isLoading}
          error={listas.isError}
          vacio="Todavía no tenés listas de precios."
          elegidas={refs.LISTA_PRECIO}
          onChange={(r) => onRefs("LISTA_PRECIO", r)}
          isDisabled={isDisabled}
        />
      )}
    </div>
  );
}
