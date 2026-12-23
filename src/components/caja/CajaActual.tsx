import { useCaja } from "@/hooks/useCaja";
import { ModalAbrirCaja } from "@/components/caja/ModalAbrirCaja";
import { ModalCerrarCaja, type DatosCierre } from "@/components/caja/ModalCerrarCaja";
import { EstadoSesionCaja as EstadoSesion } from "@/components/caja/EstadoSesionCaja";
import CajaResumenCompartido, {
  AvisoListaTruncada,
  presentarResumenCaja,
} from "@/components/caja/CajaResumenCompartido";
import {
  Button,
  Card,
  CardBody,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  useDisclosure,
  addToast,
  Checkbox,
  Tooltip,
} from "@heroui/react";
import {
  Eye,
  Lock,
  ShieldAlert,
  TrendingUp,
  Unlock,
  AlertTriangle,
  Printer,
  Calendar,
  Send,
  SearchCheck,
  DatabaseBackup,
  X,
} from "lucide-react";
import React, { useState, useCallback, useMemo, useEffect } from "react";
import { LoadingComponent } from "../loading/loading";
import {
  TIPO_MOVIMIENTO,
  TIPO_COMPROBANTE_VENTA,
  TIPO_COMPROBANTE_VENTA_LABELS,
} from "@/lib/constants/comprobantes";
import { parseArcaObservations } from "@/lib/constants/arca-errors";
import { ReporteCajaImprimible } from "./ReporteCajaImprimible";
import { useReactToPrint } from "react-to-print";
import { ETIQUETA_SIN_AUTOR_CIERRE } from "@/lib/caja/presentacionCierre";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import GenericTable, { Column } from "@/components/shared/GenericTable";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { usePlanFeatures } from "@/hooks/usePlanFeatures";
import { useUserStore } from "@/store/useUserStore";
import { modalMotionProps } from "@/lib/motionConfig";
import EstadoFiscalChip from "@/components/comprobantes/EstadoFiscalChip";
import LoteFiscalProgreso, {
  type LoteFiscalCreado,
  type LoteFiscalRespuesta,
} from "@/components/caja/LoteFiscalProgreso";
import {
  accionesFiscalesDe,
  esSerieAguardandoVerificacion,
  estadoVisibleDeMovimiento,
  permisosFiscalesDe,
  type AccionFiscalCaja,
} from "@/lib/facturacion/accionesFiscales";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";

/** Comprobantes que pasan por ARCA (facturas y notas). El resto es `No aplica`. */
const TIPOS_AFIP: number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
  TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
];

/** Saca el mensaje de un error de la API (`{ error: "..." }` o `{ error: { message } }`). */
function mensajeDeErrorApi(body: any, porDefecto: string): string {
  const e = body?.error;
  return (typeof e === "string" ? e : e?.message) || porDefecto;
}

const movimientosColumns: Column[] = [
  { uid: "fecha", name: "Fecha", sortable: false },
  { uid: "descripcion", name: "Descripción", sortable: false },
  { uid: "usuario", name: "Usuario", sortable: false },
  { uid: "facturaElectronica", name: "FE", sortable: false, align: "center" },
  { uid: "tipo", name: "Tipo", sortable: false, align: "center" },
  {
    uid: "monto",
    name: "Monto",
    sortable: false,
    align: "end",
    printAlign: "right",
  },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

export default function CajaActual({
  isCerrarOpen: propIsCerrarOpen,
  onCerrarChange: propOnCerrarChange,
  isAbrirOpen: propIsAbrirOpen,
  onAbrirChange: propOnAbrirChange,
  onCajaStatusChange,
}: {
  isCerrarOpen?: boolean;
  onCerrarChange?: () => void;
  isAbrirOpen?: boolean;
  onAbrirChange?: () => void;
  onCajaStatusChange?: (isAbierta: boolean) => void;
}) {
  const {
    cajaActual,
    sesion,
    resumenFinanciero,
    listaMovimientos,
    isLoading,
    isFetching,
    isOpening,
    isClosing,
    abrirCaja,
    cerrarCaja,
    refetch,
    isCajaAbierta,
    fetchDetalleComprobante, // We need to add this to hook
  } = useCaja({
    enableCaja: true,
  });

  const queryClient = useQueryClient();

  const { configuracion, fiscal } = useConfiguracion({
    enableConfiguracion: true,
    enableFiscal: true,
  });
  const { tieneAFIP } = usePlanFeatures();
  // El comercio emite con ARCA: plan que lo incluye y facturación electrónica habilitada
  const emiteConArca = tieneAFIP && !!fiscal?.afipHabilitado;

  // Condiciones IVA para determinar tipos fiscales disponibles
  const { data: condicionesIva = [] } = useQuery({
    queryKey: ["condiciones-iva"],
    queryFn: async () => {
      const res = await fetch("/api/condiciones-iva");
      if (!res.ok) throw new Error("Error al cargar condiciones de IVA");
      return res.json();
    },
  });

  const [tipoBulk, setTipoBulk] = useState<number>(0);

  const tiposFiscalesBulk = useMemo(() => {
    if (condicionesIva.length === 0 || !fiscal?.condicionIvaId) return [];
    const issuerCondicion = condicionesIva.find(
      (c: any) => String(c.id) === String(fiscal.condicionIvaId),
    );
    if (!issuerCondicion) return [];
    const isIssuerRI = issuerCondicion.descripcion
      .toLowerCase()
      .includes("responsable inscripto");
    if (isIssuerRI) {
      return [
        { value: TIPO_COMPROBANTE_VENTA.FACTURA_A, label: "Factura A" },
        { value: TIPO_COMPROBANTE_VENTA.FACTURA_B, label: "Factura B" },
      ];
    }
    return [{ value: TIPO_COMPROBANTE_VENTA.FACTURA_C, label: "Factura C" }];
  }, [condicionesIva, fiscal]);

  const { isOpen: _isAbrirOpen, onOpenChange: _onAbrirChange } =
    useDisclosure();
  const isAbrirOpen = propIsAbrirOpen ?? _isAbrirOpen;
  const onAbrirChange = propOnAbrirChange ?? _onAbrirChange;

  // Notificar al padre cuando cambia el estado de la caja
  useEffect(() => {
    onCajaStatusChange?.(!!isCajaAbierta);
  }, [isCajaAbierta, onCajaStatusChange]);

  // Cerrar caja — controlado desde el padre si se pasan props
  const { isOpen: _isCerrarOpen, onOpenChange: _onCerrarChange } =
    useDisclosure();
  const isCerrarOpen = propIsCerrarOpen ?? _isCerrarOpen;
  const onCerrarChange = propOnCerrarChange ?? _onCerrarChange;

  // Detalle Comprobante via navigation
  const router = useRouter();

  const reporteCajaRef = React.useRef<HTMLDivElement>(null);
  const handlePrintReporteCaja = useReactToPrint({
    contentRef: reporteCajaRef,
    documentTitle: "Reporte de Caja",
  });

  const movimientos = cajaActual?.Movimiento || [];
  const gastos = cajaActual?.Gasto || [];

  // Movimientos: búsqueda y paginación local
  const [movSearch, setMovSearch] = useState("");
  const [movPage, setMovPage] = useState(1);
  const [filtroPendientes, setFiltroPendientes] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [isReprocesando, setIsReprocesando] = useState(false);
  // Lote de autorización en curso (el progreso se muestra en la pantalla, no en el modal)
  const [lote, setLote] = useState<{ id: number; creado: LoteFiscalCreado } | null>(null);
  // Acción fiscal individual en curso ("<comprobanteId>:<accion>"), para no duplicarla
  const [accionEnCurso, setAccionEnCurso] = useState<string | null>(null);

  // Permisos de comprobantes: ADMINISTRADOR y SUPERADMIN todo; el resto por permiso
  const { isAdministrador, isSuperAdmin, permissions } = useUserStore();
  const permisosFiscales = useMemo(
    () => permisosFiscalesDe({ isAdministrador, isSuperAdmin, permissions }),
    [isAdministrador, isSuperAdmin, permissions],
  );
  const {
    isOpen: isFechaBulkOpen,
    onOpen: onFechaBulkOpen,
    onOpenChange: onFechaBulkOpenChange,
  } = useDisclosure();
  const [fechaBulk, setFechaBulk] = useState(
    () => new Date().toISOString().split("T")[0],
  );
  const MOV_LIMIT = 10;

  const movimientosConGastos = useMemo(() => {
    const movs = movimientos.map((m: any) => ({ ...m, _esGasto: false }));
    const gas = (gastos || []).map((g: any) => ({
      Id: `gasto-${g.Id}`,
      Fecha: g.Fecha,
      Descripcion: g.Descripcion,
      Monto: g.Monto,
      TipoMovimiento: TIPO_MOVIMIENTO.SALIDA,
      _esGasto: true,
      _gasto: g,
      Comprobante: null,
      ComprobanteId: null,
    }));
    return [...movs, ...gas].sort(
      (a: any, b: any) =>
        new Date(b.Fecha).getTime() - new Date(a.Fecha).getTime(),
    );
  }, [movimientos, gastos]);

  const filteredMovimientos = useMemo(() => {
    let result = movimientosConGastos;

    if (filtroPendientes) {
      result = result.filter((m: any) => {
        if (m._esGasto) return false;
        if (!m.ComprobanteId || !m.Comprobante) return false;
        if (!TIPOS_AFIP.includes(m.Comprobante.TipoComprobante)) return false;

        // Todo lo que no está autorizado ("Sí") sigue necesitando atención
        const estado = estadoVisibleDeMovimiento(
          m.Comprobante.FacturaElectronica,
          true,
          emiteConArca,
        );
        return estado !== "Sí" && estado !== "No aplica";
      });
    }

    if (!movSearch.trim()) return result;
    const q = movSearch.toLowerCase();
    return result.filter(
      (m: any) =>
        m.Descripcion?.toLowerCase().includes(q) ||
        m._gasto?.ConceptoGastos?.Descripcion?.toLowerCase().includes(q) ||
        m.Comprobante?.Numero?.toString().includes(q),
    );
  }, [movimientosConGastos, movSearch, filtroPendientes, emiteConArca]);

  const paginatedMovimientos = useMemo(() => {
    const start = (movPage - 1) * MOV_LIMIT;
    return filteredMovimientos.slice(start, start + MOV_LIMIT);
  }, [filteredMovimientos, movPage]);

  const movPaginationMeta = useMemo(
    () => ({
      total: filteredMovimientos.length,
      page: movPage,
      limit: MOV_LIMIT,
      totalPages: Math.max(
        1,
        Math.ceil(filteredMovimientos.length / MOV_LIMIT),
      ),
    }),
    [filteredMovimientos.length, movPage],
  );

  // Resumen que presenta la pantalla, el modal de cierre y el reporte: sale del
  // `resumenFinanciero` del backend (ledger completo); acá no se suma nada.
  const cierre = useMemo(
    () =>
      cajaActual ? presentarResumenCaja(cajaActual, resumenFinanciero) : null,
    [cajaActual, resumenFinanciero],
  );

  // Capacidades de la sesión: las decide el backend, la UI sólo las lee.
  const capacidades = sesion?.capacidades;
  const puedeCerrarOrdinario = !!capacidades?.cerrarOrdinariamente;
  const puedeCerrarExcepcional =
    !puedeCerrarOrdinario && !!capacidades?.cerrarExcepcionalmente;
  const modoCierre = puedeCerrarOrdinario ? "ORDINARIO" : "EXCEPCIONAL";
  const responsableNombre =
    sesion?.responsable?.nombre ??
    cajaActual?.UsuarioApertura?.NombreCompleto ??
    cajaActual?.UsuarioApertura?.Nombre ??
    null;

  // Nombres de quienes figuran en el resumen (para rotular el autor de cada gasto).
  const autoresPorId = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const u of cierre?.porUsuario ?? []) {
      if (u.usuarioId) mapa.set(u.usuarioId, u.nombre);
    }
    return mapa;
  }, [cierre]);

  const handleViewTicket = (comprobanteId: number) => {
    router.push(`/comprobantes/${comprobanteId}`);
  };

  const handleViewGasto = (gastoId: number) => {
    router.push(`/caja/gastos/${gastoId}`);
  };

  const handleReimprimirTicket = (comprobanteId: number) => {
    router.push(`/comprobantes/${comprobanteId}?print=1`);
  };

  /**
   * Refresca todo lo que muestra el estado fiscal. Sin esto, /comprobantes/[id] (y su
   * ticket) siguen mostrando la versión cacheada sin FA/QR si se abrió antes: invalida la
   * cache de React Query y la Router Cache de Next (payload RSC de la página del
   * comprobante), que solo se limpia con router.refresh().
   */
  const refrescarTrasAccionFiscal = useCallback(() => {
    refetch();
    queryClient.invalidateQueries({ queryKey: ["caja"] });
    queryClient.invalidateQueries({ queryKey: ["comprobante"] });
    router.refresh();
  }, [refetch, queryClient, router]);

  /** Toast del resultado de una acción individual, con el mensaje del servidor. */
  const avisarResultadoAccion = (
    accion: AccionFiscalCaja,
    ok: boolean,
    data: any,
  ) => {
    if (accion === "verificar") {
      if (!ok) {
        addToast({
          title: "No se pudo verificar en ARCA",
          description: mensajeDeErrorApi(data, "Error al verificar en ARCA"),
          color: "danger",
        });
        return;
      }
      addToast({
        title: "Verificación en ARCA",
        description: data?.mensaje,
        color:
          data?.estadoObservado === "AUTORIZADO_EN_ARCA_COINCIDE"
            ? "success"
            : "warning",
        timeout: 10000,
      });
      return;
    }

    if (accion === "recuperar") {
      if (!ok) {
        addToast({
          title: "No se pudo recuperar la autorización",
          description: mensajeDeErrorApi(data, "Error al recuperar la autorización"),
          color: esSerieAguardandoVerificacion(mensajeDeErrorApi(data, "")) ? "warning" : "danger",
        });
        return;
      }
      const aviso = avisoFiscalDe({
        estadoVisible: data?.estadoVisible,
        mensaje: data?.mensaje,
      });
      addToast({
        title: data?.success ? "Autorización recuperada" : "Recuperación en ARCA",
        description: aviso?.mensaje ?? data?.mensaje,
        color: data?.success ? "success" : (aviso?.tono ?? "warning"),
        timeout: 10000,
      });
      return;
    }

    // Autorizar (reprocesar)
    const aviso = avisoFiscalDe(data?.fiscal);
    if (ok) {
      addToast({
        title: "Comprobante autorizado",
        description: aviso?.mensaje ?? data?.message,
        color: "success",
      });
      return;
    }
    const detalle = mensajeDeErrorApi(data, "Error al autorizar el comprobante");
    const serieBloqueada = [detalle, aviso?.mensaje, data?.details].some((t) =>
      esSerieAguardandoVerificacion(typeof t === "string" ? t : null),
    );
    addToast({
      title: serieBloqueada
        ? "Serie aguardando verificación"
        : (aviso?.titulo ?? "No se pudo autorizar"),
      description: serieBloqueada
        ? "Hay un comprobante de esta serie por verificar en ARCA. Verificalo o recuperalo y después reintentá."
        : (aviso?.mensaje ?? detalle),
      color: aviso?.tono ?? "danger",
      timeout: 12000,
    });
  };

  /** Autorizar, Verificar o Recuperar un comprobante: una llamada a su ruta individual. */
  const ejecutarAccionFiscal = async (
    comprobanteId: number,
    accion: AccionFiscalCaja,
  ) => {
    if (accionEnCurso) return;
    const ruta: Record<AccionFiscalCaja, string> = {
      autorizar: "reprocesar",
      verificar: "verificar",
      recuperar: "recuperar",
    };
    setAccionEnCurso(`${comprobanteId}:${accion}`);
    try {
      const res = await fetch(
        `/api/facturacion/electronica/${comprobanteId}/${ruta[accion]}`,
        { method: "POST" },
      );
      const data = await res.json().catch(() => ({}));
      avisarResultadoAccion(accion, res.ok, data);
      refrescarTrasAccionFiscal();
    } catch (err: any) {
      addToast({
        title: "Error",
        description: err?.message ?? "No se pudo completar la acción",
        color: "danger",
      });
    } finally {
      setAccionEnCurso(null);
    }
  };

  /**
   * "Autorizar" de un comprobante. Con la fecha dentro del rango de ARCA se reprocesa
   * directo; si está fuera hay que elegir una fecha nueva, así que se abre el modal del
   * lote (de uno solo).
   */
  const handleAutorizar = (mov: any) => {
    const fecha: string | undefined = mov.Comprobante?.Fecha;
    if (fecha && !isDateInArcaRange(fecha)) {
      setSelectedKeys(new Set([String(mov.Id)]));
      onFechaBulkOpen();
      return;
    }
    void ejecutarAccionFiscal(Number(mov.ComprobanteId), "autorizar");
  };

  /** El lote cerró (finalizado o cancelado): resumen y refresco de la caja. */
  const handleLoteCerrado = useCallback(
    (cerrado: LoteFiscalRespuesta) => {
      const p = cerrado.progreso;
      const conObservaciones = p.rechazados + p.porVerificar + p.omitidos > 0;
      addToast({
        title:
          cerrado.lote.estadoGeneral === "CANCELADO"
            ? "Lote cancelado"
            : "Lote finalizado",
        description: `Autorizados: ${p.autorizados} de ${p.elegibles}. Rechazados: ${p.rechazados}. Por verificar: ${p.porVerificar}. Omitidos: ${p.omitidos}.`,
        color: conObservaciones ? "warning" : "success",
        timeout: 10000,
      });
      refrescarTrasAccionFiscal();
    },
    [refrescarTrasAccionFiscal],
  );

  // Validar si una fecha está dentro del rango permitido por ARCA (N±5 días)
  const isDateInArcaRange = (dateToCheck: string): boolean => {
    try {
      const datePart = dateToCheck.split("T")[0];
      const [year, month, day] = datePart.split("-").map(Number);
      const targetDate = new Date(Date.UTC(year, month - 1, day));

      const today = new Date();
      const todayUTC = new Date(
        Date.UTC(
          today.getUTCFullYear(),
          today.getUTCMonth(),
          today.getUTCDate(),
        ),
      );

      const diffTime = Math.abs(targetDate.getTime() - todayUTC.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      return diffDays <= 5;
    } catch {
      return false;
    }
  };

  // Calcular rango de fechas válidas
  const getArcaDateRange = (): { min: string; max: string } => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const minDate = new Date(today);
    minDate.setDate(minDate.getDate() - 5);

    const maxDate = new Date(today);
    maxDate.setDate(maxDate.getDate() + 5);

    return {
      min: minDate.toISOString().split("T")[0],
      max: maxDate.toISOString().split("T")[0],
    };
  };

  // Contar comprobantes que estarían fuera de rango con la fecha elegida
  const countComprobantesFueraDeRango = (fechaPropuesta: string): number => {
    if (!isDateInArcaRange(fechaPropuesta)) return selectedKeys.size;

    return Array.from(selectedKeys)
      .map((key) => {
        const mov = movimientos.find((m) => String(m.Id) === key);
        return mov?.Comprobante?.Fecha;
      })
      .filter((fecha) => fecha && !isDateInArcaRange(fecha)).length;
  };

  const handleBulkEmitirArca = () => {
    if (selectedKeys.size === 0) return;
    onFechaBulkOpen();
  };

  const handleConfirmBulkEmitirArca = async () => {
    if (selectedKeys.size === 0) return;

    // Validar que la fecha está dentro del rango de ARCA
    if (!isDateInArcaRange(fechaBulk)) {
      const range = getArcaDateRange();
      addToast({
        title: "Fecha fuera de rango permitido",
        description: `ARCA solo permite facturas entre ${range.min} y ${range.max}. La fecha ${fechaBulk} está fuera de rango.`,
        color: "warning",
      });
      return;
    }

    // Convertir selectedKeys a ComprobanteIds
    const comprobantesIds = Array.from(selectedKeys)
      .map((key) => {
        const mov = movimientos.find((m) => String(m.Id) === key);
        return mov?.ComprobanteId;
      })
      .filter(Boolean);

    if (comprobantesIds.length === 0) return;

    setIsReprocesando(true);

    try {
      const response = await fetch(
        "/api/facturacion/electronica/bulk-reprocesar",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            comprobantesIds,
            fecha: fechaBulk,
            tipoComprobante: tipoBulk || undefined,
          }),
        },
      );
      const data = await response.json();

      if (!response.ok) {
        throw new Error(mensajeDeErrorApi(data, "Error al crear el lote"));
      }

      // 202: el lote se procesa en segundo plano; el progreso se ve en la pantalla
      const creado = data as LoteFiscalCreado;
      setLote({ id: creado.loteId, creado });
      const { elegibles, excluidos, noEncontrados } = creado.resumen;
      addToast({
        title: elegibles > 0 ? "Lote creado" : "Ningún comprobante es elegible",
        description:
          elegibles > 0
            ? `Se procesan ${elegibles} comprobante(s) en segundo plano.${excluidos + noEncontrados > 0 ? ` Quedaron afuera ${excluidos + noEncontrados}: mirá el detalle.` : ""}`
            : "Ninguno de los seleccionados se puede autorizar ahora. Mirá los motivos en el detalle del lote.",
        color: elegibles > 0 && excluidos + noEncontrados === 0 ? "success" : "warning",
        timeout: 8000,
      });

      setSelectedKeys(new Set());
      refrescarTrasAccionFiscal();
    } catch (err: any) {
      addToast({ title: "Error", description: err.message, color: "danger" });
    } finally {
      setIsReprocesando(false);
      onFechaBulkOpenChange();
    }
  };

  const renderMovCell = useCallback(
    (mov: any, columnKey: React.Key) => {
      switch (columnKey) {
        case "fecha":
          return formatDate(mov.Fecha);
        case "descripcion":
          return (
            <div className="flex flex-col">
              <span className="text-sm font-medium">{mov.Descripcion}</span>
              {!mov._esGasto && mov.Comprobante ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                    {TIPO_COMPROBANTE_VENTA_LABELS[
                      mov.Comprobante.TipoComprobante
                    ] || "Comprobante"}
                  </span>
                  <span className="text-xs text-gray-400">
                    #{mov.Comprobante.Numero?.toString().padStart(8, "0")}
                  </span>
                </div>
              ) : null}
            </div>
          );
        case "usuario": {
          // Movimiento: quien lo registró. Gasto: autor si está en el resumen; los
          // anteriores a la autoría se muestran como histórico, nunca a nombre de otro.
          const autor = mov._esGasto
            ? mov._gasto?.UsuarioId != null
              ? (autoresPorId.get(String(mov._gasto.UsuarioId)) ?? "-")
              : ETIQUETA_SIN_AUTOR_CIERRE
            : mov.Usuario?.Nombre || "-";
          return (
            <span
              className={`text-sm ${autor === ETIQUETA_SIN_AUTOR_CIERRE ? "text-slate-400 italic" : "text-slate-700"}`}
            >
              {autor}
            </span>
          );
        }
        case "facturaElectronica": {
          if (mov._esGasto) {
            return (
              <span className="text-[10px] text-gray-400 font-medium">
                No aplica
              </span>
            );
          }
          if (!mov.Comprobante) return <span className="text-gray-300">-</span>;

          const esTipoAfip = TIPOS_AFIP.includes(
            mov.Comprobante.TipoComprobante,
          );
          const fe = mov.Comprobante.FacturaElectronica;
          const estadoFiscal = estadoVisibleDeMovimiento(fe, esTipoAfip, emiteConArca);
          const chip = <EstadoFiscalChip estado={estadoFiscal} />;

          // Rechazada / No con detalle de ARCA: tooltip con el error
          if (
            (estadoFiscal === "Rechazada" || estadoFiscal === "No") &&
            fe?.Observaciones
          ) {
            return (
              <Tooltip
                content={
                  <div className="max-w-xs p-2">
                    <p className="font-bold text-red-400 text-xs mb-1">
                      Detalle de ARCA:
                    </p>
                    <p className="text-xs text-white leading-relaxed overflow-hidden">
                      {parseArcaObservations(fe.Observaciones)}
                    </p>
                  </div>
                }
                placement="top"
                classNames={{
                  content: "bg-slate-800 text-white border border-slate-600",
                }}
              >
                <div className="flex items-center justify-center cursor-help">
                  {chip}
                </div>
              </Tooltip>
            );
          }

          // Sin autorizar y con la fecha fuera del rango de ARCA: avisar
          if (
            estadoFiscal === "No" &&
            mov.Comprobante.Fecha &&
            !isDateInArcaRange(mov.Comprobante.Fecha)
          ) {
            const range = getArcaDateRange();
            return (
              <Tooltip
                content={
                  <div className="max-w-xs p-2">
                    <p className="font-bold text-orange-400 text-xs mb-1">
                      Fecha fuera de rango ARCA
                    </p>
                    <p className="text-xs text-white leading-relaxed">
                      Este comprobante tiene fecha {mov.Comprobante.Fecha}. ARCA
                      solo permite facturas entre {range.min} y {range.max}.
                      Al autorizarlo vas a poder elegir una fecha nueva.
                    </p>
                  </div>
                }
                placement="top"
                classNames={{
                  content: "bg-slate-800 text-white border border-slate-600",
                }}
              >
                <div className="flex items-center justify-center gap-1 cursor-help">
                  {chip}
                  <AlertTriangle size={14} className="text-[#FF6100]" />
                </div>
              </Tooltip>
            );
          }

          return <div className="flex items-center justify-center">{chip}</div>;
        }
        case "tipo":
          return (
            <Chip
              size="sm"
              variant="flat"
              color={
                mov.TipoMovimiento === TIPO_MOVIMIENTO.ENTRADA
                  ? "success"
                  : "danger"
              }
            >
              {mov.TipoMovimiento === TIPO_MOVIMIENTO.ENTRADA
                ? "Entrada"
                : "Salida"}
            </Chip>
          );
        case "monto":
          return (
            <span
              className={`font-semibold ${mov.TipoMovimiento === TIPO_MOVIMIENTO.ENTRADA ? "text-success" : "text-danger"}`}
            >
              {mov.TipoMovimiento === TIPO_MOVIMIENTO.ENTRADA ? "+" : "-"}
              {formatMoney(mov.Monto)}
            </span>
          );
        case "acciones":
          if (mov._esGasto) {
            return (
              <Button
                isIconOnly
                size="sm"
                variant="light"
                onPress={() => handleViewGasto(mov._gasto.Id)}
              >
                <Eye size={18} className="text-gray-500" />
              </Button>
            );
          }
          if (!mov.ComprobanteId) {
            return <span className="text-gray-300">-</span>;
          }

          const esTipoAfipAcciones =
            !!mov.Comprobante &&
            TIPOS_AFIP.includes(mov.Comprobante.TipoComprobante);
          const estadoFa = estadoVisibleDeMovimiento(
            mov.Comprobante?.FacturaElectronica,
            esTipoAfipAcciones,
            emiteConArca,
          );
          // Autorizar necesita que el comercio emita con ARCA; verificar y recuperar no
          const accionesFa = accionesFiscalesDe(
            estadoFa,
            permisosFiscales,
          ).filter((a) => a !== "autorizar" || emiteConArca);
          const comprobanteId = Number(mov.ComprobanteId);
          const enCurso = accionEnCurso !== null;

          return (
            <div className="flex items-center gap-1">
              <Tooltip content="Ver detalle" placement="top">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  aria-label="Ver detalle"
                  onPress={() => handleViewTicket(mov.ComprobanteId)}
                >
                  <Eye size={18} className="text-gray-500" />
                </Button>
              </Tooltip>
              <Tooltip content="Reimprimir ticket" placement="top">
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  aria-label="Reimprimir ticket"
                  onPress={() => handleReimprimirTicket(mov.ComprobanteId)}
                >
                  <Printer size={18} className="text-gray-500" />
                </Button>
              </Tooltip>
              {accionesFa.includes("autorizar") ? (
                <Tooltip
                  content={
                    estadoFa === "Rechazada"
                      ? "Reintentar autorización en ARCA"
                      : "Autorizar en ARCA"
                  }
                  placement="top"
                >
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label="Autorizar"
                    isLoading={accionEnCurso === `${comprobanteId}:autorizar`}
                    isDisabled={enCurso}
                    onPress={() => handleAutorizar(mov)}
                  >
                    <Send size={18} className="text-[#0066FF]" />
                  </Button>
                </Tooltip>
              ) : null}
              {accionesFa.includes("verificar") ? (
                <Tooltip content="Verificar en ARCA" placement="top">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label="Verificar en ARCA"
                    isLoading={accionEnCurso === `${comprobanteId}:verificar`}
                    isDisabled={enCurso}
                    onPress={() =>
                      void ejecutarAccionFiscal(comprobanteId, "verificar")
                    }
                  >
                    <SearchCheck size={18} className="text-[#6D28D9]" />
                  </Button>
                </Tooltip>
              ) : null}
              {accionesFa.includes("recuperar") ? (
                <Tooltip content="Recuperar autorización" placement="top">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    aria-label="Recuperar"
                    isLoading={accionEnCurso === `${comprobanteId}:recuperar`}
                    isDisabled={enCurso}
                    onPress={() =>
                      void ejecutarAccionFiscal(comprobanteId, "recuperar")
                    }
                  >
                    <DatabaseBackup size={18} className="text-[#FF6100]" />
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          );
        default:
          return null;
      }
    },
    [
      handleViewTicket,
      handleViewGasto,
      handleReimprimirTicket,
      handleAutorizar,
      ejecutarAccionFiscal,
      permisosFiscales,
      accionEnCurso,
      tieneAFIP,
      emiteConArca,
      autoresPorId,
    ],
  );

  const formatMoney = (val: number) =>
    Number(val).toLocaleString("es-AR", {
      style: "currency",
      currency: "ARS",
    });

  const formatDate = (date: string) =>
    new Date(date).toLocaleString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 pb-4">
        {/* Entradas del día — skeleton */}
        <Skeleton className="h-6 w-52 rounded-lg" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="rounded-xl h-28" />
          ))}
        </div>

        {/* Salidas del día — skeleton */}
        <Skeleton className="h-6 w-48 rounded-lg" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="rounded-xl h-28" />
          ))}
        </div>

        {/* Movimientos — skeleton de tabla */}
        <Skeleton className="h-6 w-40 rounded-lg" />
        <GenericTable
          data={[]}
          columns={movimientosColumns}
          isLoading={true}
          isError={false}
          search=""
          onSearchChange={() => {}}
          page={1}
          onPageChange={() => {}}
          paginationMeta={{ total: 0, page: 1, limit: 10, totalPages: 1 }}
          renderCell={() => null}
        />
      </div>
    );
  }

  const handleConfirmarCierre = async (datos: DatosCierre) => {
    // Ordinario: el servidor toma la caja de la sesión. Excepcional: se manda la
    // caja que se cierra y el motivo (se rechaza si ya no es la abierta).
    const respuesta = await cerrarCaja({
      montoCierre: datos.montoCierre,
      motivoDiferencia: datos.motivoDiferencia,
      ...(modoCierre === "EXCEPCIONAL"
        ? {
            cajaId: cajaActual!.Id,
            motivoCierreExcepcional: datos.motivoCierreExcepcional,
          }
        : {}),
    });
    onCerrarChange();
    addToast({
      title: "Caja cerrada",
      description:
        modoCierre === "EXCEPCIONAL"
          ? "La caja se cerró exitosamente (cierre excepcional)"
          : "La caja se cerró exitosamente",
      color: "success",
    });
    if ((respuesta.pendientesExceptuados ?? 0) > 0) {
      addToast({
        title: "Cobros pendientes sin resolver",
        description: `El cierre excepcional dejó ${respuesta.pendientesExceptuados} cobro(s) pendiente(s) de esta sucursal. Siguen pendientes: cobralos en la próxima caja.`,
        color: "warning",
      });
    }
    // POR_USUARIO: cerró con pendientes porque quedan otras cajas operativas.
    if ((respuesta.pendientesInformados ?? 0) > 0) {
      addToast({
        title: "Cobros pendientes en la sucursal",
        description: `Quedan ${respuesta.pendientesInformados} cobro(s) pendiente(s) en esta sucursal. No se tocaron: los cobra quien tenga una caja abierta.`,
        color: "warning",
      });
    }
    if (respuesta.pendientesNoAsignados > 0) {
      addToast({
        title: "Cobros pendientes sin sucursal",
        description: `Hay ${respuesta.pendientesNoAsignados} cobro(s) pendiente(s) históricos sin sucursal asignada. No bloquearon este cierre.`,
        color: "warning",
      });
    }
  };

  // En POR_USUARIO otros cajeros pueden tener su caja abierta y el usuario no:
  // se le pide abrir la suya (nunca se le muestra la ajena).
  const sinCajaPropia =
    sesion?.modalidadCajasAbiertas === "POR_USUARIO" &&
    (!isCajaAbierta || !cajaActual);

  // Caja Cerrada State
  if (!isCajaAbierta || !cajaActual) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-6 text-gray-500 px-4">
        <div className="p-6 rounded-full bg-gray-50 border border-gray-200">
          <Lock className="w-10 h-10 sm:w-16 sm:h-16 text-gray-300" />
        </div>
        <div className="text-center max-w-xs">
          <h2 className="text-lg sm:text-xl font-semibold text-gray-700">
            {sinCajaPropia ? "Tu caja está cerrada" : "La caja está cerrada"}
          </h2>
          <p className="text-sm mt-1">
            {sinCajaPropia
              ? "No tenés una caja abierta en esta sucursal. Abrí tu caja para operar."
              : "Debés abrir la caja para comenzar a registrar operaciones."}
          </p>
        </div>
        <Button
          onPress={() => onAbrirChange()}
          className="bg-[#0F2233] text-white font-semibold px-5 h-10 rounded-xl gap-2 hover:bg-[#0F2233]/80 transition-all shadow-sm text-sm"
          startContent={<Unlock size={15} strokeWidth={2.5} />}
        >
          {sinCajaPropia ? "Abrir mi caja" : "Abrir Caja"}
        </Button>

        <ModalAbrirCaja open={isAbrirOpen} onClose={onAbrirChange} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-800 tracking-tight">
              Caja Actual
            </h1>
            <p className="text-slate-500 text-sm">
              Abierta por {responsableNombre || "Usuario"}
              {" · "}
              {formatDate(cajaActual.FechaApertura)}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            onPress={() => handlePrintReporteCaja()}
            variant="flat"
            className="flex-1 sm:flex-none h-9 px-4 rounded-xl text-sm font-medium"
            startContent={<Printer size={14} />}
          >
            Reporte
          </Button>
          {puedeCerrarOrdinario && (
            <Button
              onPress={() => onCerrarChange()}
              className="flex-1 sm:flex-none bg-[#0F2233] text-white font-semibold px-4 h-9 rounded-xl gap-2 hover:bg-[#0F2233]/80 transition-all shadow-sm text-sm"
              startContent={<Lock size={14} strokeWidth={2.5} />}
            >
              Cerrar Caja
            </Button>
          )}
          {puedeCerrarExcepcional && (
            <Button
              onPress={() => onCerrarChange()}
              className="flex-1 sm:flex-none bg-amber-600 text-white font-semibold px-4 h-9 rounded-xl gap-2 hover:bg-amber-700 transition-all shadow-sm text-sm"
              startContent={<ShieldAlert size={14} strokeWidth={2.5} />}
            >
              Cierre excepcional
            </Button>
          )}
        </div>
      </div>

      <EstadoSesion
        sesion={sesion}
        caja={cajaActual}
        puedeCerrarExcepcional={puedeCerrarExcepcional}
      />

      <CajaResumenCompartido
        caja={cajaActual}
        resumenFinanciero={resumenFinanciero}
        isLoading={isLoading}
      >
        {/* Movements Table Section */}
        <div className="flex flex-col gap-2">
          <h2 className="text-base sm:text-lg font-semibold flex items-center gap-2">
            <TrendingUp size={18} className="text-[#69b0c3]" />
            Movimientos
          </h2>
        </div>
        <AvisoListaTruncada listaMovimientos={listaMovimientos} />
        {lote && (
          <Card
            className="shadow-sm border border-slate-200 bg-white rounded-2xl"
            data-testid="lote-fiscal-card"
          >
            <CardBody className="gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-800">
                  Autorización de facturas en ARCA
                </h3>
                <Button
                  isIconOnly
                  size="sm"
                  variant="light"
                  aria-label="Ocultar progreso del lote"
                  onPress={() => setLote(null)}
                >
                  <X size={16} className="text-slate-500" />
                </Button>
              </div>
              <LoteFiscalProgreso
                key={lote.id}
                loteId={lote.id}
                creado={lote.creado}
                puedeCancelar={permisosFiscales.puedeEscribir}
                onCerrado={handleLoteCerrado}
              />
            </CardBody>
          </Card>
        )}
        <Card className="shadow-sm border-none bg-white rounded-2xl">
          <CardBody className="p-0">
            <GenericTable
              data={paginatedMovimientos}
              columns={movimientosColumns}
              isLoading={false}
              isError={false}
              search={movSearch}
              onSearchChange={(val) => {
                setMovSearch(val);
                setMovPage(1);
              }}
              searchPlaceholder="Buscar movimiento..."
              page={movPage}
              onPageChange={setMovPage}
              paginationMeta={movPaginationMeta}
              isRefreshing={isFetching || isReprocesando}
              onRefresh={refetch}
              renderCell={renderMovCell}
              emptyText="No hay movimientos registrados."
              printConfig={{ title: "Movimientos de Caja" }}
              enableSelection={true}
              selectedKeys={selectedKeys}
              onSelectionChange={(keys) => {
                if (keys === "all") {
                  setSelectedKeys(
                    new Set(filteredMovimientos.map((m) => String(m.Id))),
                  );
                } else {
                  setSelectedKeys(keys as Set<string>);
                }
              }}
              selectedCount={selectedKeys.size}
              onClearSelection={() => setSelectedKeys(new Set())}
              bulkActionsDropdown={
                fiscal?.afipHabilitado &&
                tieneAFIP &&
                permisosFiscales.puedeEscribir &&
                !isReprocesando
                  ? [
                      {
                        key: "emitir-arca",
                        label: "Emitir Facturas Electrónicas",
                        onClick: () => handleBulkEmitirArca(),
                      },
                    ]
                  : undefined
              }
              extraSearchContent={
                tieneAFIP ? (
                  <Button
                    size="sm"
                    variant={filtroPendientes ? "solid" : "flat"}
                    color={filtroPendientes ? "warning" : "default"}
                    onPress={() => {
                      setFiltroPendientes(!filtroPendientes);
                      setMovPage(1);
                      setSelectedKeys(new Set());
                    }}
                    startContent={<AlertTriangle size={14} />}
                    className="hidden sm:flex h-8 px-3 rounded-lg text-xs font-semibold"
                  >
                    {filtroPendientes ? "Mostrando: Sin FE" : "Filtrar sin FE"}
                  </Button>
                ) : undefined
              }
              extraMenuItems={
                tieneAFIP
                  ? [
                      {
                        key: "filtrar-sin-fe",
                        label: filtroPendientes
                          ? "✓ Mostrando: Sin FE"
                          : "Filtrar sin FE",
                        icon: (
                          <AlertTriangle
                            size={16}
                            className={
                              filtroPendientes
                                ? "text-amber-600"
                                : "text-slate-500"
                            }
                          />
                        ),
                        isActive: filtroPendientes,
                        onPress: () => {
                          setFiltroPendientes(!filtroPendientes);
                          setMovPage(1);
                          setSelectedKeys(new Set());
                        },
                      },
                    ]
                  : []
              }
            />
          </CardBody>
        </Card>
      </CajaResumenCompartido>

      {/* Modal de cierre: ordinario (responsable) o excepcional (supervisión) */}
      {cierre && (
        <ModalCerrarCaja
          isOpen={isCerrarOpen}
          onOpenChange={onCerrarChange}
          modo={modoCierre}
          cierre={cierre}
          responsableNombre={responsableNombre}
          gananciaVentas={cajaActual.GananciaVentas}
          inconsistente={resumenFinanciero?.integro === false}
          isClosing={isClosing}
          onConfirmar={handleConfirmarCierre}
          onImprimir={() => handlePrintReporteCaja()}
        />
      )}

      {/* Hidden Ticket Component for Printing */}
      <div style={{ display: "none" }}>
        <div ref={reporteCajaRef}>
          {cajaActual && (
            <ReporteCajaImprimible
              cajaActual={cajaActual}
              resumenFinanciero={resumenFinanciero}
              listaMovimientos={listaMovimientos}
              nombreEmpresa={
                configuracion?.nombreFantasia || configuracion?.razonSocial
              }
            />
          )}
        </div>
      </div>

      {/* Modal Fecha Emisión Masiva */}
      <Modal
        isOpen={isFechaBulkOpen}
        onOpenChange={onFechaBulkOpenChange}
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
      >
        <ModalContent>
          <ModalHeader className="flex items-center gap-2">
            <Calendar size={18} className="text-[#67afc3]" />
            <span>Fecha de Emisión Masiva</span>
          </ModalHeader>
          <ModalBody className="gap-4">
            {isReprocesando ? (
              <div className="flex flex-col items-center justify-center py-8 gap-4">
                <Spinner
                  size="lg"
                  color="current"
                  classNames={{ circle1: "border-b-[#67afc3]" }}
                />
                <div className="text-center">
                  <p className="text-sm font-semibold text-slate-700">
                    Creando el lote...
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Preparando {selectedKeys.size} comprobante(s) para ARCA con
                    fecha {fechaBulk}. El envío sigue en segundo plano.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-600">
                  Se aplicará esta fecha a los{" "}
                  <strong>{selectedKeys.size}</strong> comprobante(s)
                  seleccionado(s) antes de enviarlos a ARCA. Se procesan en un
                  lote, en segundo plano: podés seguir el progreso en esta
                  pantalla.
                </p>

                {/* Rango permitido por ARCA */}
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
                  <p className="text-xs font-bold text-blue-700 mb-1">
                    ℹ️ Rango permitido por ARCA:
                  </p>
                  <p className="text-sm text-blue-600">
                    {getArcaDateRange().min} a {getArcaDateRange().max} (±5 días
                    desde hoy)
                  </p>
                </div>

                <Input
                  type="date"
                  label="Fecha de emisión"
                  value={fechaBulk}
                  onValueChange={setFechaBulk}
                  min={getArcaDateRange().min}
                  max={getArcaDateRange().max}
                  variant="bordered"
                  classNames={{
                    label: "font-semibold text-slate-600",
                    inputWrapper:
                      "border-2 hover:border-[#67afc3]/50 focus-within:!border-[#67afc3]",
                  }}
                />

                {/* Tipo de comprobante */}
                {tiposFiscalesBulk.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-slate-600">
                      Tipo de comprobante{" "}
                      <span className="text-slate-400 font-normal">
                        (opcional)
                      </span>
                    </span>
                    <Select
                      placeholder="Mantener tipo actual"
                      selectedKeys={tipoBulk ? [String(tipoBulk)] : []}
                      onSelectionChange={(keys) => {
                        const val = Array.from(keys)[0];
                        if (val) setTipoBulk(Number(val));
                      }}
                      variant="bordered"
                      classNames={{
                        trigger:
                          "border-2 hover:border-[#67afc3]/50 focus-within:!border-[#67afc3] min-h-unit-10",
                      }}
                    >
                      {tiposFiscalesBulk.map((tipo) => (
                        <SelectItem
                          key={String(tipo.value)}
                          textValue={tipo.label}
                        >
                          {tipo.label}
                        </SelectItem>
                      ))}
                    </Select>
                    <p className="text-xs text-slate-400">
                      Si seleccionás un tipo, se cambiará en todos los
                      comprobantes antes de emitir.
                    </p>
                  </div>
                )}

                {/* Advertencia si está fuera de rango */}
                {!isDateInArcaRange(fechaBulk) && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex gap-2">
                    <AlertTriangle
                      size={16}
                      className="text-red-600 flex-shrink-0 mt-0.5"
                    />
                    <div>
                      <p className="text-xs font-bold text-red-700">
                        Fecha fuera de rango ARCA
                      </p>
                      <p className="text-xs text-red-600 mt-0.5">
                        ARCA rechazará todos los comprobantes con esta fecha.
                        Selecciona una fecha entre {getArcaDateRange().min} y{" "}
                        {getArcaDateRange().max}.
                      </p>
                    </div>
                  </div>
                )}

                {/* Información de comprobantes fuera de rango */}
                {isDateInArcaRange(fechaBulk) &&
                  countComprobantesFueraDeRango(fechaBulk) > 0 && (
                    <div className="p-3 rounded-lg bg-yellow-50 border border-yellow-200 flex gap-2">
                      <AlertTriangle
                        size={16}
                        className="text-yellow-600 flex-shrink-0 mt-0.5"
                      />
                      <div>
                        <p className="text-xs font-bold text-yellow-700">
                          Comprobantes con fechas antiguas detectados
                        </p>
                        <p className="text-xs text-yellow-600 mt-0.5">
                          {countComprobantesFueraDeRango(fechaBulk)} de los{" "}
                          {selectedKeys.size} comprobante(s) tienen fechas fuera
                          del rango de ±5 días. ARCA los rechazará. Considera
                          cambiar la fecha de esos comprobantes primero.
                        </p>
                      </div>
                    </div>
                  )}
              </>
            )}
          </ModalBody>
          <ModalFooter>
            {isReprocesando ? (
              <Button
                variant="flat"
                isDisabled
                className="font-semibold text-slate-400"
              >
                Cancelar
              </Button>
            ) : (
              <Button
                variant="flat"
                onPress={onFechaBulkOpenChange}
                className="font-semibold text-slate-600"
              >
                Cancelar
              </Button>
            )}
            <Button
              onPress={handleConfirmBulkEmitirArca}
              isLoading={isReprocesando}
              isDisabled={!isDateInArcaRange(fechaBulk) || isReprocesando}
              className="modal-primary-action font-semibold disabled:opacity-50"
            >
              {isReprocesando
                ? "Creando lote..."
                : `Emitir ${selectedKeys.size} comprobante(s)`}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
