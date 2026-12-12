"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Chip,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Spinner,
  Tooltip,
  addToast,
} from "@heroui/react";
import { AlertTriangle, Eye, ShieldAlert } from "lucide-react";
import GenericTable, { Column } from "@/components/shared/GenericTable";
import { ModalCerrarCaja, type DatosCierre } from "@/components/caja/ModalCerrarCaja";
import { presentarResumenCaja } from "@/components/caja/CajaResumenCompartido";
import {
  useCajasAbiertas,
  useCierreExcepcionalCaja,
  useDetalleCajaParaCierre,
  type CajaMonitorDto,
} from "@/hooks/useSupervisionCaja";
import { useUserStore } from "@/store/useUserStore";
import { modalMotionProps } from "@/lib/motionConfig";
import { formatearImporteCierre as imp } from "@/lib/caja/presentacionCierre";

/** Fila de la tabla: `GenericTable` pide un `Id`. */
type FilaMonitor = CajaMonitorDto & { Id: number };

const columns: Column[] = [
  { uid: "estado", name: "Estado", sortable: false, align: "center" },
  { uid: "titular", name: "Responsable", sortable: false },
  { uid: "sucursal", name: "Sucursal", sortable: false },
  { uid: "apertura", name: "Apertura", sortable: false },
  { uid: "actividad", name: "Última actividad", sortable: false },
  { uid: "fondoInicial", name: "Fondo inicial", sortable: false, align: "end", printAlign: "right" },
  { uid: "efectivoEsperado", name: "Efectivo esperado", sortable: false, align: "end", printAlign: "right" },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

const MODALIDAD_LABEL: Record<string, string> = {
  TURNO_UNICO: "Turno único",
  COMPARTIDA: "Compartida",
  POR_USUARIO: "Caja por usuario",
};

const formatearFecha = (iso: string | null | undefined) => {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const nombreTitular = (c: CajaMonitorDto) => c.titular.nombre || `Usuario ${c.titular.id}`;

/** Estado de la sesión: ACTIVA (el titular opera) o SUSPENDIDA (ya no puede operar). */
function ChipEstado({ estado }: { estado: CajaMonitorDto["estado"] }) {
  const suspendida = estado === "SUSPENDIDA";
  return (
    <Tooltip
      content={
        suspendida
          ? "El responsable ya no puede operar esta caja: hace falta un cierre excepcional."
          : "El responsable puede operar su caja."
      }
    >
      <Chip size="sm" variant="flat" color={suspendida ? "warning" : "success"}>
        {suspendida ? "Suspendida" : "Activa"}
      </Chip>
    </Tooltip>
  );
}

/**
 * Cierre excepcional: trae el detalle fresco de la caja (esperado del servidor) y
 * reutiliza `ModalCerrarCaja` en modo EXCEPCIONAL con el `cajaId` y la sucursal de
 * ESA caja. Sin "Imprimir Reporte": la supervisión no imprime desde acá.
 */
function CierreExcepcionalCaja({
  caja,
  onClose,
}: {
  caja: CajaMonitorDto;
  onClose: () => void;
}) {
  const sucursalId = caja.sucursalId ?? 0;
  const { data, isLoading, isError, error } = useDetalleCajaParaCierre(caja.id, sucursalId);
  const cierreMutation = useCierreExcepcionalCaja();

  const cierre = useMemo(
    () => (data ? presentarResumenCaja(data.caja, data.resumenFinanciero) : null),
    [data],
  );

  const confirmar = async (datos: DatosCierre) => {
    await cierreMutation.mutateAsync({
      cajaId: caja.id,
      sucursalId,
      montoCierre: datos.montoCierre,
      motivoDiferencia: datos.motivoDiferencia,
      motivoCierreExcepcional: datos.motivoCierreExcepcional ?? "",
    });
    addToast({
      title: "Caja cerrada",
      description: `Cerraste la caja de ${nombreTitular(caja)} como supervisión.`,
      color: "success",
    });
    onClose();
  };

  if (data && cierre) {
    return (
      <ModalCerrarCaja
        isOpen
        onOpenChange={onClose}
        modo="EXCEPCIONAL"
        cierre={cierre}
        responsableNombre={nombreTitular(caja)}
        gananciaVentas={data.caja.GananciaVentas}
        inconsistente={data.resumenFinanciero?.integro === false || !caja.integro}
        isClosing={cierreMutation.isPending}
        onConfirmar={confirmar}
      />
    );
  }

  // Mientras llega el detalle (o si falla) se muestra un modal liviano.
  return (
    <Modal
      isOpen
      onOpenChange={onClose}
      backdrop="opaque"
      placement="center"
      motionProps={modalMotionProps}
      classNames={{
        backdrop: "bg-slate-900/50 backdrop-blur-md z-[999]",
        wrapper: "z-[1000]",
        base: "font-sans bg-white rounded-[24px] shadow-2xl border border-slate-100 max-w-md",
      }}
    >
      <ModalContent>
        {(cerrar) => (
          <>
            <ModalHeader className="text-lg font-extrabold text-slate-800">
              Cierre excepcional
            </ModalHeader>
            <ModalBody>
              {isLoading && (
                <div className="flex items-center gap-3 text-sm text-slate-600" role="status">
                  <Spinner size="sm" />
                  <span>Cargando el resumen de la caja...</span>
                </div>
              )}
              {isError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                >
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                  <span>
                    {error instanceof Error
                      ? error.message
                      : "No se pudo cargar el resumen de la caja"}
                  </span>
                </div>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="flat" className="rounded-xl font-semibold" onPress={cerrar}>
                Cancelar
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

/**
 * Monitor de cajas abiertas (SPEC-CAJA-002 T13): una fila por caja con responsable,
 * estado y efectivo esperado. Sólo lectura: "Ver" abre el detalle y, si el servidor lo
 * permite, "Cierre excepcional" cierra una caja ajena con motivo. Nada opera.
 */
export default function MonitorCajas() {
  const router = useRouter();
  const { branches } = useUserStore();

  const [sucursalId, setSucursalId] = useState("todas");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [cajaACerrar, setCajaACerrar] = useState<CajaMonitorDto | null>(null);

  // En el celular arranca en tarjetas (se decide al montar, no en el servidor).
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 640) setViewMode("cards");
  }, []);

  const { data, isLoading, isError, error, refetch, isFetching } = useCajasAbiertas({
    sucursalId: sucursalId === "todas" ? undefined : sucursalId,
  });
  const puedeCierreExcepcional = data?.permisos.cierreExcepcional === true;

  const filas = useMemo<FilaMonitor[]>(() => {
    const texto = search.trim().toLowerCase();
    return (data?.data ?? [])
      .filter(
        (c) =>
          !texto ||
          nombreTitular(c).toLowerCase().includes(texto) ||
          (c.sucursalNombre ?? "").toLowerCase().includes(texto) ||
          String(c.id).includes(texto),
      )
      .map((c) => ({ ...c, Id: c.id }));
  }, [data, search]);

  const totalPages = Math.max(1, Math.ceil(filas.length / limit));
  const paginaActual = Math.min(page, totalPages);
  const visibles = filas.slice((paginaActual - 1) * limit, paginaActual * limit);

  const verDetalle = useCallback(
    (caja: CajaMonitorDto) => router.push(`/caja/historial/${caja.id}`),
    [router],
  );

  const acciones = useCallback(
    (caja: FilaMonitor, conTexto: boolean) => (
      <div className="flex items-center justify-center gap-1">
        {conTexto ? (
          <Button
            size="sm"
            variant="flat"
            startContent={<Eye size={14} aria-hidden />}
            onPress={() => verDetalle(caja)}
            aria-label={`Ver la caja de ${nombreTitular(caja)}`}
          >
            Ver
          </Button>
        ) : (
          <Tooltip content="Ver detalle (sólo lectura)">
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={() => verDetalle(caja)}
              aria-label={`Ver la caja de ${nombreTitular(caja)}`}
            >
              <Eye size={18} className="text-default-500" />
            </Button>
          </Tooltip>
        )}
        {puedeCierreExcepcional &&
          (conTexto ? (
            <Button
              size="sm"
              variant="flat"
              color="warning"
              startContent={<ShieldAlert size={14} aria-hidden />}
              onPress={() => setCajaACerrar(caja)}
              aria-label={`Cierre excepcional de la caja de ${nombreTitular(caja)}`}
            >
              Cierre excepcional
            </Button>
          ) : (
            <Tooltip content="Cierre excepcional">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={() => setCajaACerrar(caja)}
                aria-label={`Cierre excepcional de la caja de ${nombreTitular(caja)}`}
              >
                <ShieldAlert size={18} className="text-warning-500" />
              </Button>
            </Tooltip>
          ))}
      </div>
    ),
    [puedeCierreExcepcional, verDetalle],
  );

  const renderCell = useCallback(
    (item: FilaMonitor, columnKey: React.Key) => {
      switch (columnKey) {
        case "estado":
          return <ChipEstado estado={item.estado} />;
        case "titular":
          return (
            <div className="flex flex-col">
              <span className="text-bold text-small">{nombreTitular(item)}</span>
              <span className="text-tiny text-default-400">
                {MODALIDAD_LABEL[item.modalidad] ?? item.modalidad}
              </span>
            </div>
          );
        case "sucursal":
          return item.sucursalNombre ?? "-";
        case "apertura":
          return formatearFecha(item.fechaApertura);
        case "actividad":
          return formatearFecha(item.ultimaActividad);
        case "fondoInicial":
          return imp(item.fondoInicial);
        case "efectivoEsperado":
          return <span className="font-semibold">{imp(item.efectivoEsperado)}</span>;
        case "acciones":
          return acciones(item, false);
        default:
          return null;
      }
    },
    [acciones],
  );

  const renderCards = useCallback(
    (item: FilaMonitor) => (
      <article
        data-testid={`tarjeta-caja-${item.id}`}
        className="flex h-full flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-bold text-slate-800">{nombreTitular(item)}</p>
            <p className="truncate text-xs text-slate-500">
              {item.sucursalNombre ?? "-"} · {MODALIDAD_LABEL[item.modalidad] ?? item.modalidad}
            </p>
          </div>
          <ChipEstado estado={item.estado} />
        </div>
        <p className="text-xs text-slate-500">Abierta: {formatearFecha(item.fechaApertura)}</p>
        <div className="rounded-xl bg-slate-50 px-2.5 py-2">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Efectivo esperado
          </p>
          <p className="font-extrabold text-slate-800">{imp(item.efectivoEsperado)}</p>
        </div>
        <div className="mt-auto flex flex-wrap justify-end gap-1">{acciones(item, true)}</div>
      </article>
    ),
    [acciones],
  );

  const filtros = (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
      {branches.length > 1 && (
        <Select
          aria-label="Sucursal"
          className="sm:w-[200px]"
          size="sm"
          selectedKeys={[sucursalId]}
          disallowEmptySelection
          onSelectionChange={(keys) => {
            const valor = String(Array.from(keys)[0] ?? "todas");
            setSucursalId(valor);
            setPage(1);
          }}
          classNames={{
            trigger: "bg-white border border-slate-200 shadow-none h-9 min-h-9",
          }}
        >
          {[
            <SelectItem key="todas">Todas las sucursales</SelectItem>,
            ...branches.map((b) => <SelectItem key={String(b.Id)}>{b.Nombre}</SelectItem>),
          ]}
        </Select>
      )}
    </div>
  );

  return (
    <div className="flex w-full flex-1 flex-col gap-3">
      {isError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {error instanceof Error ? error.message : "No se pudieron obtener las cajas abiertas"}
          </span>
        </div>
      )}

      <GenericTable<FilaMonitor>
        data={visibles}
        columns={columns}
        isLoading={isLoading}
        isError={isError}
        search={search}
        onSearchChange={(valor) => {
          setSearch(valor);
          setPage(1);
        }}
        searchPlaceholder="Buscar por responsable o sucursal..."
        page={paginaActual}
        onPageChange={setPage}
        paginationMeta={{
          total: filas.length,
          page: paginaActual,
          limit,
          totalPages,
        }}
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
        emptyText="No hay cajas abiertas en las sucursales que supervisás"
        extraRightContent={filtros}
        defaultVisibleUidsMobile={["estado", "titular", "efectivoEsperado", "acciones"]}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        renderCards={renderCards}
      />

      {cajaACerrar && (
        <CierreExcepcionalCaja caja={cajaACerrar} onClose={() => setCajaACerrar(null)} />
      )}
    </div>
  );
}
