"use client";

/**
 * Bandeja de pedidos del proveedor (SPEC-PROV-005, §5.4): cuatro pestañas (En revisión,
 * destacada y con su motivo; Pendientes; Rechazados; Cancelados), filtros por origen y
 * cliente, búsqueda por número o cliente y la columna "Entrega" (reparto o retiro).
 * "Nuevo pedido" lleva al pedido interno (D10). Cada fila lleva al detalle.
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Chip, Select, SelectItem } from "@heroui/react";
import { AlertTriangle, Ban, CheckCircle2, ClipboardList, Eye, Store, Truck, XCircle } from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import GenericCrud from "@/components/shared/GenericCrud";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { BuscadorCliente, type ClienteElegido } from "./BuscadorCliente";
import { EstadoPedidoChip } from "./EstadoPedidoChip";
import {
  TEXTO_FORMA_ENTREGA,
  TEXTO_MOTIVO_REVISION,
  TEXTO_ORIGEN,
  formatearFechaHora,
  type EstadoPedido,
  type OrigenPedido,
  type PedidoFila,
  type PedidoRow,
} from "./tipos";
import { PEDIDOS_QUERY_KEY, usePermisoPedidos, useResumenPedidos } from "./usePedidosProveedor";

const aFilas = (data: unknown): PedidoRow[] =>
  Array.isArray(data) ? data.map((p: PedidoFila) => ({ ...p, Id: p.id })) : [];

const COLUMNAS = [
  { uid: "numero", name: "PEDIDO" },
  { uid: "cliente", name: "CLIENTE" },
  { uid: "origen", name: "ORIGEN" },
  { uid: "estado", name: "ESTADO" },
  { uid: "entrega", name: "ENTREGA" },
  { uid: "total", name: "TOTAL" },
  { uid: "fecha", name: "FECHA" },
  { uid: "acciones", name: "ACCIONES" },
];

const ORIGENES = Object.keys(TEXTO_ORIGEN) as OrigenPedido[];

interface Filtros {
  origen: OrigenPedido | null;
  cliente: ClienteElegido | null;
}

/** Filtros por origen y cliente (los mismos en todas las pestañas). */
function FiltrosPedidos({
  filtros,
  onChange,
}: {
  filtros: Filtros;
  onChange: (f: Filtros) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="Filtrar por origen"
        placeholder="Todos los orígenes"
        size="sm"
        variant="bordered"
        className="w-48"
        selectedKeys={filtros.origen ? [filtros.origen] : []}
        onSelectionChange={(keys) => {
          const clave = [...keys][0];
          onChange({ ...filtros, origen: clave ? (String(clave) as OrigenPedido) : null });
        }}
      >
        {ORIGENES.map((o) => (
          <SelectItem key={o}>{TEXTO_ORIGEN[o]}</SelectItem>
        ))}
      </Select>
      <div className="w-64">
        <BuscadorCliente
          value={filtros.cliente}
          onChange={(cliente) => onChange({ ...filtros, cliente })}
          etiqueta="Filtrar por cliente"
        />
      </div>
      {(filtros.origen || filtros.cliente) && (
        <Button size="sm" variant="light" onPress={() => onChange({ origen: null, cliente: null })}>
          Limpiar filtros
        </Button>
      )}
    </div>
  );
}

/** Tabla de una pestaña: los pedidos de un estado. */
function TablaPedidos({
  estado,
  filtros,
  onFiltros,
}: {
  estado: EstadoPedido;
  filtros: Filtros;
  onFiltros: (f: Filtros) => void;
}) {
  const router = useRouter();
  const currency = useCurrency();
  const { puedeEscribir } = usePermisoPedidos();

  return (
    <div className="flex flex-col gap-3">
      {estado === "EN_REVISION" && (
        <div
          role="note"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900"
        >
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p className="text-sm">
            Estos pedidos esperan tu decisión y todavía no tienen nada reservado. Aceptá el pedido para
            reservar lo que haya, o rechazalo con un motivo.
          </p>
        </div>
      )}
      <GenericCrud<PedidoRow>
        apiPath="/api/portal-proveedor/pedidos"
        queryKey={PEDIDOS_QUERY_KEY}
        searchPlaceholder="Buscar por número (PED-000123) o cliente..."
        transformer={aFilas}
        columns={COLUMNAS}
        showNewButton={puedeEscribir}
        newButtonText="Nuevo pedido"
        onNewClick={() => router.push("/portal-proveedor/pedidos/new")}
        showEditInPreview={false}
        getApiExtraParams={() => ({
          estado,
          ...(filtros.origen ? { origen: filtros.origen } : {}),
          ...(filtros.cliente ? { clienteId: filtros.cliente.id } : {}),
        })}
        toolbarExtraContent={<FiltrosPedidos filtros={filtros} onChange={onFiltros} />}
        exportConfig={{
          filename: `pedidos-${estado.toLowerCase().replace(/_/g, "-")}`,
          columns: [
            { key: "Pedido", header: "Pedido" },
            { key: "Cliente", header: "Cliente" },
            { key: "Origen", header: "Origen" },
            { key: "Estado", header: "Estado" },
            { key: "Entrega", header: "Entrega" },
            { key: "Total", header: "Total" },
            { key: "Fecha", header: "Fecha" },
          ],
          mapItem: (p) => ({
            Pedido: p.numeroTexto,
            Cliente: p.cliente.nombre,
            Origen: TEXTO_ORIGEN[p.origen],
            Estado: p.estadoTexto,
            Entrega: TEXTO_FORMA_ENTREGA[p.formaEntrega],
            Total: p.total,
            Fecha: formatearFechaHora(p.fecha),
          }),
        }}
        printConfig={{ title: "Pedidos", orientation: "landscape" }}
        renderCell={(item, columnKey) => {
          switch (columnKey) {
            case "numero":
              return (
                <Link
                  href={`/portal-proveedor/pedidos/${item.id}`}
                  className="font-bold text-[#0066FF] hover:underline"
                >
                  {item.numeroTexto}
                </Link>
              );
            case "cliente":
              return (
                <div className="flex min-w-[140px] flex-col">
                  <span className="font-semibold text-slate-800">{item.cliente.nombre}</span>
                  {item.tienda && <span className="text-[11px] text-slate-400">{item.tienda.nombre}</span>}
                </div>
              );
            case "origen":
              return <span className="text-sm text-slate-600">{TEXTO_ORIGEN[item.origen]}</span>;
            case "estado":
              return (
                <div className="flex flex-col items-start gap-1">
                  <EstadoPedidoChip estado={item.estado} />
                  {item.estado === "EN_REVISION" && item.motivoRevision && (
                    <Chip
                      size="sm"
                      variant="flat"
                      color="warning"
                      classNames={{ base: "h-auto py-0.5", content: "whitespace-normal text-[11px]" }}
                    >
                      {TEXTO_MOTIVO_REVISION[item.motivoRevision]}
                    </Chip>
                  )}
                </div>
              );
            case "entrega":
              return (
                <span className="inline-flex items-center gap-1.5 text-sm text-slate-600">
                  {item.formaEntrega === "RETIRO" ? (
                    <Store size={14} aria-hidden />
                  ) : (
                    <Truck size={14} aria-hidden />
                  )}
                  {TEXTO_FORMA_ENTREGA[item.formaEntrega]}
                </span>
              );
            case "total":
              return (
                <span className="text-sm font-semibold text-slate-800">{formatCurrency(item.total, currency)}</span>
              );
            case "fecha":
              return <span className="text-sm text-slate-600">{formatearFechaHora(item.fecha)}</span>;
            case "acciones":
              return (
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="flat"
                    startContent={<Eye size={14} aria-hidden />}
                    onPress={() => router.push(`/portal-proveedor/pedidos/${item.id}`)}
                    aria-label={`Ver pedido ${item.numeroTexto}`}
                  >
                    {estado === "EN_REVISION" ? "Revisar" : "Ver"}
                  </Button>
                </div>
              );
            default:
              return null;
          }
        }}
      />
    </div>
  );
}

export function PedidosBandeja() {
  const [filtros, setFiltros] = useState<Filtros>({ origen: null, cliente: null });
  const { data: resumen } = useResumenPedidos();
  const enRevision = resumen?.enRevision ?? 0;

  const tabs: CrudTabItem[] = [
    {
      key: "en-revision",
      title: enRevision > 0 ? `En revisión (${enRevision})` : "En revisión",
      icon: <AlertTriangle size={18} className="text-amber-500" aria-hidden />,
      headerTitle: "Pedidos en revisión",
      headerDescription: "Pedidos de tus clientes que esperan que los aceptes o los rechaces.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="EN_REVISION" filtros={filtros} onFiltros={setFiltros} />,
    },
    {
      key: "pendientes",
      title: "Pendientes",
      icon: <CheckCircle2 size={18} aria-hidden />,
      headerTitle: "Pedidos pendientes",
      headerDescription: "Pedidos aceptados, con la mercadería reservada, listos para preparar.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="PENDIENTE" filtros={filtros} onFiltros={setFiltros} />,
    },
    {
      key: "rechazados",
      title: "Rechazados",
      icon: <XCircle size={18} aria-hidden />,
      headerTitle: "Pedidos rechazados",
      headerDescription: "Pedidos que rechazaste. La tienda ve el motivo.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="RECHAZADO" filtros={filtros} onFiltros={setFiltros} />,
    },
    {
      key: "cancelados",
      title: "Cancelados",
      icon: <Ban size={18} aria-hidden />,
      headerTitle: "Pedidos cancelados",
      headerDescription: "Pedidos que canceló la tienda antes de que se prepararan.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="CANCELADO" filtros={filtros} onFiltros={setFiltros} />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Pedidos de clientes" />;
}
