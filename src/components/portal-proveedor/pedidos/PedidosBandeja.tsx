"use client";

/**
 * Bandeja de pedidos del proveedor (SPEC-PROV-005, §5.4; SPEC-PROV-006, D11, §5.4): cinco
 * pestañas (En revisión, destacada y con su motivo; Pendientes; Facturados; Rechazados;
 * Cancelados), filtros por origen y cliente, búsqueda por número o cliente, la columna
 * "Entrega" (reparto o retiro) y, en Pendientes, "Reserva vence" y el filtro "Por vencer hoy".
 * SPEC-PROV-007 (D8, §5.4): columnas "Entrega estimada" y "Zona", filtro por zona y orden por
 * fecha de entrega (los hace el servidor, así vale para todas las páginas).
 * "Nuevo pedido" lleva al pedido interno (D10). Cada fila lleva al detalle.
 * SPEC-PROV-008 (D5 a D7): cuatro pestañas más para lo que sigue a facturar: En reparto, Entregados
 * (entregados y entregados parcial), No entregados y Anulados.
 * SPEC-PROV-009 (D11, §5.4): el filtro "Con diferencias" (en todas las pestañas) y la marca
 * "Diferencia informada" en la fila de un pedido con una diferencia sin resolver.
 * SPEC-CALLE-002 (§5.4): el origen "Preventista: Juan" y el filtro por preventista.
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Chip, Select, SelectItem } from "@heroui/react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Eye,
  PackageCheck,
  PackageX,
  Receipt,
  Store,
  Truck,
  XCircle,
} from "lucide-react";
import CrudPageTabs, { type CrudTabItem } from "@/components/shared/CrudPageTabs";
import GenericCrud from "@/components/shared/GenericCrud";
import { useCurrency } from "@/hooks/useCurrency";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { usePreventistas } from "@/components/portal-proveedor/preventa/usePreventa";
import { modulosActivos } from "@/lib/tenant/modulos";
import { useUserStore } from "@/store/useUserStore";
import { useZonasActivas } from "@/components/portal-proveedor/reparto/useReparto";
import { BuscadorCliente, type ClienteElegido } from "./BuscadorCliente";
import { EstadoPedidoChip } from "./EstadoPedidoChip";
import {
  TEXTO_FORMA_ENTREGA,
  TEXTO_MOTIVO_REVISION,
  TEXTO_ORIGEN,
  formatearDiaMes,
  formatearFechaHora,
  textoEntregaCorto,
  textoOrigen,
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
  { uid: "fechaEntrega", name: "ENTREGA ESTIMADA" },
  { uid: "zona", name: "ZONA" },
  { uid: "total", name: "TOTAL" },
  { uid: "reserva", name: "RESERVA VENCE" },
  { uid: "fecha", name: "FECHA" },
  { uid: "acciones", name: "ACCIONES" },
];

const ORIGENES = Object.keys(TEXTO_ORIGEN) as OrigenPedido[];

/** Orden de la bandeja: por defecto, los más nuevos primero; o por fecha de entrega (sin fecha, al final). */
type OrdenPedidos = "RECIENTES" | "ENTREGA_ASC" | "ENTREGA_DESC";

const TEXTO_ORDEN: Record<OrdenPedidos, string> = {
  RECIENTES: "Más recientes primero",
  ENTREGA_ASC: "Entrega más próxima primero",
  ENTREGA_DESC: "Entrega más lejana primero",
};

interface Filtros {
  origen: OrigenPedido | null;
  cliente: ClienteElegido | null;
  /** Zona de reparto (SPEC-PROV-007). */
  zonaId: number | null;
  /** Quién tomó el pedido en la calle (SPEC-CALLE-002). */
  preventistaId: number | null;
  orden: OrdenPedidos;
  /** Solo en Pendientes: los pedidos cuya reserva vence hoy (D12). */
  porVencerHoy: boolean;
  /** Los pedidos con una diferencia de la tienda sin resolver (SPEC-PROV-009, D11). */
  conDiferencias: boolean;
}

const SIN_FILTROS: Filtros = {
  origen: null,
  cliente: null,
  zonaId: null,
  preventistaId: null,
  orden: "RECIENTES",
  porVencerHoy: false,
  conDiferencias: false,
};

/** Los preventistas para filtrar: con la preventa apagada o sin su permiso, ninguno. */
function usePreventistasParaFiltrar() {
  const activa = useUserStore((s) => modulosActivos(s.tenant).includes("PREVENTA"));
  const puedeVer = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("preventa:get"),
  );
  return usePreventistas(activa && puedeVer).data?.data ?? [];
}

/** Filtros por origen y cliente (los mismos en todas las pestañas). */
function FiltrosPedidos({
  estado,
  filtros,
  onChange,
}: {
  estado: EstadoPedido;
  filtros: Filtros;
  onChange: (f: Filtros) => void;
}) {
  // Sin permiso de reparto (o sin zonas) no hay nada para filtrar y el filtro no se ofrece
  const { data: zonas = [] } = useZonasActivas();
  const preventistas = usePreventistasParaFiltrar();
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
      {zonas.length > 0 && (
        <Select
          aria-label="Filtrar por zona"
          placeholder="Todas las zonas"
          size="sm"
          variant="bordered"
          className="w-48"
          selectedKeys={filtros.zonaId !== null ? [String(filtros.zonaId)] : []}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            onChange({ ...filtros, zonaId: clave ? Number(clave) : null });
          }}
        >
          {zonas.map((z) => (
            <SelectItem key={String(z.id)}>{z.nombre}</SelectItem>
          ))}
        </Select>
      )}
      {preventistas.length > 0 && (
        <Select
          aria-label="Filtrar por preventista"
          placeholder="Todos los preventistas"
          size="sm"
          variant="bordered"
          className="w-52"
          selectedKeys={filtros.preventistaId !== null ? [String(filtros.preventistaId)] : []}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            onChange({ ...filtros, preventistaId: clave ? Number(clave) : null });
          }}
        >
          {preventistas.map((p) => (
            <SelectItem key={String(p.id)}>{p.nombre}</SelectItem>
          ))}
        </Select>
      )}
      <Select
        aria-label="Ordenar por"
        size="sm"
        variant="bordered"
        className="w-56"
        disallowEmptySelection
        selectedKeys={[filtros.orden]}
        onSelectionChange={(keys) => {
          const clave = [...keys][0];
          if (clave) onChange({ ...filtros, orden: String(clave) as OrdenPedidos });
        }}
      >
        {(Object.keys(TEXTO_ORDEN) as OrdenPedidos[]).map((o) => (
          <SelectItem key={o}>{TEXTO_ORDEN[o]}</SelectItem>
        ))}
      </Select>
      <div className="w-64">
        <BuscadorCliente
          value={filtros.cliente}
          onChange={(cliente) => onChange({ ...filtros, cliente })}
          etiqueta="Filtrar por cliente"
        />
      </div>
      {estado === "PENDIENTE" && (
        <Button
          size="sm"
          variant={filtros.porVencerHoy ? "solid" : "bordered"}
          color={filtros.porVencerHoy ? "warning" : "default"}
          aria-pressed={filtros.porVencerHoy}
          onPress={() => onChange({ ...filtros, porVencerHoy: !filtros.porVencerHoy })}
        >
          Por vencer hoy
        </Button>
      )}
      <Button
        size="sm"
        variant={filtros.conDiferencias ? "solid" : "bordered"}
        color={filtros.conDiferencias ? "warning" : "default"}
        aria-pressed={filtros.conDiferencias}
        startContent={<PackageX size={14} aria-hidden />}
        onPress={() => onChange({ ...filtros, conDiferencias: !filtros.conDiferencias })}
      >
        Con diferencias
      </Button>
      {(filtros.origen ||
        filtros.cliente ||
        filtros.zonaId !== null ||
        filtros.preventistaId !== null ||
        filtros.orden !== "RECIENTES" ||
        filtros.conDiferencias ||
        (estado === "PENDIENTE" && filtros.porVencerHoy)) && (
        <Button size="sm" variant="light" onPress={() => onChange(SIN_FILTROS)}>
          Limpiar filtros
        </Button>
      )}
    </div>
  );
}

/** Tabla de una pestaña: los pedidos de un estado. */
function TablaPedidos({
  estado,
  tambien = [],
  filtros,
  onFiltros,
}: {
  estado: EstadoPedido;
  /** Otros estados que entran en la misma pestaña (la API acepta una lista separada por comas). */
  tambien?: EstadoPedido[];
  filtros: Filtros;
  onFiltros: (f: Filtros) => void;
}) {
  const router = useRouter();
  const currency = useCurrency();
  const { puedeEscribir } = usePermisoPedidos();
  // La reserva solo existe en los pendientes (D11)
  const columnas = estado === "PENDIENTE" ? COLUMNAS : COLUMNAS.filter((c) => c.uid !== "reserva");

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
        columns={columnas}
        showNewButton={puedeEscribir}
        newButtonText="Nuevo pedido"
        onNewClick={() => router.push("/portal-proveedor/pedidos/new")}
        showEditInPreview={false}
        getApiExtraParams={() => ({
          estado: [estado, ...tambien].join(","),
          ...(filtros.origen ? { origen: filtros.origen } : {}),
          ...(filtros.cliente ? { clienteId: filtros.cliente.id } : {}),
          ...(filtros.zonaId !== null ? { zonaId: filtros.zonaId } : {}),
          ...(filtros.preventistaId !== null ? { preventistaId: filtros.preventistaId } : {}),
          ...(filtros.orden !== "RECIENTES"
            ? { sortBy: "fechaEntrega", sortOrder: filtros.orden === "ENTREGA_ASC" ? "asc" : "desc" }
            : {}),
          ...(estado === "PENDIENTE" && filtros.porVencerHoy ? { porVencerHoy: true } : {}),
          ...(filtros.conDiferencias ? { conDiferencias: true } : {}),
        })}
        toolbarExtraContent={<FiltrosPedidos estado={estado} filtros={filtros} onChange={onFiltros} />}
        exportConfig={{
          filename: `pedidos-${estado.toLowerCase().replace(/_/g, "-")}`,
          columns: [
            { key: "Pedido", header: "Pedido" },
            { key: "Cliente", header: "Cliente" },
            { key: "Origen", header: "Origen" },
            { key: "Estado", header: "Estado" },
            { key: "Entrega", header: "Entrega" },
            { key: "EntregaEstimada", header: "Entrega estimada" },
            { key: "Zona", header: "Zona" },
            { key: "Total", header: "Total" },
            { key: "Fecha", header: "Fecha" },
          ],
          mapItem: (p) => ({
            Pedido: p.numeroTexto,
            Cliente: p.cliente.nombre,
            Origen: textoOrigen(p),
            Estado: p.estadoTexto,
            Entrega: TEXTO_FORMA_ENTREGA[p.formaEntrega],
            EntregaEstimada: textoEntregaCorto(p.entrega),
            Zona: p.entrega?.zonaNombre ?? "",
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
              return <span className="text-sm text-slate-600">{textoOrigen(item)}</span>;
            case "estado":
              return (
                <div className="flex flex-col items-start gap-1">
                  <EstadoPedidoChip estado={item.estado} entregado={item.entregadoEnCalle} />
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
                  {item.estadoDiferencia === "INFORMADA" && (
                    <Chip
                      size="sm"
                      variant="flat"
                      color="warning"
                      data-testid={`diferencia-informada-${item.id}`}
                      startContent={<AlertTriangle size={12} aria-hidden />}
                      classNames={{ base: "h-auto py-0.5", content: "whitespace-normal text-[11px]" }}
                    >
                      Diferencia informada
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
            case "fechaEntrega":
              return <span className="text-sm text-slate-600">{textoEntregaCorto(item.entrega)}</span>;
            case "zona":
              return <span className="text-sm text-slate-600">{item.entrega?.zonaNombre ?? "—"}</span>;
            case "total":
              return (
                <span className="text-sm font-semibold text-slate-800">{formatCurrency(item.total, currency)}</span>
              );
            case "reserva":
              if (item.reservaVencida) {
                return <span className="text-sm font-bold text-red-600">Vencida</span>;
              }
              return (
                <span className="text-sm text-slate-600">
                  {item.reservaVenceEn ? formatearDiaMes(item.reservaVenceEn) : "—"}
                </span>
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
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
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
      key: "facturados",
      title: "Facturados",
      icon: <Receipt size={18} aria-hidden />,
      headerTitle: "Pedidos facturados",
      headerDescription: "Pedidos que ya tienen su factura: lo pedido frente a lo facturado.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="FACTURADO" filtros={filtros} onFiltros={setFiltros} />,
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
    {
      key: "en-reparto",
      title: "En reparto",
      icon: <Truck size={18} aria-hidden />,
      headerTitle: "Pedidos en reparto",
      headerDescription: "Pedidos que salieron en una carga y esperan el resultado de la entrega.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="EN_REPARTO" filtros={filtros} onFiltros={setFiltros} />,
    },
    {
      key: "entregados",
      title: "Entregados",
      icon: <PackageCheck size={18} aria-hidden />,
      headerTitle: "Pedidos entregados",
      headerDescription: "Pedidos entregados, completos o en parte (con su nota de crédito por la diferencia).",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: (
        <TablaPedidos estado="ENTREGADO" tambien={["ENTREGADO_PARCIAL"]} filtros={filtros} onFiltros={setFiltros} />
      ),
    },
    {
      key: "no-entregados",
      title: "No entregados",
      icon: <PackageX size={18} aria-hidden />,
      headerTitle: "Pedidos no entregados",
      headerDescription: "Pedidos que no se pudieron entregar: vuelven a \"Para entregar\" o se anulan.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="NO_ENTREGADO" filtros={filtros} onFiltros={setFiltros} />,
    },
    {
      key: "anulados",
      title: "Anulados",
      icon: <Ban size={18} aria-hidden />,
      headerTitle: "Pedidos anulados",
      headerDescription: "Pedidos facturados que no se entregaron y se acreditaron con una nota de crédito.",
      headerIcon: <ClipboardList size={22} aria-hidden />,
      children: <TablaPedidos estado="ANULADO" filtros={filtros} onFiltros={setFiltros} />,
    },
  ];

  return <CrudPageTabs tabs={tabs} ariaLabel="Pedidos de clientes" />;
}
