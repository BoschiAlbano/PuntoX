"use client";

import {
  addToast,
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";
import { useState, useEffect, useRef } from "react";
import { ShoppingCart, CreditCard, Lock, User, AlertTriangle } from "lucide-react";

import ProductSearch, {
  type OrigenProducto,
  type ProductSearchHandle,
  type ResultadoBusqueda,
} from "./ProductSearch";
import CantidadInput from "./CantidadInput";
import {
  useArticuloEnEspera,
  type ArticuloEnEspera,
} from "./useArticuloEnEspera";
import VentaProductosPanel from "./VentaProductosPanel";
import VentaFooter from "./VentaFooter";
import ClienteSearch from "./ClienteSearch";
import ComprobanteSelector from "./ComprobanteSelector";
import PriceListSelector from "./PriceListSelector";
import { Producto } from "@/lib/validations/producto.schema";
import { useVentaStore, Item, OrigenPrecio } from "@/store/ventaStore";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { disponiblePos, reservadasPos } from "@/lib/ventas/disponiblePos";
import { redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { useUserStore } from "@/store/useUserStore";
import FranjaPedido from "./FranjaPedido";
import { usePedidoVenta } from "./usePedidoVenta";
import { useBalanza } from "@/hooks/useBalanza";
import { PanelBalanzaSimulada } from "@/components/balanza/PanelBalanzaSimulada";

type MobileTab = "productos" | "pago";
type InnerTab = "carrito" | "buscar";

/** Lo que tarda el modal de la cámara en cerrarse y devolver el foco a su botón. */
const ESPERA_CIERRE_CAMARA_MS = 400;

interface VentasScreenProps {
  /** `?pedido={id}`: factura un pedido B2B (SPEC-PROV-006, PD6). */
  pedidoId?: number | null;
  /** `&desde=caja`: el pedido se abrió desde Caja › Cobros. */
  desde?: "caja" | "pedido";
}

export default function VentasScreen({
  pedidoId = null,
  desde = "pedido",
}: VentasScreenProps = {}) {
  const [mobileTab, setMobileTab] = useState<MobileTab>("productos");
  const [innerTab, setInnerTab] = useState<InnerTab>("carrito");
  const [searchResults, setSearchResults] = useState<Producto[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchingPanel, setIsSearchingPanel] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Store
  const {
    items,
    pedido,
    cliente,
    tipoComprobante,
    listaPrecios,
    descuentoPorcentaje,
    addItem,
    updateItemQuantity,
    updateItemDiscount,
    toggleItemPromo,
    removeItem,
    updateItemsListaPrecios,
    removeItems,
    applyDiscountToItems,
    setCliente,
    setTipoComprobante,
    setListaPrecios,
    setDescuentoPorcentaje,
    clearVenta,
  } = useVentaStore();

  const { configuracion, fiscal } = useConfiguracion({
    enableConfiguracion: true,
    enableFiscal: true,
  });
  const unificarRenglones =
    configuracion?.unificarRenglonesIngresarMismoProducto ?? true;

  // Modo pedido (PD6)
  const {
    cargando: cargandoPedido,
    error: errorPedido,
    pendiente: reemplazoPendiente,
    confirmarReemplazo,
    cancelarReemplazo,
    salirDelPedido,
  } = usePedidoVenta(pedidoId, desde);
  /** Pedido ya entregado: se factura tal cual, sin tocar los renglones (SPEC-CALLE-002 PQ3). */
  const bloqueado = !!pedido?.entregado;
  const { currentBranch } = useUserStore();
  const sucursalDistinta =
    !!pedido &&
    !!currentBranch?.Id &&
    String(currentBranch.Id) !== String(pedido.depositoId);

  /** El disponible de un artículo del pedido suma lo que el pedido ya tiene reservado. */
  const conReservaDelPedido = <T extends Producto | Item>(producto: T): T => {
    const reservada = pedido?.cantidadesReservadas?.[
      Number((producto as Item).ArticuloId ?? producto.Id)
    ];
    return reservada
      ? { ...producto, Disponible: redondearCantidad(disponiblePos(producto) + reservada) }
      : producto;
  };

  // Business Logic Helpers
  const checkProductRules = (product: Producto | Item, newQuantity: number) => {
    // 1. Stock Check
    if (product.DescuentaStock && !product.PermiteStockNegativo) {
      // Se controla contra el disponible (stock menos lo reservado por pedidos, D2)
      const disponible = disponiblePos(product);
      if (disponible < newQuantity) {
        const reservadas = reservadasPos(product);
        throw new Error(
          reservadas > 0
            ? `"${product.Descripcion || "El artículo"}" no tiene suficiente stock disponible. (Disponible: ${textoCantidad(disponible)}, hay ${textoCantidad(reservadas)} reservadas para pedidos)`
            : `"${product.Descripcion || "El artículo"}" no tiene suficiente stock disponible. (Stock actual: ${textoCantidad(Number(product.Stock))})`,
        );
      }
    }

    // 2. Sales Limit Check
    if (product.ActivarLimiteVenta && product.LimiteVenta > 0) {
      if (newQuantity > product.LimiteVenta) {
        throw new Error(
          `Supera el límite de venta permitido (${product.LimiteVenta} unidades).`,
        );
      }
    }

    // 3. Time Check
    if (
      product.ActivarHoraVenta &&
      product.HoraLimiteVentaDesde &&
      product.HoraLimiteVentaHasta
    ) {
      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      const [startH, startM] =
        product.HoraLimiteVentaDesde.split(":").map(Number);
      const [endH, endM] = product.HoraLimiteVentaHasta.split(":").map(Number);

      const startMinutes = startH * 60 + startM;
      const endMinutes = endH * 60 + endM;

      let isRestricted = false;

      if (startMinutes <= endMinutes) {
        if (currentMinutes >= startMinutes && currentMinutes <= endMinutes) {
          isRestricted = true;
        }
      } else {
        if (currentMinutes >= startMinutes || currentMinutes <= endMinutes) {
          isRestricted = true;
        }
      }

      if (isRestricted) {
        throw new Error(
          `Producto restringido en el horario (${product.HoraLimiteVentaDesde} - ${product.HoraLimiteVentaHasta})`,
        );
      }
    }
  };

  // Handlers
  /** Cierra los resultados de búsqueda y vuelve al carrito. */
  const volverAlCarrito = () => {
    setInnerTab("carrito");
    setSearchResults([]);
    setSearchQuery("");
  };

  /** Devuelve `false` si el artículo no pasó stock, límite u horario (PD6). */
  const handleAddItem = (
    producto: Producto,
    cantidad: number = 1,
    precioOverride?: number,
    origenPrecio?: OrigenPrecio,
    ingresadoPorBalanza?: boolean,
  ): boolean => {
    if (bloqueado) return false;
    try {
      // Se lee del store: en altas encadenadas `items` todavía es el anterior
      const currentQty = useVentaStore
        .getState()
        .items
        .filter((i) => i.CodigoBarra === producto.CodigoBarra)
        .reduce((sum, i) => sum + i.cantidad, 0);
      const totalQty = redondearCantidad(currentQty + cantidad);

      checkProductRules(conReservaDelPedido(producto), totalQty);

      addItem(
        producto,
        cantidad,
        listaPrecios,
        precioOverride,
        origenPrecio,
        unificarRenglones,
        ingresadoPorBalanza,
      );

      volverAlCarrito();
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Error desconocido";
      addToast({
        title: "Error",
        description: message,
        color: "danger",
      });
      return false;
    }
  };

  // ── Campo Cantidad / Peso (SPEC-VENT-002) ──
  const buscadorRef = useRef<ProductSearchHandle>(null);
  const cantidadRef = useRef<HTMLInputElement>(null);
  /** Cómo entregó su artículo la búsqueda en curso. */
  const entregaRef = useRef<"espera" | "directo" | null>(null);
  const busquedaDeCamaraRef = useRef(false);
  const focoCamaraRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const balanza = useBalanza();
  const conectarBalanza = async () => {
    const problema = await balanza
      .conectar()
      .catch(() => "El navegador no dejó elegir el puerto de la balanza.");
    if (problema) {
      addToast({ title: "Atención", description: problema, color: "warning" });
    }
    cantidadRef.current?.focus();
  };

  const espera = useArticuloEnEspera({
    balanza,
    onAgregar: handleAddItem,
    onBuscarCodigo: (codigo) => void buscadorRef.current?.buscar(codigo),
    onAviso: (mensaje) =>
      addToast({ title: "Atención", description: mensaje, color: "warning" }),
    onVolverAlBuscador: () => buscadorRef.current?.enfocar(),
  });

  const ponerEnEspera = (articulo: ArticuloEnEspera) => {
    volverAlCarrito();
    espera.recibirArticulo(articulo);
  };

  /** Desde el panel de resultados también se pasa por el campo (R1). */
  const handlePanelSelect = (producto: Producto) =>
    ponerEnEspera({ producto });

  /** El origen decide si el artículo entra directo o queda en espera (PD2). */
  const handleProductSelect = (
    producto: Producto,
    cantidad: number,
    precioOverride: number | undefined,
    origenPrecio: OrigenPrecio | undefined,
    ingresadoPorBalanza: boolean | undefined,
    origen: OrigenProducto,
  ) => {
    // Se descartó con la búsqueda en curso: la respuesta no se usa
    if (espera.busquedaCancelada()) return;

    if (
      origen === "etiqueta" ||
      (origen === "camara" && producto.TipoVenta !== "PESO")
    ) {
      entregaRef.current = "directo";
      handleAddItem(
        producto,
        cantidad,
        precioOverride,
        origenPrecio,
        ingresadoPorBalanza,
      );
    } else {
      entregaRef.current = "espera";
      ponerEnEspera({ producto, precioOverride, origenPrecio });
    }
  };

  const handleSearchStart = (desdeCamara: boolean) => {
    entregaRef.current = null;
    busquedaDeCamaraRef.current = desdeCamara;
    // Con la cámara abierta no se mueve el foco: está en el modal
    if (!desdeCamara) espera.empezarBusqueda();
  };

  const handleSearchEnd = (resultado: ResultadoBusqueda) => {
    // Si quedó en espera, la búsqueda ya está cerrada
    if (busquedaDeCamaraRef.current || entregaRef.current === "espera") return;
    espera.terminarBusqueda(
      resultado === "encontrado" ? "directo" : resultado,
    );
  };

  /** Después de la cámara el foco va al campo si quedó un artículo; si no, al buscador. */
  const handleScannerClose = () => {
    const enfocar = () => {
      if (espera.hayPendiente()) cantidadRef.current?.focus();
      else buscadorRef.current?.enfocar();
    };
    enfocar();
    // Se repite porque el modal, al terminar de cerrarse, mueve el foco
    clearTimeout(focoCamaraRef.current);
    focoCamaraRef.current = setTimeout(enfocar, ESPERA_CIERRE_CAMARA_MS);
  };
  useEffect(() => () => clearTimeout(focoCamaraRef.current), []);

  /** R8: solo si hay algo, para no robar el foco. */
  const descartarPendiente = () => {
    if (espera.hayPendiente()) espera.descartar();
  };

  const limpiarVenta = () => {
    descartarPendiente();
    clearVenta();
  };

  // R8: cambiar de sucursal, o cargar o salir de un pedido, descarta lo pendiente
  const sucursalId = currentBranch?.Id;
  const sucursalRef = useRef(sucursalId);
  useEffect(() => {
    const anterior = sucursalRef.current;
    sucursalRef.current = sucursalId;
    if (anterior && anterior !== sucursalId) descartarPendiente();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sucursalId]);

  const pedidoEnCursoId = pedido?.id;
  const pedidoRef = useRef(pedidoEnCursoId);
  useEffect(() => {
    if (pedidoRef.current === pedidoEnCursoId) return;
    pedidoRef.current = pedidoEnCursoId;
    descartarPendiente();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoEnCursoId]);

  const handleUpdateQuantity = (id: number, cantidad: number) => {
    try {
      const item = items.find((i) => i.Id === id);
      if (!item) return;

      const currentItemQty = item.cantidad;
      const totalOtherItems = items
        .filter((i) => i.CodigoBarra === item.CodigoBarra && i.Id !== id)
        .reduce((sum, i) => sum + i.cantidad, 0);
      const totalQty = cantidad - currentItemQty + totalOtherItems + cantidad;

      const cantidadTotal = redondearCantidad(cantidad + totalOtherItems);
      const productForCheck = { ...item, cantidad: cantidadTotal };
      checkProductRules(productForCheck, cantidadTotal);

      updateItemQuantity(id, cantidad);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Error desconocido";
      addToast({
        title: "Error al actualizar cantidad",
        description: message,
        color: "danger",
      });
    }
  };

  const calculateTotal = () => {
    const subtotal = items.reduce((acc, item) => acc + item.subtotal, 0);
    const discountAmount = subtotal * (descuentoPorcentaje / 100);
    return subtotal - discountAmount;
  };

  const total = calculateTotal();
  const subtotal = items.reduce((acc, item) => acc + item.subtotal, 0);

  // Handler para búsquedas ambiguas desde ProductSearch:
  // guarda los resultados y activa la pestaña "buscar"
  const handleAmbiguousSearch = (results: Producto[], query: string) => {
    if (espera.busquedaCancelada()) return;
    setSearchResults(results);
    setSearchQuery(query);
    setInnerTab("buscar");
    setHighlightedIndex(0);
  };

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tag = target?.tagName;
      const isProductSearch = target?.id === "product-search-input";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) && !isProductSearch)
        return;
      if (document.querySelector('[data-slot="backdrop"]')) return;

      if (e.key === "F2") {
        e.preventDefault();
        document.getElementById("product-search-input")?.focus();
      }
      if (e.key === "F6") {
        e.preventDefault();
        document
          .querySelector<HTMLElement>('[data-shortcut="cliente-trigger"]')
          ?.click();
      }

      // ── Navegación por teclado en los resultados de búsqueda ──
      if (innerTab === "buscar" && searchResults.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setHighlightedIndex((i) => Math.min(i + 1, searchResults.length - 1));
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setHighlightedIndex((i) => Math.max(i - 1, 0));
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setInnerTab("carrito");
          return;
        }
        if (e.key === "Enter" && isProductSearch) {
          const value = (target as HTMLInputElement).value ?? "";
          // Sólo agrega el resaltado si no hay un término nuevo esperando búsqueda
          if (!value.trim()) {
            e.preventDefault();
            e.stopPropagation();
            const producto = searchResults[highlightedIndex];
            if (producto) handlePanelSelect(producto);
          }
        }
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [innerTab, searchResults, highlightedIndex, handlePanelSelect]);

  if (pedidoId && !pedido && (cargandoPedido || errorPedido || reemplazoPendiente)) {
    return (
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-4 p-6 text-center">
        {errorPedido ? (
          <>
            <div className="p-3 rounded-full bg-red-50 border border-red-100">
              <AlertTriangle className="w-6 h-6 text-red-500" />
            </div>
            <p role="alert" className="text-sm font-semibold text-slate-700 max-w-sm">
              {errorPedido}
            </p>
            <Button
              className="bg-[#0066ff] text-white font-bold rounded-lg"
              onPress={salirDelPedido}
            >
              Ir al POS
            </Button>
          </>
        ) : (
          !reemplazoPendiente && (
            <p className="text-sm font-medium text-slate-400">
              Cargando el pedido…
            </p>
          )
        )}
        <Modal
          isOpen={!!reemplazoPendiente}
          onOpenChange={(abierto) => {
            if (!abierto) cancelarReemplazo();
          }}
          placement="center"
          backdrop="opaque"
        >
          <ModalContent>
            {(onClose) => (
              <>
                <ModalHeader>Ya hay una venta en curso</ModalHeader>
                <ModalBody>
                  <p className="text-sm text-slate-600">
                    Si seguís, se reemplaza el carrito actual por el pedido{" "}
                    {reemplazoPendiente?.pedido.numeroTexto}. Esta acción no se
                    puede deshacer.
                  </p>
                </ModalBody>
                <ModalFooter>
                  <Button variant="light" onPress={onClose}>
                    Cancelar
                  </Button>
                  <Button
                    className="bg-[#FF6100] text-white font-bold"
                    onPress={confirmarReemplazo}
                  >
                    Reemplazar el carrito
                  </Button>
                </ModalFooter>
              </>
            )}
          </ModalContent>
        </Modal>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col gap-0">
      <PanelBalanzaSimulada flotante />
      {pedido && (
        <FranjaPedido
          pedido={pedido}
          sucursalDistinta={sucursalDistinta}
          onSalir={salirDelPedido}
        />
      )}
      {/* ── MOBILE TABS ── solo visible en pantallas < lg */}
      <div className="lg:hidden flex items-center shrink-0 px-0 pt-1">
        <button
          onClick={() => setMobileTab("productos")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-semibold border-b-2 transition-all duration-200 ${
            mobileTab === "productos"
              ? "border-[#0066ff] text-[#0050cb]"
              : "border-transparent text-slate-400 hover:text-slate-600"
          }`}
        >
          <ShoppingCart size={15} />
          <span>Productos</span>
          {items.length > 0 && (
            <span className="ml-1 min-w-[20px] h-5 rounded-full bg-[#0066ff] text-white text-[10px] font-bold flex items-center justify-center px-1.5">
              {items.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setMobileTab("pago")}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-semibold border-b-2 transition-all duration-200 ${
            mobileTab === "pago"
              ? "border-[#0066ff] text-[#0050cb]"
              : "border-transparent text-slate-400 hover:text-slate-600"
          }`}
        >
          <CreditCard size={15} />
          <span>Pago</span>
          {total > 0 && (
            <span className="ml-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">
              $
              {total.toLocaleString("es-AR", {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
            </span>
          )}
        </button>
      </div>

      {/* ── MAIN LAYOUT ── */}
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 h-full gap-3 overflow-auto lg:overflow-hidden p-2 sm:p-3 xl:gap-4 xl:p-4">
        {/* ── LEFT PANEL: PRODUCTS ── */}
        <div
          className={`flex-1 min-h-0 h-full flex flex-col gap-2 lg:overflow-hidden ${
            mobileTab === "productos" ? "flex" : "hidden lg:flex"
          }`}
        >
          {/* Toolbar: en un pedido ya entregado no hay nada que agregar */}
          {!bloqueado && (
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 items-stretch sm:items-center shrink-0">
            {/* Buscador */}
            <div className="flex-1 sm:min-w-[220px]">
              <ProductSearch
                ref={buscadorRef}
                controlaFoco
                onProductSelect={handleProductSelect}
                onAmbiguousSearch={handleAmbiguousSearch}
                onSearchStart={handleSearchStart}
                onSearchEnd={handleSearchEnd}
                onScannerClose={handleScannerClose}
              />
            </div>

            {/* Cantidad / Peso y resumen del artículo en espera */}
            <CantidadInput
              ref={cantidadRef}
              espera={espera}
              listaPrecios={listaPrecios}
              balanza={balanza}
              onConectarBalanza={conectarBalanza}
            />

            <div className="hidden xl:block h-6 w-px bg-slate-200 mx-2" />

            {/* Lista de precios */}
            <PriceListSelector
              listaPrecios={listaPrecios}
              setListaPrecios={setListaPrecios}
            />
          </div>
          )}

          {/* Panel con pestañas Carrito / Buscar */}
          <VentaProductosPanel
            items={items}
            onUpdateQuantity={handleUpdateQuantity}
            onUpdateDiscount={updateItemDiscount}
            onTogglePromo={toggleItemPromo}
            onRemoveItem={removeItem}
            onChangeListaPrecios={updateItemsListaPrecios}
            onRemoveItems={removeItems}
            onApplyDiscount={applyDiscountToItems}
            searchResults={searchResults}
            isSearching={isSearchingPanel}
            searchQuery={searchQuery}
            onProductAdd={handlePanelSelect}
            cantidadesPedidas={pedido?.cantidadesPedidas}
            bloqueado={bloqueado}
            activeTab={innerTab}
            onTabChange={setInnerTab}
            highlightedIndex={highlightedIndex}
            onHighlightChange={setHighlightedIndex}
          />
        </div>

        {/* ── RIGHT PANEL: CLIENT + PAYMENT ── */}
        <div
          className={`w-full lg:w-[320px] xl:w-[350px] flex flex-col gap-2 shrink-0 lg:h-full lg:overflow-hidden ${
            mobileTab === "pago" ? "flex" : "hidden lg:flex"
          }`}
        >
          {/* Cliente y Comprobante */}
          <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
            {/* Cliente */}
            {pedido ? (
              <div
                data-testid="cliente-del-pedido"
                className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-white"
              >
                <User size={15} className="text-slate-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-700 truncate">
                    {`${cliente?.Nombre ?? ""} ${cliente?.Apellido ?? ""}`.trim()}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    Cliente del pedido · no se puede cambiar
                  </p>
                </div>
                <Lock size={13} className="text-slate-300 shrink-0" />
              </div>
            ) : (
              <ClienteSearch selected={cliente} onSelect={setCliente} />
            )}

            {/* Comprobante */}
            <ComprobanteSelector
              tipoComprobante={tipoComprobante}
              setTipoComprobante={setTipoComprobante}
              clienteCondicionIvaId={cliente?.CondicionIvaId}
              configuracionCondicionIvaId={fiscal?.condicionIvaId}
            />
          </div>

          {/* Footer / Totales */}
          <div className="flex-1 min-h-0 flex flex-col">
            <VentaFooter
              subtotal={subtotal}
              descuento={descuentoPorcentaje}
              setDescuento={setDescuentoPorcentaje}
              total={total}
              items={items}
              cliente={cliente}
              tipoComprobante={tipoComprobante}
              handleLimpiar={limpiarVenta}
              hayArticuloEnEspera={espera.fase !== "vacio"}
              onSalirPedido={salirDelPedido}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
