"use client";

/**
 * "Mis pedidos" de la tienda (SPEC-PROV-005, §5.4, D9, D17, D20, D21): tabla paginada en el
 * servidor con filtros por estado y proveedor, el estado ("En revisión del proveedor",
 * "Pendiente", "Facturado", "Rechazado: …"), "Reserva vencida" (SPEC-PROV-006), la forma de entrega con su fecha estimada (SPEC-PROV-007) y las acciones Ver y Repetir pedido.
 * SPEC-PROV-009 (D12, D10): la marca "Sin confirmar" en los entregados sin recepción y el estado de la diferencia
 * ("Diferencia informada", "Aceptada con NC", "Rechazada").
 * La búsqueda de texto filtra los pedidos de la página que se está viendo.
 */
import { useCallback, useEffect, useMemo, useState, type Key } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Chip, Select, SelectItem, Tooltip } from "@heroui/react";
import { Eye } from "lucide-react";
import GenericTable, { type Column } from "@/components/shared/GenericTable";
import {
  useMisPedidos,
  useMisVinculos,
  type EstadoPedidoDto,
  type PedidoTiendaDto,
} from "@/hooks/useMarketplace";
import { formatearPesos } from "@/lib/pedidos/numero";
import { formatearFechaHora, nombreProveedor } from "../presentacion";
import { BotonRepetirPedido } from "./BotonRepetirPedido";
import {
  colorEstadoDiferencia,
  colorEstadoPedido,
  ESTADOS_FILTRO_PEDIDO,
  estaSinConfirmar,
  TEXTO_RESERVA_VENCIDA,
  TEXTO_SIN_CONFIRMAR,
  textoArticulos,
  textoEstadoDiferencia,
  textoFormaEntrega,
} from "./presentacion";

/** Fila de la tabla: `GenericTable` pide un `Id`. */
type FilaPedido = PedidoTiendaDto & { Id: number };

const columns: Column[] = [
  { uid: "numero", name: "Pedido", sortable: false },
  { uid: "fecha", name: "Fecha", sortable: false },
  { uid: "proveedor", name: "Proveedor", sortable: false },
  { uid: "estado", name: "Estado", sortable: false },
  { uid: "entrega", name: "Entrega", sortable: false },
  { uid: "total", name: "Total", sortable: false, align: "end" },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

export default function MisPedidos() {
  const router = useRouter();
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [filtroProveedor, setFiltroProveedor] = useState("todos");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  // En el celular arranca en tarjetas (se decide al montar, no en el servidor)
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 640) setViewMode("cards");
  }, []);

  const { data, isLoading, isError, error, refetch, isFetching } = useMisPedidos({
    estado: filtroEstado === "todos" ? undefined : [filtroEstado as EstadoPedidoDto],
    proveedorId: filtroProveedor === "todos" ? undefined : Number(filtroProveedor),
    page,
    limit,
  });
  const { data: vinculos } = useMisVinculos();

  const proveedores = useMemo(
    () =>
      (vinculos ?? [])
        .filter((v) => v.proveedor)
        .map((v) => ({ id: v.proveedor!.tenantId, nombre: nombreProveedor(v.proveedor) })),
    [vinculos],
  );

  const filas = useMemo<FilaPedido[]>(() => {
    const texto = search.trim().toLowerCase();
    return (data?.data ?? [])
      .filter(
        (p) =>
          !texto ||
          p.numeroTexto.toLowerCase().includes(texto) ||
          p.proveedor.nombre.toLowerCase().includes(texto),
      )
      .map((p) => ({ ...p, Id: p.id }));
  }, [data, search]);

  const chipEstado = (p: PedidoTiendaDto) => (
    <div className="flex flex-col items-start gap-0.5">
      <Chip size="sm" variant="flat" color={colorEstadoPedido(p.estado)}>
        {p.estado === "RECHAZADO" && p.motivoRechazo
          ? `${p.estadoTexto}: ${p.motivoRechazo}`
          : p.estadoTexto}
      </Chip>
      {p.reservaVencida && (
        <span className="text-xs font-bold text-amber-700">{TEXTO_RESERVA_VENCIDA}</span>
      )}
      {p.hayAReponer && <span className="text-xs font-medium text-amber-700">Con artículos a reponer</span>}
      {estaSinConfirmar(p) && (
        <Chip
          size="sm"
          variant="flat"
          color="warning"
          data-testid={`sin-confirmar-${p.id}`}
        >
          {TEXTO_SIN_CONFIRMAR}
        </Chip>
      )}
      {p.estadoDiferencia && (
        <Chip
          size="sm"
          variant="dot"
          color={colorEstadoDiferencia(p.estadoDiferencia)}
          data-testid={`diferencia-${p.id}`}
        >
          {textoEstadoDiferencia(p.estadoDiferencia)}
        </Chip>
      )}
    </div>
  );

  const acciones = (p: PedidoTiendaDto) => (
    <div className="flex items-center justify-center gap-1">
      <Tooltip content="Ver el pedido">
        <Button
          as={Link}
          href={`/compras/marketplace/pedidos/${p.id}`}
          isIconOnly
          size="sm"
          variant="light"
          aria-label={`Ver el pedido ${p.numeroTexto}`}
        >
          <Eye size={18} className="text-default-500" />
        </Button>
      </Tooltip>
      <BotonRepetirPedido
        soloIcono
        pedidoId={p.id}
        numeroTexto={p.numeroTexto}
        proveedorId={p.proveedor.id}
        proveedorNombre={p.proveedor.nombre}
      />
    </div>
  );

  const renderCell = useCallback((item: FilaPedido, columnKey: Key) => {
    switch (columnKey) {
      case "numero":
        return (
          <div className="flex flex-col">
            <span className="text-sm font-bold text-slate-800">{item.numeroTexto}</span>
            <span className="text-xs text-slate-400">{textoArticulos(item.cantidadRenglones)}</span>
          </div>
        );
      case "fecha":
        return formatearFechaHora(item.fechaCreacion);
      case "proveedor":
        return item.proveedor.nombre;
      case "estado":
        return chipEstado(item);
      case "entrega":
        return (
          <div className="flex flex-col">
            <span>{textoFormaEntrega(item.formaEntrega)}</span>
            {item.entrega?.texto && (
              <span data-testid={`fecha-entrega-${item.id}`} className="text-xs text-slate-500">
                {item.entrega.texto}
              </span>
            )}
          </div>
        );
      case "total":
        return <span className="font-bold">{formatearPesos(item.total)}</span>;
      case "acciones":
        return acciones(item);
      default:
        return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderCards = useCallback(
    (item: FilaPedido) => (
      <article
        data-testid={`tarjeta-pedido-${item.id}`}
        className="flex h-full flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <Link
              href={`/compras/marketplace/pedidos/${item.id}`}
              className="font-extrabold text-[#0066FF] hover:underline"
            >
              {item.numeroTexto}
            </Link>
            <p className="text-xs text-slate-500">{item.proveedor.nombre}</p>
          </div>
          <span className="font-extrabold text-slate-800">{formatearPesos(item.total)}</span>
        </div>
        {chipEstado(item)}
        <p className="text-xs text-slate-400">
          {formatearFechaHora(item.fechaCreacion)} · {textoFormaEntrega(item.formaEntrega)}
        </p>
        {item.entrega?.texto && (
          <p data-testid={`fecha-entrega-${item.id}`} className="text-xs font-medium text-slate-600">
            {item.entrega.texto}
          </p>
        )}
        <div className="mt-auto flex justify-end">{acciones(item)}</div>
      </article>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const filtros = (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Select
        aria-label="Filtrar por estado"
        className="sm:w-[220px]"
        size="sm"
        selectedKeys={[filtroEstado]}
        disallowEmptySelection
        onSelectionChange={(claves) => {
          setFiltroEstado(String([...claves][0] ?? "todos"));
          setPage(1);
        }}
        classNames={{ trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9" }}
      >
        {[
          <SelectItem key="todos">Todos los estados</SelectItem>,
          ...ESTADOS_FILTRO_PEDIDO.map((e) => <SelectItem key={e.clave}>{e.texto}</SelectItem>),
        ]}
      </Select>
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
    </div>
  );

  return (
    <div className="flex w-full flex-1 flex-col gap-3">
      <GenericTable<FilaPedido>
        data={filas}
        columns={columns}
        isLoading={isLoading}
        isError={isError}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar en esta página por número o proveedor..."
        page={data?.pagination.page ?? page}
        onPageChange={setPage}
        paginationMeta={
          data?.pagination ?? { total: 0, page, limit, totalPages: 1 }
        }
        limit={limit}
        onLimitChange={(valor) => {
          setLimit(valor);
          setPage(1);
        }}
        isRefreshing={isFetching}
        onRefresh={() => {
          void refetch();
        }}
        renderCell={renderCell}
        onRowClick={(item) => router.push(`/compras/marketplace/pedidos/${item.id}`)}
        emptyText={
          isError && error instanceof Error
            ? error.message
            : "Todavía no hiciste pedidos. Armá uno desde el catálogo de tus proveedores."
        }
        extraRightContent={filtros}
        defaultVisibleUidsMobile={["numero", "proveedor", "estado", "acciones"]}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        renderCards={renderCards}
      />
    </div>
  );
}
