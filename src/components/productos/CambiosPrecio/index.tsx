"use client";

/**
 * Cambios de precio (SPEC-PREC-001, D9 y PD12): programados, aplicados y cancelados, con su detalle y
 * las acciones Aplicar ahora y Cancelar. Sin `productos:set`, solo lectura.
 */
import { useState, type Key } from "react";
import Link from "next/link";
import { Button, Select, SelectItem, addToast, type SortDescriptor } from "@heroui/react";
import { CalendarClock } from "lucide-react";
import { plural } from "@/components/portal-proveedor/comunicados/tipos";
import { formatearDia } from "@/components/portal-proveedor/entregas/tipos";
import GenericTable, { type Column } from "@/components/shared/GenericTable";
import { useDebounce } from "@/hooks/useDebounce";
import type { CambioDelHistorial } from "@/lib/precios/cambios";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { ConfirmarCambioModal } from "./ConfirmarCambioModal";
import { DetalleCambioModal } from "./DetalleCambioModal";
import { EstadoChip } from "./EstadoChip";
import {
  TEXTO_ESTADO,
  TEXTO_INCOMPLETO,
  accionesDe,
  estadoVisible,
  textoBoton,
  textoDiferencias,
  textoRegla,
  textoResultados,
  textosConfirmacion,
  type AccionCambio,
  type EstadoCambio,
} from "./textos";
import { useAccionCambio, useCambiosPrecio, usePuedeCambiarPrecios } from "./useCambiosPrecio";

/**
 * La regla va debajo de la descripción y los resultados debajo del estado: así las acciones se ven sin
 * desplazar la tabla. Los `uid` ordenables son los `sortBy` de la API.
 */
const COLUMNAS: Column[] = [
  { uid: "numero", name: "N.º", sortable: true },
  { uid: "fecha", name: "VIGENCIA", sortable: true },
  { uid: "descripcion", name: "DESCRIPCIÓN Y REGLA", sortable: true, align: "start" },
  { uid: "articulos", name: "ARTÍCULOS", sortable: true },
  { uid: "estado", name: "ESTADO", sortable: true },
  { uid: "usuario", name: "USUARIO" },
  { uid: "acciones", name: "ACCIONES" },
];

const ESTADOS = Object.keys(TEXTO_ESTADO) as EstadoCambio[];
const SIN_PAGINAS = { page: 1, limit: 10, total: 0, totalPages: 0 };

function SinCambios() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
      <CalendarClock size={32} className="text-slate-400" aria-hidden />
      <p className="font-bold text-slate-800">Todavía no hay cambios de precio</p>
      <p className="max-w-md text-sm text-slate-600">
        Cuando actualices o programes precios de varios artículos, queda registrado acá.
      </p>
      <Link
        href="/productos/actualizar-precios"
        className="text-sm font-bold text-[#0066FF] hover:underline"
      >
        Ir a Actualizar precios
      </Link>
    </div>
  );
}

export default function CambiosPrecio() {
  const puedeEscribir = usePuedeCambiarPrecios();
  const accionCambio = useAccionCambio();
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<EstadoCambio | null>(null);
  const [orden, setOrden] = useState<SortDescriptor>({ column: "numero", direction: "descending" });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [detalle, setDetalle] = useState<CambioDelHistorial | null>(null);
  const [pedida, setPedida] = useState<{ accion: AccionCambio; cambio: CambioDelHistorial } | null>(null);

  const q = useDebounce(busqueda.trim(), 300);
  const { data, isLoading, isError, isFetching, isPlaceholderData, refetch } = useCambiosPrecio({
    q,
    estado,
    sortBy: String(orden.column),
    sortOrder: orden.direction === "ascending" ? "asc" : "desc",
    page,
    limit,
  });

  // Al cancelar el último de la última página con un filtro puesto, esa página deja de existir
  const ultimaPagina = Math.max(1, data?.pagination.totalPages ?? 1);
  if (data && !isPlaceholderData && page > ultimaPagina) setPage(ultimaPagina);

  const confirmar = async () => {
    if (!pedida || accionCambio.isPending) return;
    try {
      const r = await accionCambio.mutateAsync({ id: pedida.cambio.Id, accion: pedida.accion });
      setPedida(null);
      if (r.estado === "CANCELADO") {
        addToast({ title: "Cambio cancelado", description: "Los precios quedan como están.", color: "success" });
      } else if (r.estado === "INCOMPLETO") {
        addToast({ title: "Falta una parte", description: TEXTO_INCOMPLETO, color: "warning", timeout: 12_000 });
      } else {
        addToast({
          title: "Cambio aplicado",
          description: [
            plural(r.articulosActualizados, "artículo actualizado", "artículos actualizados"),
            textoDiferencias(r),
          ]
            .filter(Boolean)
            .join(" · "),
          color: "success",
        });
      }
    } catch {
      // El modal muestra el error de la mutación
    }
  };

  const pedir = (accion: AccionCambio, cambio: CambioDelHistorial) => {
    accionCambio.reset();
    setPedida({ accion, cambio });
  };

  const renderCell = (c: CambioDelHistorial, columna: Key) => {
    switch (columna) {
      case "numero":
        return <span className="font-semibold text-slate-800">{c.numero}</span>;
      case "fecha":
        return formatearDia(c.fecha);
      case "descripcion":
        return (
          <div className="flex min-w-[150px] max-w-[280px] flex-col whitespace-normal text-left max-sm:max-w-[170px]">
            {c.descripcion && (
              <span className="line-clamp-2 break-words font-semibold text-slate-800">{c.descripcion}</span>
            )}
            <span className={c.descripcion ? "text-xs text-slate-500" : "font-semibold text-slate-800"}>
              {textoRegla(c.regla)}
            </span>
            {/* En celular solo entran esta columna y las acciones */}
            <span className="text-[11px] text-slate-500 sm:hidden">
              {`N.º ${c.numero} · ${formatearDia(c.fecha)} · ${estadoVisible(c)}`}
            </span>
          </div>
        );
      case "articulos":
        return c.articulos;
      case "estado": {
        const resultados = textoResultados(c);
        return (
          <div className="flex flex-col items-center gap-1">
            <EstadoChip cambio={c} />
            {resultados && <span className="text-[11px] text-slate-500">{resultados}</span>}
          </div>
        );
      }
      case "usuario":
        return c.usuario ?? "—";
      case "acciones":
        return (
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              variant="flat"
              onPress={() => setDetalle(c)}
              aria-label={`Ver el cambio N.º ${c.numero}`}
            >
              Ver
            </Button>
            {puedeEscribir &&
              accionesDe(c).map((accion) => (
                <Button
                  key={accion}
                  size="sm"
                  variant="flat"
                  color={accion === "CANCELAR" ? "danger" : "primary"}
                  onPress={() => pedir(accion, c)}
                  aria-label={`${textoBoton(accion, c)}: cambio N.º ${c.numero}`}
                >
                  {textoBoton(accion, c)}
                </Button>
              ))}
          </div>
        );
      default:
        return null;
    }
  };

  const nuncaHubo =
    data?.pagination.total === 0 && !isPlaceholderData && !isError && !q && !busqueda && !estado;

  return (
    <>
      {nuncaHubo ? (
        <SinCambios />
      ) : (
        <GenericTable<CambioDelHistorial>
          data={data?.data ?? []}
          columns={COLUMNAS}
          renderCell={renderCell}
          isLoading={isLoading}
          isError={isError}
          emptyText="Ningún cambio coincide con lo que buscás"
          search={busqueda}
          onSearchChange={(v) => {
            setBusqueda(v);
            setPage(1);
          }}
          searchPlaceholder="Buscar por descripción o número"
          sortDescriptor={orden}
          onSortChange={(o) => {
            setOrden(o);
            setPage(1);
          }}
          page={page}
          onPageChange={setPage}
          paginationMeta={data?.pagination ?? SIN_PAGINAS}
          limit={limit}
          onLimitChange={(n) => {
            setLimit(n);
            setPage(1);
          }}
          showAllOption={false}
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
          onRowClick={setDetalle}
          defaultVisibleUidsMobile={["descripcion", "acciones"]}
          printConfig={{ title: "Cambios de precio", orientation: "landscape" }}
          extraRightContent={
            <Select
              aria-label="Filtrar por estado"
              placeholder="Todos los estados"
              size="sm"
              variant="bordered"
              className="w-full sm:w-44"
              selectedKeys={estado ? [estado] : []}
              onSelectionChange={(keys) => {
                setEstado(([...keys][0] as EstadoCambio | undefined) ?? null);
                setPage(1);
              }}
            >
              {ESTADOS.map((e) => (
                <SelectItem key={e}>{TEXTO_ESTADO[e]}</SelectItem>
              ))}
            </Select>
          }
        />
      )}

      {detalle && <DetalleCambioModal cambio={detalle} onClose={() => setDetalle(null)} />}
      {pedida && (
        <ConfirmarCambioModal
          textos={textosConfirmacion(pedida.accion, pedida.cambio, fechaArgentina(new Date()))}
          peligro={pedida.accion === "CANCELAR"}
          isLoading={accionCambio.isPending}
          error={accionCambio.error?.message ?? null}
          onConfirmar={() => void confirmar()}
          onClose={() => setPedida(null)}
        />
      )}
    </>
  );
}
