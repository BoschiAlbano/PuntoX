"use client";

import React, { useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Input,
  Button,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Chip,
  useDisclosure,
  Select,
  SelectItem,
  addToast,
} from "@heroui/react";
import { RefreshCcw, CreditCard, Banknote, Wallet } from "lucide-react";
import { AvisoSinMedios, DetallePago } from "@/components/pagos/DetallePago";
import { usePagoNuevo } from "@/components/pagos/usePagoNuevo";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  useCtaCte,
  ClienteCtaCte,
  MovimientoCtaCte,
  FacturaPendienteCtaCte,
  ResumenCtaCte,
} from "@/hooks/useCtaCte";
import GenericTable, { Column } from "@/components/shared/GenericTable";
import { consumidorFinalSchema } from "@/lib/validations/consumidorFinal.schema";
import { modalMotionProps } from "@/lib/motionConfig";

/** Clave del selector "Aplicar a la factura" cuando no se elige ninguna (va a lo más viejo). */
const SIN_FACTURA = "__sin_factura__";

/** Monto en pesos con el formato de toda la pantalla (es-AR). */
const formatCurrency = (value: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  }).format(value);

/** "AAAA-MM-DD" → "dd/mm/aaaa" sin pasar por Date (el día es calendario, sin zona). */
const formatDia = (dia: string | null | undefined) => {
  if (!dia) return "—";
  const [anio, mes, diaMes] = dia.slice(0, 10).split("-");
  return anio && mes && diaMes ? `${diaMes}/${mes}/${anio}` : "—";
};

/**
 * Día de un comprobante (fecha con hora) en hora Argentina, dd/mm/aaaa. No usar
 * `formatDia`: corta el ISO en UTC y una venta de las 22 h figuraría al día siguiente.
 */
export const formatDiaComprobante = (fecha: string | null | undefined) => {
  if (!fecha) return "—";
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

/** Redondea a centavos para comparar montos sin ruido de coma flotante. */
const aCentavos = (value: number) => Math.round(value * 100);

/** Nombre de la factura en el selector: "Factura B #00000012". */
const etiquetaFactura = (f: FacturaPendienteCtaCte) =>
  f.numero != null
    ? `${f.tipo} #${String(f.numero).padStart(8, "0")}`
    : f.tipo;

const chipBase ="font-bold border text-[10px]";

/** Estado de pago de un movimiento: factura (Pagada / Pago parcial / Pendiente, y Vencida) o cobro en espera. */
function EstadoMovimiento({ item }: { item: MovimientoCtaCte }) {
  const calle = item.cobradoEnLaCalle;
  if (calle) {
    const detalles = [
      item.esperaFactura &&
        (calle.pedido ? `espera la factura del pedido ${calle.pedido}` : "espera la factura"),
      calle.aRendir && "a rendir",
    ].filter(Boolean);
    // Puede ser largo: no va en un chip de una sola línea
    return (
      <span className="block text-xs font-bold text-[#0066FF]">
        {[`Cobrado por ${calle.por}`, ...detalles].join(" · ")}
      </span>
    );
  }
  if (item.esperaFactura) {
    return (
      <Chip
        size="sm"
        className={`${chipBase} bg-blue-50 text-[#0066FF] border-blue-200`}
      >
        Espera la factura
      </Chip>
    );
  }
  if (!item.estadoPago) {
    return <span className="text-slate-400 text-xs">—</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {item.estadoPago === "PAGADA" && (
        <Chip
          size="sm"
          className={`${chipBase} bg-emerald-50 text-emerald-600 border-emerald-200`}
        >
          Pagada
        </Chip>
      )}
      {item.estadoPago === "PARCIAL" && (
        <Chip
          size="sm"
          className={`${chipBase} bg-amber-50 text-amber-700 border-amber-200`}
        >
          Pago parcial: faltan {formatCurrency(item.pendiente ?? 0)}
        </Chip>
      )}
      {item.estadoPago === "PENDIENTE" && (
        <Chip
          size="sm"
          className={`${chipBase} bg-slate-100 text-slate-600 border-slate-200`}
        >
          Pendiente
        </Chip>
      )}
      {item.vencida && (
        <Chip
          size="sm"
          className={`${chipBase} bg-red-50 text-red-600 border-red-200`}
        >
          Vencida
        </Chip>
      )}
    </div>
  );
}

/** Tarjetas de arriba: Saldo, Vencido y Días de atraso (rojas si hay algo vencido). */
function TarjetasResumen({ resumen }: { resumen: ResumenCtaCte }) {
  const hayVencido = resumen.vencido > 0;
  const dias = resumen.diasAtraso;
  const tarjeta = "rounded-xl border bg-white p-4 shadow-sm flex flex-col gap-1";
  const etiqueta =
    "text-[10px] font-bold uppercase tracking-wider text-slate-400";
  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      data-testid="tarjetas-ctacte"
    >
      <div className={`${tarjeta} border-slate-200`}>
        <span className={etiqueta}>Saldo</span>
        <span
          className="text-xl font-extrabold text-slate-800"
          data-testid="tarjeta-saldo"
        >
          {formatCurrency(resumen.saldo)}
        </span>
        {resumen.saldo < 0 && (
          <span className="text-xs font-medium text-emerald-600">
            A favor del cliente
          </span>
        )}
        {resumen.enEspera > 0 && (
          <span className="text-xs font-medium text-slate-500">
            A cuenta de pedidos sin facturar: {formatCurrency(resumen.enEspera)}
          </span>
        )}
      </div>
      <div
        className={`${tarjeta} ${hayVencido ? "border-red-200 bg-red-50/60" : "border-slate-200"}`}
      >
        <span className={etiqueta}>Vencido</span>
        <span
          className={`text-xl font-extrabold ${hayVencido ? "text-red-600" : "text-slate-800"}`}
          data-testid="tarjeta-vencido"
        >
          {formatCurrency(resumen.vencido)}
        </span>
      </div>
      <div
        className={`${tarjeta} ${hayVencido ? "border-red-200 bg-red-50/60" : "border-slate-200"}`}
      >
        <span className={etiqueta}>Días de atraso</span>
        <span
          className={`text-xl font-extrabold ${hayVencido ? "text-red-600" : "text-slate-800"}`}
          data-testid="tarjeta-atraso"
        >
          {dias} {dias === 1 ? "día" : "días"}
        </span>
      </div>
    </div>
  );
}

const ICONO_MEDIO: Record<number, React.ReactNode> = {
  [TIPO_PAGO.EFECTIVO]: <Banknote size={18} />,
  [TIPO_PAGO.TARJETA]: <CreditCard size={18} />,
  [TIPO_PAGO.CHEQUE]: <Wallet size={18} />,
  [TIPO_PAGO.TRANSFERENCIA]: <RefreshCcw size={18} />,
};

export default function CuentasCorrientesCRUD() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const {
    useBuscarClientes,
    useMovimientosCliente,
    useEstadoCliente,
    registrarPago,
    isRegistrandoPago,
  } = useCtaCte();

  const [query, setQuery] = useState("");
  const {
    data: clientsData,
    refetch: searchClients,
    isLoading: isLoadingClients,
  } = useBuscarClientes(query);
  const clients = clientsData || [];

  const [selectedClient, setSelectedClient] = useState<ClienteCtaCte | null>(
    null,
  );

  // Auto-seleccionar cliente si viene desde la página de clientes
  useEffect(() => {
    const clienteIdParam = searchParams?.get("clienteId");
    const nombreParam = searchParams?.get("nombre");
    const dniParam = searchParams?.get("dni");
    if (clienteIdParam && nombreParam) {
      const [nombre, ...apellidoParts] = nombreParam.split(" ");
      const apellido = apellidoParts.join(" ");

      // Bloquear acceso al consumidor final
      if (
        nombre === consumidorFinalSchema.Nombre &&
        apellido === consumidorFinalSchema.Apellido
      ) {
        router.replace("/clientes");
        return;
      }

      setSelectedClient({
        Id: Number(clienteIdParam),
        Nombre: nombre,
        Apellido: apellido,
        Dni: dniParam ?? "",
        Mail: "",
      });
      setQuery(nombreParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const {
    data: movementsData,
    isLoading: isLoadingMovements,
    refetch: refetchMovements,
  } = useMovimientosCliente(selectedClient?.Id);
  const movements = movementsData || [];
  const reversedMovements = [...movements].reverse();
  // Resumen y facturas pendientes: salen de la misma consulta que los movimientos
  const { data: estadoCliente } = useEstadoCliente(selectedClient?.Id);
  const resumen = estadoCliente?.resumen ?? null;
  const facturasPendientes = estadoCliente?.facturasPendientes ?? [];

  const { isOpen, onOpen, onOpenChange } = useDisclosure();

  // Payment Modal State
  const {
    isOpen: isPaymentOpen,
    onOpen: onPaymentOpen,
    onOpenChange: onPaymentOpenChange,
  } = useDisclosure();
  const [amount, setAmount] = useState("");
  const nuevo = usePagoNuevo({ operacion: "COBRO_CTA_CTE" });
  // Factura a la que se aplica el cobro (D8); SIN_FACTURA = a lo más viejo
  const [facturaElegida, setFacturaElegida] = useState<string>(SIN_FACTURA);

  const facturaSeleccionada: FacturaPendienteCtaCte | undefined =
    facturaElegida === SIN_FACTURA
      ? undefined
      : facturasPendientes.find((f) => String(f.id) === facturaElegida);
  // Si el cobro supera lo pendiente de la factura elegida, el resto va a las más viejas
  const montoIngresado = parseFloat(amount);
  const restoAMasViejas =
    facturaSeleccionada && !isNaN(montoIngresado)
      ? aCentavos(montoIngresado) - aCentavos(facturaSeleccionada.pendiente)
      : 0;

  const handleSearch = async () => {
    if (!query) return;
    const { data } = await searchClients();
    if (data) {
      onOpen();
    }
  };

  const handleSelectClient = (client: ClienteCtaCte) => {
    setSelectedClient(client);
    setQuery(`${client.Nombre} ${client.Apellido}`);
    onOpenChange();
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const handleNewPago = () => {
    setAmount("");
    nuevo.elegir(null);
    setFacturaElegida(SIN_FACTURA);
    onPaymentOpen();
  };

  const handleSavePayment = async () => {
    if (!selectedClient || !amount) return;

    const montoNumber = parseFloat(amount);
    if (isNaN(montoNumber) || montoNumber <= 0) {
      addToast({
        title: "Error",
        description: "Por favor ingrese un monto válido",
        color: "danger",
      });
      return;
    }

    const { linea, error: falta } = nuevo.armar(montoNumber);
    if (!linea) {
      addToast({ title: "Atención", description: falta, color: "warning" });
      return;
    }

    try {
      await registrarPago({
        clienteId: selectedClient.Id,
        monto: montoNumber,
        formasPago: [linea],
        // Solo se manda si se eligió una factura; sin ella, a lo más viejo
        ...(facturaSeleccionada
          ? { facturaImputadaId: facturaSeleccionada.id }
          : {}),
      });

      addToast({
        title: "Éxito",
        description: "Pago registrado exitosamente",
        color: "success",
      });
      onPaymentOpenChange(); // Close modal
    } catch (error: any) {
      console.error("Error registering payment:", error);
      addToast({
        title: "Error",
        description: error.message || "Error al registrar el pago",
        color: "danger",
      });
      nuevo.refrescar();
    }
  };

  React.useEffect(() => {
    // Escucha teclado adicional si hiciera falta, actualmente manejado en el form principal
  }, []);

  const baseColumns: Column[] = [
    { uid: "fecha", name: "FECHA", align: "start" },
    { uid: "tipo", name: "TIPO", align: "start" },
    { uid: "detalles", name: "DETALLES", align: "start" },
    { uid: "debe", name: "DEBE", align: "center" },
    { uid: "haber", name: "HABER", align: "center" },
    { uid: "vence", name: "VENCE", align: "center" },
    { uid: "estado", name: "ESTADO", align: "start" },
    { uid: "saldo", name: "SALDO", align: "center" },
  ];

  const renderTableCell = (item: MovimientoCtaCte, columnKey: React.Key) => {
    switch (columnKey) {
      case "fecha":
        return (
          <span className="whitespace-nowrap text-sm font-medium text-slate-700">
            {formatDate(item.fecha)}
          </span>
        );
      case "tipo":
        return (
          <Chip
            size="sm"
            className={
              item.debe > 0
                ? "bg-rose-100/50 text-rose-600 font-bold border border-rose-200/50 text-[10px]"
                : "bg-emerald-100/50 text-emerald-600 font-bold border border-emerald-200/50 text-[10px]"
            }
          >
            {item.tipo}
          </Chip>
        );
      case "detalles":
        return (
          <span
            className="whitespace-nowrap max-w-[200px] truncate block text-sm font-medium text-slate-700"
            title={item.detalles}
          >
            {item.detalles}
          </span>
        );
      case "debe":
        return (
          <span className="text-rose-500 font-semibold text-xs sm:text-sm">
            {item.debe > 0 ? formatCurrency(item.debe) : "-"}
          </span>
        );
      case "haber":
        return (
          <span className="text-emerald-500 font-semibold text-xs sm:text-sm">
            {item.haber > 0 ? formatCurrency(item.haber) : "-"}
          </span>
        );
      case "vence":
        return (
          <span
            className={`whitespace-nowrap text-xs sm:text-sm font-medium ${
              item.vencida ? "text-red-600" : "text-slate-600"
            }`}
          >
            {formatDia(item.vencimiento)}
          </span>
        );
      case "estado":
        return <EstadoMovimiento item={item} />;
      case "saldo":
        return (
          <span className="font-extrabold text-slate-800 text-xs sm:text-sm">
            {formatCurrency(item.saldo)}
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="w-full flex-1 relative flex flex-col gap-4">
      {selectedClient && resumen && (
        <div className="w-full px-0 sm:px-4">
          <TarjetasResumen resumen={resumen} />
        </div>
      )}
      <div
        className="flex-1 flex flex-col min-h-0 w-full px-0 sm:px-4 pb-4 focus:outline-none focus:ring-0"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            handleSearch();
          }
        }}
      >
        <GenericTable
          data={reversedMovements.map((m) => ({ ...m, Id: m.id }))}
          columns={baseColumns}
          defaultVisibleUidsMobile={["debe", "haber", "saldo"]}
          renderCell={renderTableCell as any}
          isLoading={isLoadingMovements}
          isError={false}
          emptyText="Sin movimientos registrados"
          search={query}
          onSearchChange={(val) => {
            setQuery(val);
            if (selectedClient) setSelectedClient(null);
          }}
          searchPlaceholder="Buscar por nombre o DNI (Presione Entrar)..."
          page={1}
          onPageChange={() => {}}
          paginationMeta={{
            totalPages: 1,
            limit: 1000,
            total: reversedMovements.length,
            page: 1,
          }}
          onRefresh={selectedClient ? () => refetchMovements() : handleSearch}
          isRefreshing={selectedClient ? isLoadingMovements : isLoadingClients}
          onNewClick={selectedClient ? handleNewPago : undefined}
          newButtonText="Nuevo Pago"
        />
      </div>

      <Modal
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        size="2xl"
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader>Seleccionar Cliente</ModalHeader>
              <ModalBody>
                {clients.length === 0 ? (
                  <p className="text-center text-gray-500 py-4">
                    No se encontraron clientes.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2 max-h-[400px] overflow-y-auto">
                    {clients.map((client) => (
                      <div
                        key={client.Id}
                        className="flex justify-between items-center p-3 hover:bg-gray-100 rounded-lg cursor-pointer transition-colors border-b last:border-0"
                        onClick={() => {
                          handleSelectClient(client);
                          onClose();
                        }}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full   bg-linear-to-br from-[#FB6900] to-[#fb6900a1] text-white flex items-center justify-center font-bold text-xs shadow-sm shrink-0">
                            {client.Nombre?.[0] || ""}
                            {client.Apellido?.[0] || ""}
                          </div>
                          <div>
                            <p className="font-semibold text-sm text-slate-800 tracking-tight">
                              {client.Nombre} {client.Apellido}
                            </p>
                            <div className="flex gap-2 text-xs font-medium text-slate-500">
                              <span>DNI: {client.Dni || "N/A"}</span>
                              {client.Mail && <span>• {client.Mail}</span>}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </ModalBody>
              <ModalFooter>
                <Button color="danger" variant="light" onPress={onClose}>
                  Cancelar
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* Payment Modal */}
      <Modal
        isOpen={isPaymentOpen}
        onOpenChange={onPaymentOpenChange}
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
        classNames={{
          backdrop: "bg-slate-900/40 backdrop-blur-md",
          base: "font-sans bg-white/95 backdrop-blur-2xl rounded-[24px] shadow-2xl border border-white/60 max-w-md",
          header: "border-b border-slate-100/60 pb-4 pt-6 px-6 sm:px-8",
          body: "py-6 px-6 sm:px-8",
          footer: "border-t border-slate-100/60 py-4 px-6 sm:px-8",
          closeButton:
            "hover:bg-slate-100 active:bg-slate-200 text-slate-400 mt-2 mr-2",
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1">
                <div className="flex items-center gap-4">
                  <div className="p-2.5 rounded-xl bg-linear-to-br from-[#67afc3]/15 to-[#2dd4bf]/15 border border-[#67afc3]/20 shadow-sm">
                    <Banknote className="w-5 h-5 text-[#67afc3]" />
                  </div>
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-800 tracking-tight">
                      Registrar Pago
                    </h2>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      Ingresa el monto a cobrar
                    </p>
                  </div>
                </div>
              </ModalHeader>
              <ModalBody>
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <label className="text-sm font-medium text-gray-700">
                      Monto a pagar
                    </label>
                    <Input
                      autoFocus
                      type="number"
                      placeholder="0.00"
                      value={amount}
                      onValueChange={setAmount}
                      startContent={
                        <div className="pointer-events-none flex items-center">
                          <span className="text-default-400 text-small">$</span>
                        </div>
                      }
                    />
                  </div>

                  <div className="flex flex-col gap-2">
                    <label className="text-sm font-medium text-gray-700">
                      Forma de Pago
                    </label>
                    <Select
                      aria-label="Forma de pago"
                      selectedKeys={nuevo.tipo === null ? [] : [String(nuevo.tipo)]}
                      onChange={(e) => {
                        if (e.target.value) nuevo.elegir(Number(e.target.value));
                      }}
                      disallowEmptySelection
                      placeholder="Seleccione forma de pago"
                    >
                      {nuevo.opciones.map(({ key, label }) => (
                        <SelectItem key={key} startContent={ICONO_MEDIO[key]}>
                          {label}
                        </SelectItem>
                      ))}
                    </Select>
                    {nuevo.opciones.length === 0 && <AvisoSinMedios />}
                    <DetallePago
                      key={nuevo.tipo}
                      tipoPago={nuevo.tipo}
                      detalle={nuevo.detalle}
                      onCambio={nuevo.setDetalle}
                      tarjetas={nuevo.tarjetas}
                      plataformas={nuevo.plataformas}
                    />
                  </div>

                  {facturasPendientes.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <Select
                        label="Aplicar a la factura"
                        labelPlacement="outside"
                        selectedKeys={[
                          facturaSeleccionada ? facturaElegida : SIN_FACTURA,
                        ]}
                        onChange={(e) =>
                          setFacturaElegida(e.target.value || SIN_FACTURA)
                        }
                        disallowEmptySelection
                        description="Si no elegís una, se aplica a las facturas más viejas"
                      >
                        {[
                          <SelectItem
                            key={SIN_FACTURA}
                            textValue="A lo más viejo"
                          >
                            A lo más viejo
                          </SelectItem>,
                          ...facturasPendientes.map((f) => (
                            <SelectItem
                              key={String(f.id)}
                              textValue={etiquetaFactura(f)}
                              description={`${formatDiaComprobante(f.fecha)} · pendiente ${formatCurrency(f.pendiente)} · vence ${formatDia(f.vencimiento)}${f.vencida ? " (vencida)" : ""}`}
                            >
                              {etiquetaFactura(f)}
                            </SelectItem>
                          )),
                        ]}
                      </Select>
                      {facturaSeleccionada && restoAMasViejas > 0 && (
                        <p
                          className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
                          data-testid="aviso-sobrante"
                        >
                          El resto ({formatCurrency(restoAMasViejas / 100)}) se
                          aplica a las facturas más viejas
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </ModalBody>
              <ModalFooter>
                <Button
                  variant="light"
                  onPress={onClose}
                  className="font-medium text-slate-500 hover:bg-slate-100 h-11 px-5 rounded-[10px]"
                >
                  Cancelar
                </Button>
                <Button
                  onPress={handleSavePayment}
                  isLoading={isRegistrandoPago}
                  className="modal-primary-action font-semibold h-11 px-6 rounded-[10px] transition-all"
                >
                  Registrar Pago
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </div>
  );
}
