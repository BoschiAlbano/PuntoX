"use client";

import { extractErrorMessage } from "@/lib/auth/errorHandler";
import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Input,
  Select,
  SelectItem,
  addToast,
  Skeleton,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
} from "@heroui/react";
import { ModalAbrirCaja } from "@/components/caja/ModalAbrirCaja";
import { AvisoSinMedios, BotonesSubtipo, DetallePago } from "@/components/pagos/DetallePago";
import { faltaSubtipo, lineaParaEnviar, usePagoNuevo } from "@/components/pagos/usePagoNuevo";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Trash2,
  Plus,
  X,
  Wallet,
  CreditCard,
  Banknote,
  ArrowRightLeft,
  AlertTriangle,
  Clock,
  DollarSign,
  Printer,
} from "lucide-react";
import {
  TIPO_PAGO,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useCaja } from "@/hooks/useCaja";
import { useVentaStore } from "@/store/ventaStore";
import { useUserStore } from "@/store/useUserStore";
import { avisoFiscalDe } from "@/lib/facturacion/avisoFiscal";
import { useReactToPrint } from "react-to-print";
import { TicketImpresion } from "./TicketImpresion";
import CompartirComprobante from "@/components/comprobantes/CompartirComprobante";
import { etiquetaComprobante } from "@/lib/utils/whatsapp";
import type { FacturaElectronicaCompartible } from "@/lib/comprobantes/compartible";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import { condicionVaACtaCte, TEXTO_CONDICION_PEDIDO } from "./modoPedido";

/** Última venta registrada: alimenta la barra con "Reimprimir" y "Compartir" (§5.5). */
interface UltimaVenta {
  comprobanteId: number;
  tipoComprobante: number;
  /** Registro de ARCA para la regla R4; `null` si la venta no pasó por ARCA. */
  facturaElectronica: FacturaElectronicaCompartible | null;
  etiqueta: string;
  nombreCliente: string | null;
  telefonoCliente: string | null;
  comercio: string | null;
}

/** Monto del aviso: sin decimales si es entero ("$85.000"), con dos si no. */
function montoAviso(valor: number): string {
  const entero = Number.isInteger(valor);
  return `$${valor.toLocaleString("es-AR", {
    minimumFractionDigits: entero ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Saldo del cliente y, si tiene deuda vencida, el aviso "Tiene $85.000 vencidos
 * hace 12 días". Es informativo: no bloquea la venta (SPEC-CTA-001, R6). Se ve
 * con o sin la cuenta corriente activa (D11).
 */
function AvisoDeudaCliente({ cliente }: { cliente: any }) {
  const datos = cliente?.Persona_Cliente;
  if (!cliente?.Id || !datos) return null;
  const saldo = Number(datos.SaldoActual ?? 0);
  const vencido = Number(datos.Vencido ?? 0);
  const dias = Number(datos.DiasAtraso ?? 0);
  if (saldo === 0 && vencido <= 0) return null;

  return (
    <div
      className="px-4 py-2 border-b border-[#E2E8F0] bg-white flex flex-col gap-0.5 shrink-0"
      data-testid="aviso-deuda-cliente"
    >
      <p className="text-xs text-slate-500">
        Saldo en cuenta corriente:{" "}
        <b className={saldo > 0 ? "text-slate-800" : "text-emerald-600"}>
          {saldo < 0 ? "−" : ""}
          {montoAviso(Math.abs(saldo))}
        </b>
        {saldo < 0 && " (a favor)"}
      </p>
      {vencido > 0 && (
        <p
          className="text-xs font-semibold text-red-600"
          data-testid="aviso-vencido"
        >
          Tiene {montoAviso(vencido)} vencidos hace {dias}{" "}
          {dias === 1 ? "día" : "días"}
        </p>
      )}
    </div>
  );
}

interface VentaFooterProps {
  subtotal: number;
  descuento: number;
  setDescuento: (v: number) => void;
  total: number;
  items: any[];
  cliente: any;
  tipoComprobante: number;
  handleLimpiar: () => void;
  /** Modo pedido: cancelar la venta es salir del pedido y volver a `/ventas`. */
  onSalirPedido?: () => void;
  /** Con un artículo sin confirmar no se cobra (SPEC-VENT-002, PD7). */
  hayArticuloEnEspera?: boolean;
}

export default function VentaFooter({
  subtotal,
  descuento,
  setDescuento,
  total,
  items,
  cliente,
  tipoComprobante,
  handleLimpiar,
  onSalirPedido,
  hayArticuloEnEspera = false,
}: VentaFooterProps) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [isSaving, setIsSaving] = useState(false);
  const { configuracion, fiscal } = useConfiguracion({
    enableConfiguracion: true,
    enableFiscal: true,
  });
  const { cajaActual, abrirCaja, isLoading } = useCaja({
    enableCaja: true,
  });

  // Global Store
  const { pagos, addPago, removePago, setPagos, pedido } = useVentaStore();
  const { currentBranch } = useUserStore();

  // ── Modo pedido (SPEC-PROV-006, PD6 y D19) ──
  /** Cobro bloqueado si la sucursal activa no es el depósito del pedido (D1). */
  const bloqueoSucursal =
    !!pedido &&
    (!currentBranch?.Id || String(currentBranch.Id) !== String(pedido.depositoId));
  /** Ya entregado: siempre a cuenta corriente y sin descuento (SPEC-CALLE-002 D9, PQ3). */
  const entregado = pedido?.entregado;
  const pedidoACtaCte = !!pedido && (!!entregado || condicionVaACtaCte(pedido.condicionPago));
  /** Mientras nadie toque las formas de pago, la de la condición acompaña al total. */
  const pagoAutomaticoRef = React.useRef(true);
  /** Adónde se vuelve al terminar: el detalle del pedido o Caja › Cobros. */
  const destinoPedidoRef = React.useRef<string | null>(null);
  const irAlDestino = () => {
    const destino = destinoPedidoRef.current;
    if (!destino) return;
    destinoPedidoRef.current = null;
    router.push(destino);
  };

  // Payment Logic State
  // Un pedido contra entrega admite cuenta corriente sin activar (D19)
  const ofreceCtaCte =
    !!cliente?.Persona_Cliente?.ActivarCtaCte ||
    pedido?.condicionPago === "CONTRA_ENTREGA" ||
    !!entregado;
  const nuevo = usePagoNuevo({
    operacion: "VENTA",
    uso: "venta",
    pagos,
    excluir: ofreceCtaCte ? [] : [TIPO_PAGO.CUENTA_CORRIENTE],
  });
  const [currentMonto, setCurrentMonto] = useState<string>("");

  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);

  const [openModalAbrirCaja, setOpenModalAbrirCaja] = useState(false);

  // ── Keyboard shortcuts (F10 → confirmar, Escape → cancelar) ──
  const handleFinalizeSaleRef = React.useRef<() => void>(() => {});
  const itemsLengthRef = React.useRef(items.length);
  itemsLengthRef.current = items.length;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tag = target?.tagName;
      const isProductSearch = target?.id === "product-search-input";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) && !isProductSearch)
        return;
      if (document.querySelector('[data-slot="backdrop"]')) return;

      if (e.key === "F10") {
        e.preventDefault();
        handleFinalizeSaleRef.current();
      }
      if (e.key === "Escape" && itemsLengthRef.current > 0) {
        e.preventDefault();
        setIsCancelModalOpen(true);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ticket Printing
  const [lastSaleData, setLastSaleData] = useState<any>(null);
  const [ultimaVenta, setUltimaVenta] = useState<UltimaVenta | null>(null);
  const ticketRef = React.useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: ticketRef,
    documentTitle: "Ticket de Venta",
    // En modo pedido se vuelve recién cuando termina de imprimir
    onAfterPrint: () => irAlDestino(),
    onPrintError: () => irAlDestino(),
    pageStyle: `
      @page {
        size: 58mm auto;
        margin: 0;
      }
      @media print {
        body {
          margin: 0;
          padding: 0;
        }
        * {
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
      }
    `,
  });

  const totalPagado = pagos.reduce((acc, p) => acc + p.monto, 0);
  const restante = total - totalPagado;

  // Modo diferido: PuestoCajaSeparado activo + factura A/B/C
  // Un pedido se cobra en el momento: nunca queda diferido (D8)
  const modoDiferido =
    !pedido &&
    !!configuracion?.puestoCajaSeparado &&
    [
      TIPO_COMPROBANTE_VENTA.FACTURA_A,
      TIPO_COMPROBANTE_VENTA.FACTURA_B,
      TIPO_COMPROBANTE_VENTA.FACTURA_C,
    ].includes(tipoComprobante as 1 | 2 | 3);

  // Forma de pago de la condición del pedido (D19): cuenta corriente por el total
  const pedidoId = pedido?.id;
  useEffect(() => {
    pagoAutomaticoRef.current = true;
  }, [pedidoId]);
  useEffect(() => {
    if (!pedidoACtaCte || !pagoAutomaticoRef.current || items.length === 0) return;
    setPagos(
      total > 0
        ? [{ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: Number(total.toFixed(2)) }]
        : [],
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoACtaCte, pedidoId, total, items.length]);

  // Aviso si la forma de pago no es la de la condición del pedido (D19)
  const pagoDifiereDeCondicion =
    !!pedido &&
    pagos.length > 0 &&
    (pedidoACtaCte
      ? pagos.some((p) => p.tipoPago !== TIPO_PAGO.CUENTA_CORRIENTE)
      : pagos.some((p) => p.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE));

  // Reset payments if items are cleared
  useEffect(() => {
    if (items.length === 0) {
      setPagos([]);
      nuevo.elegir(null);
      setCurrentMonto("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, setPagos]);

  useEffect(() => {
    if (restante > 0.001) {
      setCurrentMonto(restante.toFixed(2));
    } else {
      setCurrentMonto("");
    }
  }, [totalPagado, total, restante]);

  // La barra de última venta se va al cargar el primer artículo de la venta
  // siguiente (items pasa de vacío a no vacío).
  const habiaItemsRef = React.useRef(items.length > 0);
  useEffect(() => {
    const hayItems = items.length > 0;
    if (hayItems && !habiaItemsRef.current) setUltimaVenta(null);
    habiaItemsRef.current = hayItems;
  }, [items.length]);

  const handleAddPayment = () => {
    pagoAutomaticoRef.current = false;
    const montoVal = parseFloat(currentMonto);
    if (isNaN(montoVal) || montoVal <= 0) return;

    const { linea, error } = nuevo.armar(montoVal);
    if (!linea) {
      addToast({ title: "Atención", description: error, color: "warning" });
      return;
    }

    // Validación de Límite de Cuenta Corriente
    if (
      linea.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE &&
      cliente?.Persona_Cliente?.TieneLimiteCompra
    ) {
      const margenDisponible = cliente.Persona_Cliente.MargenDisponible ?? 0;
      const pagosCtaCteAcumulados = pagos
        .filter((p) => p.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE)
        .reduce((sum, p) => sum + p.monto, 0);

      const nuevoTotalCtaCte = pagosCtaCteAcumulados + montoVal;

      if (nuevoTotalCtaCte > margenDisponible) {
        addToast({
          title: "Límite Excedido",
          description: `El monto excede el margen disponible del cliente ($${(margenDisponible - pagosCtaCteAcumulados).toFixed(2)})`,
          color: "danger",
        });
        return;
      }
    }

    addPago(linea);
    nuevo.elegir(null);
  };

  const handleRemovePayment = (index: number) => {
    pagoAutomaticoRef.current = false;
    const quitado = pagos[index];
    removePago(index);
    // Al agregar un pago el selector pasa a proponer otro método (ej. Tarjeta).
    // Al quitarlo se vuelve a ese método: si no, el siguiente "Agregar pago" se
    // registraba con el otro sin que el cajero lo note.
    if (quitado) nuevo.elegir(quitado.tipoPago);
  };

  const createSaleMutation = useMutation({
    mutationFn: async (saleData: any) => {
      const res = await fetch("/api/comprobantes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saleData),
      });
      if (!res.ok) {
        const err = await res.json();
        // El error puede venir como texto o como { message } (handleError)
        throw new Error(extractErrorMessage(err, "Error al crear venta"));
      }
      return res.json();
    },
    onSuccess: (data) => {
      // Se calcula antes de limpiar: la venta del pedido termina volviendo a su pantalla
      const destinoDelPedido = pedido
        ? pedido.desde === "caja"
          ? "/caja/cobros?tab=pedidos"
          : `/portal-proveedor/pedidos/${pedido.id}`
        : null;
      // Se vendió por encima del disponible con stock negativo permitido (D25):
      // la venta ya está hecha, solo se avisa
      if (Array.isArray(data.avisosStock) && data.avisosStock.length > 0) {
        addToast({
          title: "Stock comprometido",
          description: data.avisosStock.join(". "),
          color: "warning",
          timeout: 12000,
        });
      }

      // Modo diferido: no imprimir, invalidar cobros-pendientes
      if (data.comprobante.esDiferido) {
        addToast({
          title: "Factura registrada",
          description: `Factura #${data.comprobante.numero} pendiente de cobro en Caja.`,
        });
        queryClient.invalidateQueries({ queryKey: ["cobros-pendientes"] });
        queryClient.invalidateQueries({ queryKey: ["productos"] });
        setUltimaVenta(null);
        handleLimpiar();
        setIsSaving(false);
        if (destinoDelPedido) router.push(destinoDelPedido);
        return;
      }

      // Prepare data for printing BEFORE clearing state
      const ticketData = {
        items: [...items], // Copy items
        cliente: cliente,
        subtotal: items.reduce(
          (acc: number, item: any) => acc + item.subtotal,
          0,
        ),
        descuento: subtotal * (descuento / 100),
        total: total,
        fecha: data.comprobante.fecha,
        numeroComprobante: data.comprobante.numero,
        tipoComprobante: getTipoComprobanteLabel(tipoComprobante),
        formasPago: pagos.map(nuevo.conNombres),
        pie: configuracion?.observacionPieFactura,
        arcaStatus: data.comprobante.arcaStatus,
        estadoFiscal: data.comprobante.fiscal?.estadoVisible ?? null,
        cae: data.comprobante.cae,
        caeFchVto: data.comprobante.caeFchVto,
        cuitEmisor: fiscal?.cuit || configuracion?.cuit || "",
        puntoVentaNum: currentBranch?.PuntoVentaAfip
          ? Number(currentBranch.PuntoVentaAfip)
          : fiscal?.puntoVenta
            ? Number(fiscal.puntoVenta)
            : 1,
        cbteNro: data.comprobante.cbteNumero ?? data.comprobante.numero,
        datosImpresion: data.comprobante.datosImpresion ?? null,
      };

      setLastSaleData(ticketData);

      // Barra de última venta: se arma antes de limpiar (cliente y totales)
      const tipoVenta: number = data.comprobante.tipoComprobante ?? tipoComprobante;
      const arcaStatus: string | null = data.comprobante.arcaStatus ?? null;
      const conCae =
        arcaStatus === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO &&
        !!data.comprobante.cae;
      const nombreCliente = cliente?.Nombre
        ? `${cliente.Nombre} ${cliente.Apellido ?? ""}`.trim()
        : null;
      setUltimaVenta({
        comprobanteId: Number(data.comprobante.id),
        tipoComprobante: tipoVenta,
        // R4: sin ARCA → sin registro; con ARCA → su estado y su CAE
        facturaElectronica: arcaStatus
          ? { Estado: arcaStatus, CAE: data.comprobante.cae ?? null }
          : null,
        etiqueta: etiquetaComprobante({
          tipo: ticketData.tipoComprobante,
          puntoVenta: conCae ? ticketData.puntoVentaNum : null,
          numero: conCae ? ticketData.cbteNro : data.comprobante.numero,
        }),
        nombreCliente,
        telefonoCliente: cliente?.Telefono ?? null,
        comercio:
          ticketData.datosImpresion?.emisor?.nombreFantasia ||
          ticketData.datosImpresion?.emisor?.razonSocial ||
          configuracion?.nombreFantasia ||
          configuracion?.razonSocial ||
          null,
      });

      // Aviso según el estado fiscal REAL (`fiscal.estadoVisible`): éxito solo en
      // `Sí` y `No aplica`; advertencia en por verificar, no, inconsistente, pendiente
      // y procesando; error en rechazada. Sin bloque `fiscal` (servidor viejo) se
      // usan los campos de siempre.
      const aviso = avisoFiscalDe(data.comprobante.fiscal);
      const arcaError = data.comprobante.arcaErrores;
      const esConexionFallida =
        arcaError?.includes("conexión") || arcaError?.includes("conectar");
      const esRechazado = data.comprobante.arcaStatus === "RECHAZADO";

      if (aviso && !aviso.exitoso) {
        // La venta ya está registrada: se imprime el ticket sin QR y se avisa el estado real
        addToast({
          title: `⚠️ ${aviso.titulo}`,
          description: `${aviso.mensaje} El ticket se imprime sin QR.`,
          color: aviso.tono,
          timeout: 12000,
        });
      } else if (!aviso && (esRechazado || esConexionFallida)) {
        // ARCA falló o rechazó: imprimir ticket SIN QR pero notificar al usuario
        addToast({
          title: esRechazado
            ? "⚠️ ARCA rechazó el comprobante"
            : "⚠️ ARCA no respondió",
          description: arcaError
            ? `La venta se registró pero la FE tuvo un problema: ${arcaError}. El ticket se imprime sin QR.`
            : "La venta se registró pero la FE no se completó. El ticket se imprime sin QR.",
          color: "warning",
          timeout: 12000,
        });
      } else {
        // ARCA autorizó o no aplica FE
        addToast({
          title: "✅ Venta registrada",
          description: data.comprobante.cae
            ? `Factura #${data.comprobante.numero} autorizada por ARCA. CAE: ${data.comprobante.cae}`
            : `Venta #${data.comprobante.numero} registrada con éxito`,
        });
      }

      // Siempre imprimir el ticket (con o sin QR según el caso)
      setTimeout(() => {
        handlePrint();
      }, 500);

      queryClient.invalidateQueries({ queryKey: ["productos"] });
      queryClient.invalidateQueries({ queryKey: ["caja"] });
      if (pedido) {
        // Claves del portal del proveedor y de Caja › Cobros
        for (const clave of [
          "pedidos-proveedor",
          "pedido-proveedor-detalle",
          "pedidos-proveedor-resumen",
          "caja-pedidos-para-facturar",
        ]) {
          queryClient.invalidateQueries({ queryKey: [clave] });
        }
      }
      handleLimpiar();
      setIsSaving(false);
      if (destinoDelPedido) {
        // Vuelve al terminar de imprimir; si la impresión no avisa, igual vuelve
        destinoPedidoRef.current = destinoDelPedido;
        setTimeout(irAlDestino, 20000);
      }
    },
    onError: (err: any) => {
      addToast({
        title: "Error",
        description: err.message,
        color: "danger",
      });
      // Si cambió la lista de medios mientras se cobraba, se vuelve a pedir
      nuevo.refrescar();
      setIsSaving(false);
    },
  });

  const getTipoComprobanteLabel = (tipo: number) => {
    switch (tipo) {
      case TIPO_COMPROBANTE_VENTA.FACTURA_A:
        return "Factura A";
      case TIPO_COMPROBANTE_VENTA.FACTURA_B:
        return "Factura B";
      case TIPO_COMPROBANTE_VENTA.FACTURA_C:
        return "Factura C";
      case TIPO_COMPROBANTE_VENTA.PRESUPUESTO:
        return "Presupuesto";
      case TIPO_COMPROBANTE_VENTA.REMITO:
        return "Remito";
      default:
        return "Comprobante";
    }
  };

  const handleFinalizeSale = () => {
    if (hayArticuloEnEspera) {
      addToast({
        title: "Atención",
        description: "Confirmá o descartá el artículo en espera antes de cobrar.",
        color: "warning",
      });
      return;
    }

    if (items.length === 0) {
      addToast({ title: "Error", description: "No hay items en la venta" });
      return;
    }

    if (bloqueoSucursal && pedido) {
      addToast({
        title: "Error",
        description: `Este pedido se factura desde ${pedido.depositoNombre}. Cambiá de sucursal`,
        color: "danger",
      });
      return;
    }

    if (!modoDiferido && Math.abs(restante) > 0.01) {
      addToast({
        title: "Error",
        description: "El pago debe ser exacto (cubrir el total sin excedente)",
        color: "danger",
      });
      return;
    }

    if (!modoDiferido && pagos.some(faltaSubtipo)) {
      addToast({
        title: "Atención",
        description: "Indicá si la tarjeta es de crédito o de débito",
        color: "warning",
      });
      return;
    }

    setIsSaving(true);

    const payload = {
      tipoComprobante,
      clienteId: cliente?.Id || 0,
      detalles: items.map((i) => ({
        articuloId: i.ArticuloId ?? i.Id,
        codigo: i.Codigo?.toString() || "",
        descripcion: i.Descripcion,
        cantidad: i.cantidad,
        precio: i.precio,
        iva: Number(i.Iva?.Porcentaje || 0),
        subtotal: i.subtotal,
        costo: Number(i.PrecioCosto || 0),
      })),
      formasPago: modoDiferido
        ? []
        : pagos.map(lineaParaEnviar),
      descuento: subtotal * (descuento / 100),
      fecha: new Date().toISOString(),
      ...(pedido && { pedidoB2BId: pedido.id }),
    };
    createSaleMutation.mutate(payload);
  };
  // keep ref in sync with the latest closure
  handleFinalizeSaleRef.current = handleFinalizeSale;

  const getTipoIcon = (tipo: number, size: number = 16) => {
    switch (tipo) {
      case TIPO_PAGO.EFECTIVO:
        return <Banknote size={size} className="text-emerald-500" />;
      case TIPO_PAGO.TARJETA:
        return <CreditCard size={size} className="text-blue-500" />;
      case TIPO_PAGO.TRANSFERENCIA:
        return <ArrowRightLeft size={size} className="text-purple-500" />;
      case TIPO_PAGO.CHEQUE:
        return <Wallet size={size} className="text-orange-500" />;
      case TIPO_PAGO.CUENTA_CORRIENTE:
        return <Wallet size={size} className="text-slate-500" />;
      default:
        return <Wallet size={size} className="text-slate-500" />;
    }
  };

  return (
    <section className="flex-1 min-h-0 flex flex-col gap-2">
      {/* Payment Methods Section */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden flex-1 min-h-0 flex flex-col">
        {/* Section header */}
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2.5 [@media(max-height:800px)]:hidden shrink-0">
          <div className="p-1.5 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-[#0050cb]">
            <CreditCard size={14} strokeWidth={2.5} />
          </div>
          <h3 className="text-xs font-bold text-slate-600 tracking-tight">
            Formas de pago
          </h3>
        </div>
        <AvisoDeudaCliente cliente={cliente} />
        {pedido && pagoDifiereDeCondicion && (
          <div
            role="status"
            data-testid="aviso-condicion-pedido"
            className="px-4 py-2 border-b border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 shrink-0"
          >
            La condición del pedido es{" "}
            {TEXTO_CONDICION_PEDIDO[pedido.condicionPago]}
          </div>
        )}
        {entregado ? (
          <div
            data-testid="pago-pedido-entregado"
            className="flex flex-col items-center justify-center gap-3 flex-1 p-5 text-center"
          >
            <div className="w-12 h-12 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center">
              <Wallet size={22} className="text-[#0050cb]" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-700">Va a la cuenta corriente del cliente</p>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {entregado.cobrado > 0
                  ? `El preventista ya cobró $${entregado.cobrado.toLocaleString("es-AR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}: se descuenta solo de esta factura.`
                  : "El preventista no cobró nada al entregar: queda como deuda."}
              </p>
            </div>
          </div>
        ) : modoDiferido ? (
          /* Banner modo diferido */
          <div className="flex flex-col items-center justify-center gap-3 flex-1 p-5 text-center">
            <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
              <Clock size={22} className="text-amber-500" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-700">
                Cobro diferido activo
              </p>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                La factura se registra como <b>pendiente</b>. El cobro se
                completa desde <b>Caja &rsaquo; Cobros</b>.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Header con margen de cta cte */}
            {nuevo.tipo === TIPO_PAGO.CUENTA_CORRIENTE &&
              cliente?.Persona_Cliente?.ActivarCtaCte && (
                <div className="px-3 py-1.5 border-b border-slate-100 bg-slate-50/50 flex items-center shrink-0">
                  <div
                    className={`text-xs px-2 py-0.5 rounded-full border ${
                      cliente?.Persona_Cliente?.TieneLimiteCompra
                        ? cliente.Persona_Cliente.MargenDisponible < 0
                          ? "text-red-600 border-red-200 bg-red-50"
                          : "text-emerald-600 border-emerald-200 bg-emerald-50"
                        : "text-slate-500 border-slate-200 bg-slate-50"
                    }`}
                  >
                    {cliente?.Persona_Cliente?.TieneLimiteCompra ? (
                      <>
                        Margen disponible:{" "}
                        <b>
                          $
                          {(
                            cliente.Persona_Cliente.MargenDisponible -
                            pagos
                              .filter(
                                (p) =>
                                  p.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE,
                              )
                              .reduce((acc, p) => acc + p.monto, 0)
                          ).toLocaleString("es-AR", {
                            minimumFractionDigits: 2,
                          })}
                        </b>
                      </>
                    ) : (
                      "Sin límite de compra"
                    )}
                  </div>
                </div>
              )}

            <div className="p-3 flex flex-col gap-3 flex-1 min-h-0">
              {/* Payment Input Group */}
              <div className="flex gap-2 items-end shrink-0">
                <Select
                  label="Método"
                  placeholder="Elegí el medio"
                  disallowEmptySelection
                  selectedKeys={nuevo.tipo === null ? [] : [String(nuevo.tipo)]}
                  onChange={(e) => {
                    if (e.target.value) nuevo.elegir(Number(e.target.value));
                  }}
                  className="flex-[1.2]"
                  size="sm"
                  variant="flat"
                  classNames={{
                    trigger:
                      "rounded-lg bg-slate-50 h-10 min-h-10 border border-slate-200",
                    label: "text-xs",
                  }}
                >
                  {nuevo.opciones.map((option) => (
                    <SelectItem
                      key={option.key}
                      textValue={option.label}
                      className="text-xs"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </Select>
                <Input
                  label="Monto"
                  type="number"
                  value={currentMonto}
                  onValueChange={setCurrentMonto}
                  startContent={
                    <span className="text-slate-400 text-xs">$</span>
                  }
                  className="flex-[1.5]"
                  size="sm"
                  variant="flat"
                  classNames={{
                    inputWrapper:
                      "rounded-lg bg-slate-50 h-10 min-h-10 border border-slate-200",
                    label: "text-xs",
                    input: "text-xs",
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddPayment();
                  }}
                />
                <button
                  onClick={handleAddPayment}
                  aria-label="Agregar pago"
                  className="h-10 w-10 min-w-10 bg-[#0066ff] hover:bg-[#0050cb] active:scale-95 text-white rounded-lg flex items-center justify-center transition-all shrink-0"
                >
                  <Plus size={18} />
                </button>
              </div>

              {nuevo.opciones.length === 0 && <AvisoSinMedios />}
              {restante > 0.001 && (
                <DetallePago
                  key={nuevo.tipo}
                  tipoPago={nuevo.tipo}
                  detalle={nuevo.detalle}
                  onCambio={nuevo.setDetalle}
                  tarjetas={nuevo.tarjetas}
                  plataformas={nuevo.plataformas}
                  enVentana
                />
              )}

              {/* Payment List */}
              <div className="flex-1 overflow-y-auto min-h-0 scrollbar-hide">
                {pagos.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 h-full py-6 text-slate-300">
                    <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center">
                      <Wallet
                        size={22}
                        className="text-slate-300"
                        strokeWidth={1.5}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          CreditCard,
                          Banknote,
                          ArrowRightLeft,
                          Wallet,
                        ] as React.ElementType[]
                      ).map((Icon, i) => (
                        <div
                          key={i}
                          className="w-9 h-6 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center"
                        >
                          <Icon
                            size={11}
                            className="text-slate-300"
                            strokeWidth={1.5}
                          />
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] font-medium text-slate-400 text-center max-w-[150px] leading-relaxed">
                      Selecciona un método y monto para agregar
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1 p-0.5">
                    {pagos.map((p, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap justify-between items-center gap-x-2 gap-y-2 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-100 hover:border-slate-200 transition-all"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                            {getTipoIcon(p.tipoPago, 13)}
                          </div>
                          <span className="min-w-0 text-xs font-semibold text-slate-700">
                            {nuevo.texto(p)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-800">
                            $
                            {p.monto.toLocaleString("es-AR", {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                          <button
                            onClick={() => handleRemovePayment(idx)}
                            aria-label={`Eliminar pago ${nuevo.texto(p)}`}
                            className="min-w-[28px] h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-red-400 hover:bg-red-50 transition-colors"
                          >
                            <X size={13} />
                          </button>
                        </div>
                        {faltaSubtipo(p) && (
                          <BotonesSubtipo
                            valor={null}
                            onCambio={(tipoTarjeta) =>
                              setPagos(pagos.map((x, i) => (i === idx ? { ...x, tipoTarjeta } : x)))
                            }
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Restante / Vuelto */}
              <div className="pt-2.5 border-t border-slate-100 flex justify-between items-center shrink-0">
                {restante > 0.01 ? (
                  <>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                      Restante
                    </span>
                    <span className="text-base font-bold text-slate-700">
                      $
                      {Math.max(0, restante).toLocaleString("es-AR", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className="text-[10px] font-semibold uppercase tracking-widest"
                      style={{ color: "#047857" }}
                    >
                      Vuelto
                    </span>
                    <span
                      className="text-base font-bold"
                      style={{ color: "#047857" }}
                    >
                      $
                      {Math.abs(restante).toLocaleString("es-AR", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Barra de última venta (§5.5): no aparece en modo diferido */}
      {ultimaVenta && !modoDiferido && (
        <div
          role="status"
          aria-label="Última venta"
          className="shrink-0 rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-2.5 flex flex-col gap-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#0050cb]">
                Última venta
              </p>
              <p className="text-sm font-bold text-slate-800 truncate">
                {ultimaVenta.etiqueta}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUltimaVenta(null)}
              aria-label="Cerrar última venta"
              className="min-w-[28px] h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-white/70 transition-colors shrink-0"
            >
              <X size={14} />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="bordered"
              onPress={() => handlePrint()}
              startContent={<Printer size={15} strokeWidth={2.5} />}
              className="flex-1 min-w-[110px] h-10 bg-white border-slate-300 text-slate-700 font-bold rounded-lg cursor-pointer"
            >
              Reimprimir
            </Button>
            <CompartirComprobante
              comprobanteId={ultimaVenta.comprobanteId}
              tipoComprobante={ultimaVenta.tipoComprobante}
              facturaElectronica={ultimaVenta.facturaElectronica}
              nombreCliente={ultimaVenta.nombreCliente}
              telefonoCliente={ultimaVenta.telefonoCliente}
              etiqueta={ultimaVenta.etiqueta}
              comercio={ultimaVenta.comercio}
              className="flex-1 min-w-[110px] h-10 bg-white border-slate-300 text-slate-700 font-bold rounded-lg shadow-none cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Totals & Actions Card */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden shrink-0 relative z-10">
        {/* Section header */}
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2.5 [@media(max-height:800px)]:hidden shrink-0">
          <div className="p-1.5 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-[#0050cb]">
            <DollarSign size={14} strokeWidth={2.5} />
          </div>
          <h3 className="text-xs font-bold text-slate-600 tracking-tight">
            Totales
          </h3>
        </div>
        <div className="p-3 flex flex-col gap-3">
          {/* Subtotal + Descuento */}
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-xs text-slate-500">
              <span className="font-medium">Subtotal</span>
              <span>
                $
                {subtotal.toLocaleString("es-AR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>

            <div className="flex justify-between items-center text-xs text-slate-500">
              <span className="font-medium">Descuento</span>
              <div className="flex items-center gap-2">
                {descuento > 0 && subtotal > 0 && (
                  <span className="text-[10px] text-red-400 font-medium">
                    − $
                    {(subtotal * (descuento / 100)).toLocaleString("es-AR", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                )}
                <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                  <input
                    data-testid="descuento-input"
                    type="number"
                    min={0}
                    max={100}
                    disabled={!!entregado}
                    value={descuento.toString()}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      setDescuento(Math.min(100, Math.max(0, v)));
                    }}
                    className="w-10 text-right bg-transparent text-xs font-semibold focus:outline-none py-1 pl-2"
                  />
                  <span className="text-xs text-slate-400 pr-1.5">%</span>
                </div>
              </div>
            </div>

            <div className="h-px bg-slate-100 w-full" />

            {/* Total destacado */}
            <div className="flex justify-between items-center py-1">
              <span className="text-sm font-bold text-slate-500">Total</span>
              <span
                className="text-2xl font-extrabold tracking-tight"
                style={{ color: "#0F172A" }}
              >
                ${total.toLocaleString("es-AR", { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex gap-2">
            <Button
              variant="flat"
              aria-label="Limpiar venta"
              className="w-11 h-11 min-w-11 rounded-xl bg-slate-50 text-slate-400 hover:text-red-500 hover:bg-red-50 border border-slate-200 transition-colors"
              isIconOnly
              onPress={() => setIsCancelModalOpen(true)}
              isDisabled={isSaving || items.length === 0}
            >
              <Trash2 size={17} />
            </Button>

            {isLoading ? (
              <Skeleton className="flex-1 rounded-xl h-11" />
            ) : cajaActual ? (
              <Button
                size="sm"
                className="flex-1 h-12 bg-[#FF6100] hover:bg-[#E65700] text-white font-bold rounded-lg transition-all active:scale-[0.98] text-sm tracking-wide shadow-[0_4px_14px_rgba(255,97,0,0.35)] hover:shadow-[0_6px_20px_rgba(255,97,0,0.4)]"
                onPress={handleFinalizeSale}
                isLoading={isSaving}
                isDisabled={
                  items.length === 0 ||
                  bloqueoSucursal ||
                  (!modoDiferido && Math.abs(restante) > 0.01)
                }
              >
                {modoDiferido
                  ? "Registrar factura"
                  : Math.abs(restante) < 0.01 && items.length > 0
                    ? "Confirmar venta"
                    : "Completar pago"}
              </Button>
            ) : (
              <Button
                size="sm"
                className="flex-1 h-12 bg-[#FF6100] hover:bg-[#E65700] font-bold text-white rounded-lg text-sm tracking-wide shadow-[0_4px_14px_rgba(255,97,0,0.35)]"
                onPress={() => setOpenModalAbrirCaja(true)}
              >
                Abrir Caja
              </Button>
            )}
          </div>
        </div>
      </div>

      <Modal
        isOpen={isCancelModalOpen}
        onOpenChange={setIsCancelModalOpen}
        size="md"
        backdrop="blur"
        classNames={{
          base: "bg-white shadow-[0_20px_25px_-5px_rgba(15,23,42,0.08),0_8px_10px_-6px_rgba(15,23,42,0.04)] border border-[#E2E8F0] rounded-xl",
          header: "border-b border-[#E2E8F0] pb-4 pt-6 px-6 sm:px-8",
          body: "py-6 px-4 sm:px-8 text-center",
          footer: "border-t border-[#E2E8F0] py-4 px-4 sm:px-8",
          closeButton:
            "hover:bg-slate-100 active:bg-slate-200 text-slate-400 mt-2 mr-2",
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col items-center gap-1">
                <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mb-2 shadow-sm border border-red-100">
                  <AlertTriangle className="w-7 h-7 text-red-500" />
                </div>
                <h2 className="text-xl font-extrabold text-slate-800 tracking-tight">
                  Cancelar Venta
                </h2>
              </ModalHeader>
              <ModalBody>
                <p className="text-sm font-medium text-slate-500">
                  ¿Estás seguro de que deseas cancelar la venta actual?
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Se eliminarán todos los productos agregados y pagos
                  ingresados. Esta acción no se puede deshacer.
                </p>
              </ModalBody>
              <ModalFooter className="flex w-full justify-between gap-2">
                <Button
                  className="flex-1 text-slate-500 font-medium hover:bg-slate-100"
                  variant="light"
                  onPress={onClose}
                >
                  Volver
                </Button>
                <Button
                  className="flex-1 bg-red-500 text-white font-semibold shadow-md shadow-red-500/20"
                  onPress={() => {
                    if (pedido && onSalirPedido) onSalirPedido();
                    else handleLimpiar();
                    onClose();
                  }}
                >
                  Sí, Cancelar
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      <ModalAbrirCaja
        open={openModalAbrirCaja}
        onClose={() => setOpenModalAbrirCaja(false)}
      />

      {/* Hidden Ticket Component */}
      <div style={{ display: "none" }}>
        <TicketImpresion ref={ticketRef} datosVenta={lastSaleData} />
      </div>
    </section>
  );
}
