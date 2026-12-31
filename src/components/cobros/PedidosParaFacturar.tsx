"use client";

/**
 * Pestaña "Pedidos para facturar" de Caja › Cobros (SPEC-PROV-006, D14, PD7): los pedidos B2B
 * pendientes o en revisión cuyo depósito es la sucursal activa. "Facturar" abre el POS en modo
 * pedido (`/ventas?pedido={id}&desde=caja`). Solo la ve un comercio proveedor.
 */
import React, { Key, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Button, Chip } from "@heroui/react";
import { Receipt } from "lucide-react";
import GenericTable, { Column } from "@/components/shared/GenericTable";
import { useDebounce } from "@/hooks/useDebounce";
import { TEXTO_CONDICION_PAGO, TEXTO_ORIGEN, formatearDiaMes } from "@/components/portal-proveedor/pedidos/tipos";
import type { CondicionPago, OrigenPedido } from "@/components/portal-proveedor/pedidos/tipos";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { useCurrency } from "@/hooks/useCurrency";
import { fechaArgentina } from "@/lib/utils/rangoFechas";

/** Fila de `GET /api/caja/pedidos-para-facturar`. */
interface PedidoParaFacturar {
  id: number;
  numeroTexto: string;
  /** Nombre del cliente (acepta también un objeto con `nombreCliente`/`nombre`). */
  cliente: string | { nombreCliente?: string; nombre?: string };
  origen: OrigenPedido;
  total: number;
  condicionPago: CondicionPago;
  formaEntrega: string;
  estado: string;
  fechaCreacion: string;
  reservaVenceEn: string | null;
  reservaVencida: boolean;
  /** Ya lo entregó un preventista (SPEC-CALLE-002 D9): solo falta la factura. */
  entregado?: { por: string; fecha: string | null; cobrado: number };
}

/** "Entregado hoy", "Entregado hace 3 días": lo que lleva sin factura. */
function textoEntregado(fecha: string | null): string {
  if (!fecha) return "Entregado";
  const dia = (d: Date) => Date.parse(fechaArgentina(d));
  const dias = Math.round((dia(new Date()) - dia(new Date(fecha))) / 86_400_000);
  if (dias <= 0) return "Entregado hoy";
  return dias === 1 ? "Entregado ayer" : `Entregado hace ${dias} días`;
}

type PedidoRow = PedidoParaFacturar & { Id: number };

const COLUMNAS: Column[] = [
  { uid: "pedido", name: "Pedido" },
  { uid: "cliente", name: "Cliente" },
  { uid: "origen", name: "Origen" },
  { uid: "total", name: "Total", align: "end" },
  { uid: "condicion", name: "Condición" },
  { uid: "reserva", name: "Reserva" },
  { uid: "acciones", name: "" },
];

const LIMITE = 20;

function nombreDelCliente(c: PedidoParaFacturar["cliente"]): string {
  if (typeof c === "string") return c;
  return c?.nombreCliente ?? c?.nombre ?? "—";
}

async function fetchPedidos(q: string, page: number) {
  const params = new URLSearchParams({ page: String(page), limit: String(LIMITE) });
  if (q) params.set("q", q);
  const res = await fetch(`/api/caja/pedidos-para-facturar?${params}`, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const mensaje = body?.error?.message;
    throw new Error(typeof mensaje === "string" && mensaje ? mensaje : "No se pudieron cargar los pedidos");
  }
  return (await res.json()) as {
    data: PedidoParaFacturar[];
    pagination: { total: number; page: number; limit: number; totalPages: number };
  };
}

export function PedidosParaFacturar() {
  const router = useRouter();
  const currency = useCurrency();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounce(search.trim(), 300);

  useEffect(() => {
    setPage(1);
  }, [q]);

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["caja-pedidos-para-facturar", q, page],
    // Al volver del POS, el pedido facturado tiene que salir de la lista
    refetchOnMount: true,
    queryFn: () => fetchPedidos(q, page),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });

  const rows: PedidoRow[] = useMemo(() => (data?.data ?? []).map((p) => ({ ...p, Id: p.id })), [data]);
  const paginationMeta = data?.pagination ?? { total: 0, page: 1, limit: LIMITE, totalPages: 1 };

  const renderCell = (item: PedidoRow, columnKey: Key): React.ReactNode => {
    switch (String(columnKey)) {
      case "pedido":
        return (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-slate-800">{item.numeroTexto}</p>
            {item.entregado && (
              <Chip size="sm" variant="flat" color="warning">
                {textoEntregado(item.entregado.fecha)}
              </Chip>
            )}
            {item.estado === "EN_REVISION" && (
              <Chip size="sm" variant="flat" color="warning">
                En revisión
              </Chip>
            )}
          </div>
        );
      case "cliente":
        return <p className="truncate text-xs text-slate-600">{nombreDelCliente(item.cliente)}</p>;
      case "origen":
        return (
          <p className="text-xs text-slate-600">
            {TEXTO_ORIGEN[item.origen] ?? item.origen}
            {item.origen === "AUTOVENTA" && item.entregado && ` · ${item.entregado.por}`}
          </p>
        );
      case "total":
        return <p className="text-right text-sm font-bold text-slate-900">{formatCurrency(item.total, currency)}</p>;
      case "condicion":
        return (
          <p className="text-xs text-slate-600">{TEXTO_CONDICION_PAGO[item.condicionPago] ?? item.condicionPago}</p>
        );
      case "reserva":
        if (item.entregado) {
          return (
            <span className="text-xs text-slate-600">
              {item.entregado.cobrado > 0
                ? `Cobró ${item.entregado.por}: ${formatCurrency(item.entregado.cobrado, currency)}`
                : `Lo entregó ${item.entregado.por}, sin cobrar`}
            </span>
          );
        }
        if (item.reservaVencida) return <span className="text-xs font-bold text-red-600">Vencida</span>;
        return (
          <span className="text-xs text-slate-600">
            {item.reservaVenceEn ? `Vence ${formatearDiaMes(item.reservaVenceEn)}` : "—"}
          </span>
        );
      case "acciones":
        return (
          <Button
            size="sm"
            className="h-8 gap-1 rounded-xl bg-[#FF6100] text-xs font-bold text-white"
            startContent={<Receipt size={12} aria-hidden />}
            aria-label={`Facturar ${item.numeroTexto}`}
            onPress={() => router.push(`/ventas?pedido=${item.id}&desde=caja`)}
          >
            Facturar
          </Button>
        );
      default:
        return null;
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {isError && (
        <p role="alert" className="text-sm text-red-600">
          {error instanceof Error ? error.message : "No se pudieron cargar los pedidos"}
        </p>
      )}
      <GenericTable
        data={rows}
        columns={COLUMNAS}
        renderCell={renderCell}
        isLoading={isLoading}
        isError={isError}
        emptyText="No hay pedidos para facturar en esta sucursal"
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por número (PED-000123) o cliente..."
        page={page}
        onPageChange={setPage}
        paginationMeta={paginationMeta}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        printConfig={{ title: "Pedidos para facturar" }}
      />
    </div>
  );
}
