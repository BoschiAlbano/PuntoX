"use client";

/**
 * Pestaña "Pendientes de entregas" de Caja › Cobros (SPEC-PROV-008, D15, CAJA-6, PD9): las NC por
 * emitir y los cobros por registrar que quedaron para la caja del depósito (la sucursal activa)
 * porque quien marcó la parada no podía usarla. "Resolver" los emite o los registra con la caja
 * abierta; una NC de una factura sin CAE muestra "Esperando ARCA" y no se puede resolver todavía.
 * Solo la ve un comercio proveedor.
 */
import React, { Key, useMemo, useState } from "react";
import { Button, Chip } from "@heroui/react";
import { CheckCircle2, FileMinus2, Wallet } from "lucide-react";
import GenericTable, { Column } from "@/components/shared/GenericTable";
import { useCaja } from "@/hooks/useCaja";
import {
  TITULO_PENDIENTE,
  textoDePendiente,
  type PendienteCajaDto,
} from "@/components/portal-proveedor/pedidos/entrega";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { ResolverPendienteModal } from "./ResolverPendienteModal";
import { LIMITE_PENDIENTES, usePendientesEntregas } from "./usePendientesEntregas";

type PendienteRow = PendienteCajaDto & { Id: number };

const COLUMNAS: Column[] = [
  { uid: "tipo", name: "Pendiente" },
  { uid: "pedido", name: "Pedido" },
  { uid: "cliente", name: "Cliente" },
  { uid: "detalle", name: "Detalle" },
  { uid: "fecha", name: "Desde" },
  { uid: "acciones", name: "" },
];

export function PendientesDeEntregas() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [resolviendo, setResolviendo] = useState<PendienteCajaDto | null>(null);
  const { isCajaAbierta } = useCaja({ enableCaja: true });
  const { data, isLoading, isFetching, isError, error, refetch } = usePendientesEntregas(page);

  const rows: PendienteRow[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.data ?? [])
      .filter(
        (p) =>
          !q ||
          p.numeroPedido.toLowerCase().includes(q) ||
          p.cliente.toLowerCase().includes(q) ||
          TITULO_PENDIENTE[p.tipo].toLowerCase().includes(q),
      )
      .map((p) => ({ ...p, Id: p.id }));
  }, [data, search]);
  const paginationMeta = data?.pagination ?? { total: 0, page: 1, limit: LIMITE_PENDIENTES, totalPages: 1 };

  const renderCell = (item: PendienteRow, columnKey: Key): React.ReactNode => {
    switch (String(columnKey)) {
      case "tipo":
        return (
          <div className="flex flex-col items-start gap-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              {item.tipo === "COBRO_POR_REGISTRAR" ? (
                <Wallet size={13} className="text-amber-500" aria-hidden />
              ) : (
                <FileMinus2 size={13} className="text-amber-500" aria-hidden />
              )}
              {TITULO_PENDIENTE[item.tipo]}
            </span>
            {item.esperaArca && (
              <Chip size="sm" variant="flat" color="warning" data-testid={`espera-arca-${item.id}`}>
                Esperando ARCA
              </Chip>
            )}
          </div>
        );
      case "pedido":
        return <p className="text-xs font-bold text-slate-800">{item.numeroPedido}</p>;
      case "cliente":
        return <p className="truncate text-xs text-slate-600">{item.cliente}</p>;
      case "detalle":
        return <p className="max-w-[320px] text-xs text-slate-600">{textoDePendiente(item)}</p>;
      case "fecha":
        return <p className="text-xs text-slate-500">{formatearFechaHora(item.fechaCreacion)}</p>;
      case "acciones":
        return (
          <Button
            size="sm"
            className="h-8 gap-1 rounded-xl bg-[#FF6100] text-xs font-bold text-white"
            startContent={<CheckCircle2 size={12} aria-hidden />}
            aria-label={`Resolver ${TITULO_PENDIENTE[item.tipo]} de ${item.numeroPedido}`}
            isDisabled={item.esperaArca || !isCajaAbierta}
            onPress={() => setResolviendo(item)}
          >
            Resolver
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
          {error instanceof Error ? error.message : "No se pudieron cargar los pendientes de entregas"}
        </p>
      )}
      {!isCajaAbierta && (
        <p role="status" data-testid="aviso-caja-cerrada" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Para resolver un pendiente tenés que abrir la caja de esta sucursal.
        </p>
      )}
      <GenericTable
        data={rows}
        columns={COLUMNAS}
        renderCell={renderCell}
        isLoading={isLoading}
        isError={isError}
        emptyText="No hay pendientes de entregas en esta sucursal"
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por pedido, cliente o tipo..."
        page={page}
        onPageChange={setPage}
        paginationMeta={paginationMeta}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        printConfig={{ title: "Pendientes de entregas" }}
      />
      <ResolverPendienteModal pendiente={resolviendo} onClose={() => setResolviendo(null)} />
    </div>
  );
}
