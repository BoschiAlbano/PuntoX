"use client";

/**
 * Cartera (SPEC-CALLE-001 D10): todos los clientes activos, con su zona, preventista y días;
 * filtros, asignación masiva, edición en modal e "Invitar a PuntoX".
 */
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Chip, addToast } from "@heroui/react";
import { ChipsDias } from "@/components/portal-proveedor/reparto/ChipsDias";
import { DIAS_SEMANA } from "@/components/portal-proveedor/reparto/tipos";
import { BotonInvitar } from "@/components/portal-proveedor/vinculos/BotonInvitar";
import { cuitInvitable } from "@/components/portal-proveedor/vinculos/formato";
import ConfirmModal from "@/components/shared/ConfirmModal";
import GenericCrud, { type BulkSelectionContext } from "@/components/shared/GenericCrud";
import { EditButton } from "@/components/shared/TableActions";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { AsignarModal } from "./AsignarModal";
import { SelectorOpcion, mensajeDe } from "./Campos";
import CarteraForm from "./CarteraForm";
import {
  cantidadDeClientes,
  textoDias,
  textoFrecuencia,
  textoPreventista,
  type CarteraRow,
  type FilaCartera,
} from "./tipos";
import {
  CARTERA_QUERY_KEY,
  URL_CARTERA,
  pedir,
  useCambiarCartera,
  useLocalidadesDeCartera,
  usePermisoPreventa,
  usePreventistas,
  useZonasDeVenta,
} from "./usePreventa";

const COLUMNAS = [
  { uid: "nombre", name: "CLIENTE", align: "start" as const },
  { uid: "zona", name: "ZONA" },
  { uid: "preventista", name: "PREVENTISTA" },
  { uid: "visita", name: "VISITA" },
  { uid: "tienda", name: "EN PUNTOX" },
  { uid: "saldo", name: "SALDO" },
  { uid: "acciones", name: "ACCIONES" },
];

const aFilas = (data: unknown): CarteraRow[] =>
  Array.isArray(data) ? data.map((c: FilaCartera) => ({ ...c, Id: c.id })) : [];

/** Con estos vínculos la tienda ya está o está en trámite: no se invita de nuevo. */
const CON_TIENDA: Record<string, { texto: string; color: "success" | "primary" | "warning" | "danger" }> = {
  APROBADO: { texto: "Vinculada", color: "success" },
  PENDIENTE: { texto: "Pendiente", color: "primary" },
  SUSPENDIDO: { texto: "Suspendida", color: "warning" },
  BLOQUEADO: { texto: "Bloqueada", color: "danger" },
};

const SIN_ASIGNAR = -1;

interface Filtros {
  zonaId: number | null;
  /** `SIN_ASIGNAR`: los que no tienen preventista. */
  preventistaId: number | null;
  localidadId: number | null;
  dia: number | null;
}

const SIN_FILTROS: Filtros = { zonaId: null, preventistaId: null, localidadId: null, dia: null };

const parametrosDe = (f: Filtros): Record<string, string | number | boolean> => ({
  ...(f.zonaId && { zonaId: f.zonaId }),
  ...(f.preventistaId === SIN_ASIGNAR
    ? { sinAsignar: true }
    : f.preventistaId && { preventistaId: f.preventistaId }),
  ...(f.localidadId && { localidadId: f.localidadId }),
  ...(f.dia && { dia: f.dia }),
});

export function CarteraCRUD() {
  const { puedeEscribir, puedeInvitar } = usePermisoPreventa();
  const moneda = useCurrency();
  const { data: preventistas } = usePreventistas();
  const { data: zonas = [] } = useZonasDeVenta();
  const { data: localidades = [] } = useLocalidadesDeCartera();
  const quitar = useCambiarCartera();

  // El panel abre esta pantalla ya filtrada
  const params = useSearchParams();
  const [filtros, setFiltros] = useState<Filtros>(() => ({
    ...SIN_FILTROS,
    preventistaId:
      params?.get("sinAsignar") === "true" ? SIN_ASIGNAR : Number(params?.get("preventistaId")) || null,
  }));
  const [porAsignar, setPorAsignar] = useState<BulkSelectionContext<CarteraRow> | null>(null);
  const [porQuitar, setPorQuitar] = useState<BulkSelectionContext<CarteraRow> | null>(null);
  const cambiar = (cambio: Partial<Filtros>) => setFiltros((previos) => ({ ...previos, ...cambio }));

  const extra = useCallback(() => parametrosDe(filtros), [filtros]);
  const todosLosIds = async ({ q }: { q: string }) => {
    const query = new URLSearchParams({ soloIds: "true", q });
    for (const [clave, valor] of Object.entries(parametrosDe(filtros))) query.set(clave, String(valor));
    const { ids } = await pedir<{ ids: number[] }>(`${URL_CARTERA}?${query}`, "No se pudo cargar la selección");
    return ids.map(String);
  };

  const confirmarQuitar = async () => {
    if (!porQuitar) return;
    try {
      const r = await quitar.mutateAsync({ accion: "QUITAR", ids: porQuitar.ids.map(Number) });
      addToast({
        title: "Listo",
        description: `${cantidadDeClientes(r.clientes ?? 0)} fuera de la cartera`,
        color: "success",
      });
      porQuitar.clearSelection();
      setPorQuitar(null);
    } catch (e) {
      addToast({ title: "No se pudo quitar", description: mensajeDe(e, "Error inesperado"), color: "danger" });
    }
  };

  // Un preventista que ya no lo es llega filtrado desde el panel: se muestra igual
  const opcionesPreventista = [
    { id: SIN_ASIGNAR, nombre: "Sin preventista" },
    ...(preventistas?.data ?? []),
    ...(preventistas && filtros.preventistaId && filtros.preventistaId !== SIN_ASIGNAR &&
    !preventistas.data.some((p) => p.id === filtros.preventistaId)
      ? [{ id: filtros.preventistaId, nombre: "Ya no es preventista" }]
      : []),
  ];
  const hayFiltros = Object.values(filtros).some((v) => v !== null);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 lg:flex lg:items-center">
        <SelectorOpcion
          size="sm"
          label="Preventista"
          vacio="Todos"
          opciones={opcionesPreventista}
          valor={filtros.preventistaId}
          onChange={(preventistaId) => cambiar({ preventistaId })}
          className="lg:max-w-52"
        />
        <SelectorOpcion
          size="sm"
          label="Zona"
          vacio="Todas"
          opciones={zonas}
          valor={filtros.zonaId}
          onChange={(zonaId) => cambiar({ zonaId })}
          className="lg:max-w-52"
        />
        <SelectorOpcion
          size="sm"
          label="Localidad"
          vacio="Todas"
          opciones={localidades}
          valor={filtros.localidadId}
          onChange={(localidadId) => cambiar({ localidadId })}
          className="lg:max-w-52"
        />
        <SelectorOpcion
          size="sm"
          label="Día de visita"
          vacio="Todos"
          opciones={DIAS_SEMANA.map((d) => ({ id: d.valor, nombre: d.largo }))}
          valor={filtros.dia}
          onChange={(dia) => cambiar({ dia })}
          className="lg:max-w-44"
        />
        {hayFiltros && (
          <Button size="sm" variant="light" onPress={() => setFiltros(SIN_FILTROS)}>
            Limpiar filtros
          </Button>
        )}
      </div>

      <GenericCrud<CarteraRow>
        apiPath={URL_CARTERA}
        queryKey={CARTERA_QUERY_KEY}
        searchPlaceholder="Buscar por cliente, dirección o localidad..."
        transformer={aFilas}
        columns={puedeEscribir ? COLUMNAS : COLUMNAS.filter((c) => c.uid !== "acciones")}
        defaultVisibleUidsMobile={["nombre", "visita", ...(puedeEscribir ? ["acciones"] : [])]}
        FormComponent={CarteraForm}
        showNewButton={false}
        enableBulkActions={puedeEscribir}
        showBulkSoftDelete={false}
        getApiExtraParams={extra}
        fetchAllIds={todosLosIds}
        bulkActionsDropdown={[
          { key: "asignar", label: "Asignar zona, preventista o días", onAction: setPorAsignar },
          { key: "quitar", label: "Quitar de la cartera", onAction: setPorQuitar },
        ]}
        exportConfig={{
          filename: "cartera",
          columns: [
            ["cliente", "Cliente"],
            ["direccion", "Dirección"],
            ["localidad", "Localidad"],
            ["zona", "Zona"],
            ["preventista", "Preventista"],
            ["dias", "Días de visita"],
            ["frecuencia", "Frecuencia"],
            ["tienda", "Tienda en PuntoX"],
            ["saldo", "Saldo"],
          ].map(([key, header]) => ({ key, header })),
          mapItem: (c) => ({
            cliente: c.nombre,
            direccion: c.direccion,
            localidad: c.localidad.nombre,
            zona: c.zona?.nombre ?? "",
            preventista: textoPreventista(c.preventista),
            dias: textoDias(c.diasVisita),
            frecuencia: c.enCartera ? textoFrecuencia(c.frecuenciaSemanas) : "",
            tienda: c.vinculo?.estado === "APROBADO" ? "Sí" : "No",
            saldo: c.saldo,
          }),
        }}
        printConfig={{ title: "Cartera", orientation: "landscape" }}
        renderCell={(c, columnKey, actions) => {
          switch (columnKey) {
            case "nombre":
              return (
                <div className="flex min-w-32 max-w-64 flex-col whitespace-normal">
                  <span className="font-semibold text-slate-800">{c.nombre}</span>
                  <span className="text-xs text-slate-500">
                    {c.direccion}, {c.localidad.nombre}
                  </span>
                  {/* En el celular esta columna junta lo principal (PD13) */}
                  <span className="text-xs text-slate-600 md:hidden">{textoPreventista(c.preventista)}</span>
                </div>
              );
            case "zona":
              return <span className="block max-w-32 whitespace-normal text-sm text-slate-700">{c.zona?.nombre ?? "—"}</span>;
            case "preventista":
              return (
                <span className={`block max-w-32 whitespace-normal text-sm ${c.preventista?.vigente ? "text-slate-700" : "text-amber-700"}`}>
                  {textoPreventista(c.preventista)}
                </span>
              );
            case "visita":
              return c.diasVisita.length > 0 ? (
                <div className="flex flex-col gap-0.5">
                  <ChipsDias dias={c.diasVisita} />
                  {c.frecuenciaSemanas > 1 && (
                    <span className="text-xs text-slate-500">{textoFrecuencia(c.frecuenciaSemanas)}</span>
                  )}
                </div>
              ) : (
                <span className="text-sm text-slate-400">Sin días</span>
              );
            case "tienda": {
              const tienda = c.vinculo && CON_TIENDA[c.vinculo.estado];
              if (tienda) {
                return (
                  <Chip size="sm" variant="flat" color={tienda.color}>
                    {tienda.texto}
                  </Chip>
                );
              }
              if (!puedeInvitar) return <span className="text-sm text-slate-500">No</span>;
              return cuitInvitable(c.documento) ? (
                <BotonInvitar clienteId={c.id} size="sm" etiqueta={`Invitar a PuntoX a ${c.nombre}`} />
              ) : (
                <span className="block max-w-28 whitespace-normal text-xs text-slate-500">Falta el CUIT para invitarlo</span>
              );
            }
            case "saldo":
              return (
                <div className="flex flex-col text-sm">
                  <span className="text-slate-700">{formatCurrency(c.saldo, moneda)}</span>
                  {c.vencido > 0 && (
                    <span className="text-xs font-medium text-rose-600">
                      Vencido: {formatCurrency(c.vencido, moneda)}
                    </span>
                  )}
                </div>
              );
            case "acciones":
              return <EditButton onPress={() => actions.onEdit(c)} label={`Editar ${c.nombre}`} />;
            default:
              return null;
          }
        }}
      />

      <AsignarModal
        ids={porAsignar ? porAsignar.ids.map(Number) : null}
        onClose={() => setPorAsignar(null)}
        onListo={() => {
          porAsignar?.clearSelection();
          setPorAsignar(null);
        }}
      />
      <ConfirmModal
        isOpen={porQuitar !== null}
        onClose={() => setPorQuitar(null)}
        onConfirm={confirmarQuitar}
        variant="danger"
        title={`Quitar ${cantidadDeClientes(porQuitar?.ids.length ?? 0)} de la cartera`}
        description="Se borran su zona, preventista, días, ubicación, horario y observaciones de visita. El cliente, su cuenta y sus ventas no se tocan."
        confirmLabel="Quitar de la cartera"
        isLoading={quitar.isPending}
      />
    </div>
  );
}
