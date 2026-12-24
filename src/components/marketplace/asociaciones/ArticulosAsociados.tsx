"use client";

/**
 * "Artículos asociados" de la tienda (SPEC-PROV-009, D13): por proveedor, el artículo del proveedor
 * (código y descripción), el artículo de la tienda, el factor y la fecha. Se puede cambiar el artículo
 * o el factor y borrar la asociación; los cambios valen para las próximas recepciones.
 */
import { useCallback, useEffect, useMemo, useState, type Key } from "react";
import { Button, Select, SelectItem, Tooltip, type SortDescriptor } from "@heroui/react";
import { Pencil, Trash2 } from "lucide-react";
import GenericTable, { type Column } from "@/components/shared/GenericTable";
import { useDebounce } from "@/hooks/useDebounce";
import { useMisVinculos, usePuedeEscribirMarketplace } from "@/hooks/useMarketplace";
import { useAsociaciones, type AsociacionDto } from "@/hooks/useRecepcionTienda";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatearFecha, nombreProveedor } from "../presentacion";
import { BorrarAsociacionModal } from "./BorrarAsociacionModal";
import { EditarAsociacionModal } from "./EditarAsociacionModal";

/** Fila de la tabla: `GenericTable` pide un `Id`. */
type FilaAsociacion = AsociacionDto & { Id: number };

const columns: Column[] = [
  { uid: "proveedor", name: "Artículo del proveedor", sortable: false },
  { uid: "articulo", name: "Tu artículo", sortable: true },
  { uid: "factor", name: "Factor", sortable: true, align: "end" },
  { uid: "fecha", name: "Actualizada", sortable: true },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

/** Factor sin ceros de más: `12`, `0,5`, `2,25`. */
export function textoFactor(factor: number): string {
  return textoCantidad(factor);
}

export default function ArticulosAsociados() {
  const puedeEscribir = usePuedeEscribirMarketplace();
  const [filtroProveedor, setFiltroProveedor] = useState("todos");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [orden, setOrden] = useState<SortDescriptor>({ column: "fecha", direction: "descending" });
  const [editando, setEditando] = useState<AsociacionDto | null>(null);
  const [borrando, setBorrando] = useState<AsociacionDto | null>(null);

  const q = useDebounce(search.trim(), 300);
  // Al buscar vuelve a la primera página
  useEffect(() => setPage(1), [q]);

  const { data, isLoading, isError, error, refetch, isFetching } = useAsociaciones({
    q: q || undefined,
    proveedorTenantId: filtroProveedor === "todos" ? undefined : Number(filtroProveedor),
    page,
    limit,
    sortBy: String(orden.column),
    sortOrder: orden.direction === "ascending" ? "asc" : "desc",
  });
  const { data: vinculos } = useMisVinculos();

  const proveedores = useMemo(
    () =>
      (vinculos ?? [])
        .filter((v) => v.proveedor)
        .map((v) => ({ id: v.proveedor!.tenantId, nombre: nombreProveedor(v.proveedor) })),
    [vinculos],
  );

  const filas = useMemo<FilaAsociacion[]>(
    () => (data?.data ?? []).map((a) => ({ ...a, Id: a.id })),
    [data],
  );

  const renderCell = useCallback(
    (item: FilaAsociacion, columnKey: Key) => {
      switch (columnKey) {
        case "proveedor":
          return (
            <div className="flex flex-col">
              <span className="text-sm font-bold text-slate-800">
                {item.descripcionProveedor ?? "Artículo del proveedor"}
              </span>
              <span className="text-xs text-slate-400">
                {[item.codigoProveedor != null ? `Código ${item.codigoProveedor}` : null, item.proveedor]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          );
        case "articulo":
          return (
            <div className="flex flex-col">
              <span className="text-sm font-bold text-slate-800">{item.articulo.descripcion}</span>
              <span className="text-xs text-slate-400">
                {item.articulo.estaEliminado ? "Dado de baja" : `Código ${item.articulo.codigo}`}
              </span>
            </div>
          );
        case "factor":
          return <span className="font-bold">{textoFactor(item.factor)}</span>;
        case "fecha":
          return formatearFecha(item.fechaActualizacion);
        case "acciones":
          return (
            <div className="flex items-center justify-center gap-1">
              <Tooltip content="Editar">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  isDisabled={!puedeEscribir}
                  aria-label={`Editar la asociación de ${item.descripcionProveedor ?? "este artículo"}`}
                  onPress={() => setEditando(item)}
                >
                  <Pencil size={18} className="text-default-500" />
                </Button>
              </Tooltip>
              <Tooltip content="Borrar">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  isDisabled={!puedeEscribir}
                  aria-label={`Borrar la asociación de ${item.descripcionProveedor ?? "este artículo"}`}
                  onPress={() => setBorrando(item)}
                >
                  <Trash2 size={18} className="text-rose-500" />
                </Button>
              </Tooltip>
            </div>
          );
        default:
          return null;
      }
    },
    [puedeEscribir],
  );

  const filtros = (
    <Select
      aria-label="Filtrar por proveedor"
      className="sm:w-[220px]"
      size="sm"
      selectedKeys={[filtroProveedor]}
      disallowEmptySelection
      onSelectionChange={(claves) => {
        setFiltroProveedor(String([...claves][0] ?? "todos"));
        setPage(1);
      }}
      classNames={{ trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9" }}
    >
      {[
        <SelectItem key="todos">Todos los proveedores</SelectItem>,
        ...proveedores.map((p) => <SelectItem key={String(p.id)}>{p.nombre}</SelectItem>),
      ]}
    </Select>
  );

  return (
    <div className="flex w-full flex-1 flex-col gap-3">
      <GenericTable<FilaAsociacion>
        data={filas}
        columns={columns}
        isLoading={isLoading}
        isError={isError}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por artículo del proveedor o tuyo..."
        page={data?.pagination.page ?? page}
        onPageChange={setPage}
        paginationMeta={data?.pagination ?? { total: 0, page, limit, totalPages: 1 }}
        limit={limit}
        onLimitChange={(valor) => {
          setLimit(valor);
          setPage(1);
        }}
        sortDescriptor={orden}
        onSortChange={(descriptor) => {
          setOrden(descriptor);
          setPage(1);
        }}
        isRefreshing={isFetching}
        onRefresh={() => {
          void refetch();
        }}
        renderCell={renderCell}
        emptyText={
          isError && error instanceof Error
            ? error.message
            : "Todavía no hay artículos asociados. Se crean solos cuando confirmás la recepción de un pedido."
        }
        extraRightContent={filtros}
        defaultVisibleUidsMobile={["proveedor", "articulo", "factor", "acciones"]}
      />

      <EditarAsociacionModal asociacion={editando} onClose={() => setEditando(null)} />
      <BorrarAsociacionModal asociacion={borrando} onClose={() => setBorrando(null)} />
    </div>
  );
}
