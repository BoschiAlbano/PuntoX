"use client";

import { useCallback, useEffect, useMemo, useState, type Key, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Eye, Printer, SearchCheck, Send, SlidersHorizontal, X } from "lucide-react";
import GenericTable, { type Column } from "@/components/shared/GenericTable";
import {
  COMPROBANTES_QUERY_KEY,
  useFiltrosComprobantes,
  useListadoComprobantes,
  useResumenComprobantes,
  type ClaveFiltro,
} from "@/hooks/useComprobantes";
import { useAccionFiscal } from "@/hooks/useAccionFiscal";
import { useDebounce } from "@/hooks/useDebounce";
import type { FilaListado } from "@/lib/comprobantes/listado";
import { DIAS_PLAZO_ARCA } from "@/lib/constants/afip";
import { TIPO_COMPROBANTE_VENTA_LABELS } from "@/lib/constants/comprobantes";
import {
  accionesFiscalesDe,
  permisosFiscalesDe,
  type AccionFiscalCaja,
} from "@/lib/facturacion/accionesFiscales";
import { ESTADO_POR_SLUG, type PagoListado } from "@/lib/validations/listadoComprobantes.schema";
import { exportToCsv, exportToXls } from "@/lib/utils/exportCsv";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { useUserStore } from "@/store/useUserStore";
import EstadoFiscalChip from "./EstadoFiscalChip";
import PrevioLoteModal, { type PedidoLote } from "./PrevioLoteModal";

const PAGOS: Record<PagoListado, string> = {
  cobrado: "Cobrado",
  "cuenta-corriente": "Cuenta corriente",
  pendiente: "Pendiente",
};

/** Texto de los filtros rápidos. Solo se destacan los que piden hacer algo (spec §5.1). */
const FILTROS_RAPIDOS: { slug: keyof typeof ESTADO_POR_SLUG; texto: string; atencion?: boolean }[] = [
  { slug: "autorizada", texto: "Autorizados" },
  { slug: "no", texto: "No autorizados" },
  { slug: "pendiente", texto: "Pendientes" },
  { slug: "procesando", texto: "Procesando" },
  { slug: "rechazada", texto: "Rechazados", atencion: true },
  { slug: "por-verificar", texto: "Por verificar", atencion: true },
  { slug: "inconsistente", texto: "Inconsistencias", atencion: true },
];

const ACCIONES: Record<AccionFiscalCaja, { texto: string; icono: typeof Send }> = {
  autorizar: { texto: "Autorizar", icono: Send },
  verificar: { texto: "Verificar en ARCA", icono: SearchCheck },
  recuperar: { texto: "Recuperar autorización", icono: DatabaseBackup },
};

const RANGOS = [
  { titulo: "Fecha comercial", desde: "fechaDesde", hasta: "fechaHasta", soloArca: false },
  { titulo: "Fecha de cobro", desde: "cobroDesde", hasta: "cobroHasta", soloArca: false },
  { titulo: "Fecha fiscal", desde: "fiscalDesde", hasta: "fiscalHasta", soloArca: true },
] as const;

const numeroInterno = (c: FilaListado) => `#${String(c.numero ?? 0).padStart(8, "0")}`;
const numeroFiscal = (c: FilaListado) =>
  c.puntoVenta != null && c.cbteNumero != null
    ? `${String(c.puntoVenta).padStart(4, "0")}-${String(c.cbteNumero).padStart(8, "0")}`
    : "—";
const tipoDe = (c: FilaListado) => TIPO_COMPROBANTE_VENTA_LABELS[c.tipoComprobante] ?? "Comprobante";
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    timeZone: "America/Argentina/Buenos_Aires",
  });

const CAMPO =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800 focus:border-[#0066FF] focus:outline-none focus:ring-2 focus:ring-[#0066FF]/30 sm:h-9";

function Filtro({ etiqueta, valor, onCambio, opciones, todos = "Todos" }: {
  etiqueta: string;
  valor: string | undefined;
  onCambio: (valor: string) => void;
  opciones: { valor: string; texto: string }[];
  todos?: string;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">
      {etiqueta}
      <select className={CAMPO} value={valor ?? ""} onChange={(e) => onCambio(e.target.value)}>
        <option value="">{todos}</option>
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Todos los comprobantes de venta de las sucursales del usuario (SPEC-FISC-004, §6.1). */
export default function ListadoComprobantes() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { params, filtros, cambiar, limpiar } = useFiltrosComprobantes();
  const listado = useListadoComprobantes(params);
  const { data: resumen } = useResumenComprobantes(params);
  const { isAdministrador, isSuperAdmin, permissions, branches } = useUserStore();
  const permisos = useMemo(
    () => permisosFiscalesDe({ isAdministrador, isSuperAdmin, permissions }),
    [isAdministrador, isSuperAdmin, permissions],
  );
  const usaArca = !!listado.data?.arcaActiva;
  const filas = useMemo(() => listado.data?.data ?? [], [listado.data]);
  const total = listado.data?.pagination.total ?? 0;

  /* ---- Búsqueda: se escribe acá y pasa a la dirección con una pausa ---- */
  const [texto, setTexto] = useState(filtros.q ?? "");
  const buscado = useDebounce(texto.trim(), 400);
  useEffect(() => {
    if (buscado !== (filtros.q ?? "")) cambiar({ q: buscado });
    // Solo cuando cambia lo escrito: si no, limpiar los filtros la volvería a poner
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscado]);
  const limpiarTodo = () => {
    setTexto("");
    limpiar();
  };

  /* ---- Selección: se reinicia al cambiar filtros, orden o página ---- */
  const clave = params.toString();
  const [seleccion, setSeleccion] = useState<{ clave: string; ids: Set<string>; todos: boolean }>({
    clave, ids: new Set(), todos: false,
  });
  const vigente = seleccion.clave === clave;
  const ids = useMemo(() => (vigente ? seleccion.ids : new Set<string>()), [vigente, seleccion.ids]);
  const todos = vigente && seleccion.todos;
  const cantidad = todos ? total : ids.size;
  const quitarSeleccion = useCallback(
    () => setSeleccion({ clave, ids: new Set(), todos: false }),
    [clave],
  );

  const refrescar = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: [COMPROBANTES_QUERY_KEY] });
    void queryClient.invalidateQueries({ queryKey: ["comprobante"] });
  }, [queryClient]);
  const { accionEnCurso, ejecutar } = useAccionFiscal(refrescar);

  const [lote, setLote] = useState<PedidoLote | null>(null);
  const pedirLote = (accion: PedidoLote["accion"]) =>
    setLote(todos ? { accion, filtros } : { accion, comprobantesIds: [...ids].map(Number) });

  /** Una fecha fuera del plazo de ARCA pide elegir otra: va por el pre-resumen, de a uno. */
  const accionar = useCallback(
    (c: FilaListado, accion: AccionFiscalCaja) => {
      const limite = sumarDias(fechaArgentina(new Date()), -DIAS_PLAZO_ARCA);
      if (accion === "autorizar" && fechaArgentina(new Date(c.fecha)) < limite) {
        setLote({ accion: "autorizar", comprobantesIds: [c.Id] });
        return;
      }
      void ejecutar(c.Id, accion);
    },
    [ejecutar],
  );

  // Los datos secundarios van debajo del principal: así entra completa en una notebook
  const columnas = useMemo<Column[]>(
    () => [
      { uid: "comprobante", name: "Comprobante", sortable: true, align: "start" },
      ...(usaArca ? [{ uid: "estado", name: "Autorizada", align: "center" } as Column] : []),
      { uid: "fecha", name: "Fecha", sortable: true, align: "start" },
      { uid: "cliente", name: "Cliente", align: "start" },
      { uid: "sucursal", name: "Sucursal", align: "start" },
      { uid: "total", name: "Total", sortable: true, align: "end", printAlign: "right" },
      { uid: "acciones", name: "Acciones", align: "center" },
    ],
    [usaArca],
  );

  const celda = (c: FilaListado, columna: Key): ReactNode => {
    switch (columna) {
      case "comprobante":
        return (
          <Link href={`/comprobantes/${c.Id}`} className="flex flex-col hover:underline">
            <span className="font-semibold text-slate-800">{tipoDe(c)}</span>
            <span className="text-xs text-slate-500">{numeroInterno(c)}</span>
            {usaArca && c.cbteNumero != null && (
              <span className="hidden text-xs tabular-nums text-slate-500 sm:block">ARCA {numeroFiscal(c)}</span>
            )}
          </Link>
        );
      case "fecha":
        return (
          <span className="flex flex-col tabular-nums">
            {fechaHora(c.fecha).split(", ").map((parte, i) => (
              <span key={parte} className={i ? "text-xs text-slate-500" : undefined}>{parte}</span>
            ))}
          </span>
        );
      case "cliente":
        return (
          <span className="block max-w-36 truncate" title={c.cliente?.nombre}>
            {c.cliente?.nombre ?? "—"}
          </span>
        );
      case "sucursal":
        return (
          <span className="flex max-w-28 flex-col">
            <span className="truncate">{c.sucursal ?? "—"}</span>
            <span className="truncate text-xs text-slate-500">{c.usuario}</span>
          </span>
        );
      case "total":
        return (
          <span className="flex flex-col items-end">
            <span className="font-semibold tabular-nums">{formatCurrency(c.total)}</span>
            {c.pago && <span className="text-xs text-slate-500">{PAGOS[c.pago]}</span>}
          </span>
        );
      case "estado":
        return (
          <div className="flex flex-col items-center gap-0.5">
            <EstadoFiscalChip estado={c.estadoVisible} />
            {c.motivoRechazo && (
              <span className="max-w-28 truncate text-[11px] text-red-700" title={c.motivoRechazo}>
                {c.motivoRechazo}
              </span>
            )}
          </div>
        );
      case "acciones":
        return (
          <div className="flex items-center justify-center gap-1">
            {usaArca &&
              accionesFiscalesDe(c.estadoVisible, permisos).map((accion) => {
                const { texto: nombre, icono: Icono } = ACCIONES[accion];
                return (
                  <Button
                    key={accion}
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label={nombre}
                    title={nombre}
                    isLoading={accionEnCurso === `${c.Id}:${accion}`}
                    isDisabled={!!accionEnCurso}
                    onPress={() => accionar(c, accion)}
                  >
                    <Icono size={16} className="text-[#0066FF]" aria-hidden />
                  </Button>
                );
              })}
            <Button
              isIconOnly size="sm" variant="light" aria-label="Ver detalle" title="Ver detalle"
              onPress={() => router.push(`/comprobantes/${c.Id}`)}
            >
              <Eye size={16} aria-hidden />
            </Button>
            <Button
              isIconOnly size="sm" variant="light" aria-label="Imprimir" title="Imprimir"
              onPress={() => router.push(`/comprobantes/${c.Id}?print=1`)}
            >
              <Printer size={16} aria-hidden />
            </Button>
          </div>
        );
      default:
        return null;
    }
  };

  const exportar = (fn: typeof exportToCsv | typeof exportToXls, lista: FilaListado[]) => {
    const columnasExport = [
      "Tipo", "Número", ...(usaArca ? ["Fiscal"] : []), "Fecha", "Cliente", "Sucursal", "Usuario",
      "Total", "Pago", ...(usaArca ? ["Autorizada"] : []),
    ];
    fn(
      lista.map((c): Record<string, unknown> => ({
        Tipo: tipoDe(c), Número: c.numero, Fiscal: numeroFiscal(c), Fecha: fechaHora(c.fecha),
        Cliente: c.cliente?.nombre ?? "", Sucursal: c.sucursal ?? "", Usuario: c.usuario,
        Total: c.total, Pago: c.pago ? PAGOS[c.pago] : "", Autorizada: c.estadoVisible,
      })),
      columnasExport.map((k) => ({ key: k, header: k })),
      "comprobantes",
    );
  };
  const elegidas = todos ? filas : filas.filter((f) => ids.has(String(f.Id)));

  const hayFechas = RANGOS.some((r) => filtros[r.desde] || filtros[r.hasta]);
  const [masFiltros, setMasFiltros] = useState(hayFechas || !!filtros.usuarioId);
  const poner = (campo: ClaveFiltro) => (valor: string) => cambiar({ [campo]: valor });
  const ordenColumna = params.get("sortBy") === "numero" ? "comprobante" : (params.get("sortBy") ?? "fecha");

  return (
    <div className="flex flex-col gap-3">
      {usaArca && resumen && (
        <div role="group" aria-label="Filtrar por estado fiscal" className="flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap">
          {[{ slug: null, texto: "Todos", atencion: false }, ...FILTROS_RAPIDOS].map(({ slug, texto: nombre, atencion }) => {
            const n = slug ? resumen.porEstado[ESTADO_POR_SLUG[slug]] : resumen.total;
            const activo = (filtros.estado ?? null) === slug;
            return (
              <button
                key={nombre}
                type="button"
                aria-pressed={activo}
                onClick={() => cambiar({ estado: slug })}
                className={`min-h-9 shrink-0 rounded-full border px-3 text-sm font-semibold ${
                  activo
                    ? "border-[#0066FF] bg-[#0066FF] text-white"
                    : atencion && n > 0
                      ? "border-[#FF6100]/50 bg-[#FFF7ED] text-[#9A3412]"
                      : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {nombre} ({n})
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {branches.length > 1 && (
            <Filtro
              etiqueta="Sucursal" todos="Todas" valor={filtros.sucursalId} onCambio={poner("sucursalId")}
              opciones={branches.map((b) => ({ valor: String(b.Id), texto: b.Nombre }))}
            />
          )}
          <Filtro
            etiqueta="Tipo" valor={filtros.tipo} onCambio={poner("tipo")}
            opciones={Object.entries(TIPO_COMPROBANTE_VENTA_LABELS).map(([valor, t]) => ({ valor, texto: t }))}
          />
          <Filtro
            etiqueta="Pago" valor={filtros.pago} onCambio={poner("pago")}
            opciones={Object.entries(PAGOS).map(([valor, t]) => ({ valor, texto: t }))}
          />
          <div className="flex items-end gap-2">
            <Button
              size="sm" variant="bordered" className="h-10 sm:h-9" aria-expanded={masFiltros}
              startContent={<SlidersHorizontal size={14} aria-hidden />}
              onPress={() => setMasFiltros((v) => !v)}
            >
              Más filtros
            </Button>
            {Object.keys(filtros).length > 0 && (
              <Button size="sm" variant="light" className="h-10 sm:h-9" onPress={limpiarTodo}>
                Limpiar
              </Button>
            )}
          </div>
        </div>
        {masFiltros && (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Filtro
              etiqueta="Usuario" valor={filtros.usuarioId} onCambio={poner("usuarioId")}
              opciones={(resumen?.usuarios ?? []).map((u) => ({ valor: String(u.id), texto: u.nombre }))}
            />
            {RANGOS.filter((r) => usaArca || !r.soloArca).map((r) => (
              <fieldset key={r.titulo} className="min-w-0">
                <legend className="mb-1 text-xs font-semibold text-slate-600">{r.titulo}</legend>
                <div className="flex gap-2">
                  <input
                    type="date" className={CAMPO} aria-label={`${r.titulo} desde`}
                    value={filtros[r.desde] ?? ""} max={filtros[r.hasta]}
                    onChange={(e) => cambiar({ [r.desde]: e.target.value })}
                  />
                  <input
                    type="date" className={CAMPO} aria-label={`${r.titulo} hasta`}
                    value={filtros[r.hasta] ?? ""} min={filtros[r.desde]}
                    onChange={(e) => cambiar({ [r.hasta]: e.target.value })}
                  />
                </div>
              </fieldset>
            ))}
          </div>
        )}
        {filtros.cajaId && (
          <button
            type="button" onClick={() => cambiar({ cajaId: null })}
            className="flex w-fit items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
          >
            Caja #{filtros.cajaId} <X size={14} aria-label="Quitar el filtro de caja" />
          </button>
        )}
      </div>

      {usaArca && cantidad > 0 && (
        <div role="region" aria-label="Acciones sobre la selección"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[#0066FF]/30 bg-[#EFF6FF] p-3 text-sm">
          <span className="font-semibold text-slate-800">{cantidad} {cantidad === 1 ? "seleccionado" : "seleccionados"}</span>
          {!todos && ids.size === filas.length && total > filas.length && (
            <button
              type="button" className="font-semibold text-[#0066FF] underline"
              onClick={() => setSeleccion({ clave, ids, todos: true })}
            >
              Seleccionar los {total} del filtro
            </button>
          )}
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {permisos.puedeLeer && (
              <Button size="sm" variant="bordered" className="bg-white" startContent={<SearchCheck size={14} aria-hidden />}
                onPress={() => pedirLote("verificar")}>
                Verificar en ARCA
              </Button>
            )}
            {permisos.puedeEscribir && (
              <Button size="sm" className="bg-[#FF6100] font-bold text-white" startContent={<Send size={14} aria-hidden />}
                onPress={() => pedirLote("autorizar")}>
                Autorizar en lote
              </Button>
            )}
            <Button size="sm" variant="light" onPress={quitarSeleccion}>Quitar selección</Button>
          </div>
        </div>
      )}

      <GenericTable<FilaListado>
        // Las columnas fiscales aparecen al saber si el comercio usa ARCA
        key={usaArca ? "arca" : "sin-arca"}
        data={filas}
        columns={columnas}
        renderCell={celda}
        isLoading={listado.isLoading}
        isError={listado.isError}
        emptyText="No hay comprobantes con estos filtros"
        search={texto}
        onSearchChange={setTexto}
        searchPlaceholder="N.º, cliente, CUIT o CAE"
        page={Number(params.get("page") ?? 1)}
        onPageChange={(page) => cambiar({ page })}
        paginationMeta={listado.data?.pagination ?? { total: 0, page: 1, limit: 20, totalPages: 1 }}
        limit={Number(params.get("limit") ?? 20)}
        onLimitChange={(limit) => cambiar({ limit })}
        limitOptions={[20, 50, 100]}
        showAllOption={false}
        sortDescriptor={{
          column: ordenColumna,
          direction: params.get("sortOrder") === "asc" ? "ascending" : "descending",
        }}
        onSortChange={(o) =>
          cambiar({
            sortBy: o.column === "comprobante" ? "numero" : String(o.column),
            sortOrder: o.direction === "ascending" ? "asc" : "desc",
          })
        }
        onRefresh={refrescar}
        isRefreshing={listado.isFetching}
        enableSelection
        selectedKeys={todos ? new Set(filas.map((f) => String(f.Id))) : ids}
        onSelectionChange={(keys) => {
          if (keys !== "all") setSeleccion({ clave, ids: keys, todos: false });
        }}
        selectedCount={cantidad}
        totalCount={total}
        selectedItems={elegidas}
        onClearSelection={quitarSeleccion}
        onExportCsv={() => exportar(exportToCsv, filas)}
        onExportXls={() => exportar(exportToXls, filas)}
        onExportCsvSelected={() => exportar(exportToCsv, elegidas)}
        onExportXlsSelected={() => exportar(exportToXls, elegidas)}
        printConfig={{ title: "Comprobantes", orientation: "landscape" }}
        defaultVisibleUidsMobile={["comprobante", ...(usaArca ? ["estado"] : ["fecha"]), "total", "acciones"]}
      />

      {lote && (
        <PrevioLoteModal
          pedido={lote}
          onCerrar={() => setLote(null)}
          onCreado={(loteId) => {
            setLote(null);
            quitarSeleccion();
            refrescar();
            router.push(`/comprobantes?vista=actividad&lote=${loteId}`);
          }}
        />
      )}
    </div>
  );
}
