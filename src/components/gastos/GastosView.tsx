"use client";

import { useCaja } from "@/hooks/useCaja";
import { useGastos } from "@/hooks/useGastos";
import { ModalAbrirCaja } from "@/components/caja/ModalAbrirCaja";
import {
  Button,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  addToast,
  useDisclosure,
} from "@heroui/react";
import { modalMotionProps } from "@/lib/motionConfig";
import {
  Lock,
  Pencil,
  Plus,
  Receipt,
  Tag,
  Trash2,
  TrendingDown,
  Unlock,
} from "lucide-react";
import React, { useState, useCallback, useMemo } from "react";
import { handleNumberInput } from "@/lib/input/number";
import { AvisoSinMedios, DetallePago } from "@/components/pagos/DetallePago";
import { lineaParaEnviar, type DetalleLinea } from "@/components/pagos/usePagoNuevo";
import { useMediosPago, type OpcionCatalogo } from "@/hooks/useMediosPago";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  MEDIOS_PAGO,
  lineaDeFormaPago,
  mediosElegibles,
  textoLineaPago,
  textoMedio,
} from "@/lib/pagos/medios";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";
import GenericTable, { Column } from "@/components/shared/GenericTable";

interface PagoGasto extends DetalleLinea {
  tipoPago: number;
  monto: string;
  /** Lo que el pago ya tenía al editar: se puede conservar aunque hoy esté desactivado. */
  original?: {
    tipoPago: number;
    sinSubtipo: boolean;
    tarjeta?: OpcionCatalogo;
    plataforma?: OpcionCatalogo;
  };
}

/** Las opciones activas, más la que el pago ya tenía. */
const conOriginal = (activas: OpcionCatalogo[], original?: OpcionCatalogo) =>
  original && !activas.some((o) => o.id === original.id) ? [...activas, original] : activas;

const gastosColumns: Column[] = [
  { uid: "descripcion", name: "Descripción", sortable: false },
  { uid: "concepto", name: "Concepto", sortable: false, printAlign: "center" },
  {
    uid: "formaPago",
    name: "Forma de Pago",
    sortable: false,
    printAlign: "center",
  },
  { uid: "fecha", name: "Fecha", sortable: false, printAlign: "center" },
  {
    uid: "monto",
    name: "Monto",
    sortable: false,
    align: "end",
    printAlign: "center",
  },
  { uid: "acciones", name: "Acciones", sortable: false, align: "center" },
];

const GASTO_LIMIT = 10;

function formatMoney(val: number) {
  return Number(val).toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
  });
}

function formatDate(date: string) {
  return new Date(date).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function GastosView() {
  const { cajaActual, isLoading, isFetching, isCajaAbierta, refetch } = useCaja(
    { enableCaja: true },
  );

  const {
    conceptosGasto,
    agregarGasto,
    editarGasto,
    eliminarGasto,
    agregarConceptoGasto,
    isAddingGasto,
    isEditingGasto,
    isDeletingGasto,
    isAddingConcepto,
  } = useGastos({ enableConceptos: true });

  // ── Modales ──────────────────────────────────────────────────────────────
  const { isOpen: isAbrirOpen, onOpenChange: onAbrirChange } = useDisclosure();

  const {
    isOpen: isGastoOpen,
    onOpen: onGastoOpen,
    onOpenChange: onGastoChange,
  } = useDisclosure();

  const {
    isOpen: isConceptoOpen,
    onOpen: onConceptoOpen,
    onOpenChange: onConceptoChange,
  } = useDisclosure();

  const {
    isOpen: isDeleteOpen,
    onOpen: onDeleteOpen,
    onOpenChange: onDeleteChange,
  } = useDisclosure();

  // ── Estado local ──────────────────────────────────────────────────────────
  const [nuevoGasto, setNuevoGasto] = useState<{
    conceptoId: string;
    descripcion: string;
    pagos: PagoGasto[];
  }>({ conceptoId: "", descripcion: "", pagos: [] });

  const medios = useMediosPago();
  // Un gasto se paga con dinero: sin cuenta corriente (CAJA-PAY-01)
  const ofrecidos = mediosElegibles("GASTO", medios.habilitados);
  const reemplazarPago = (index: number, pago: PagoGasto) =>
    setNuevoGasto((g) => ({ ...g, pagos: g.pagos.map((p, i) => (i === index ? pago : p)) }));

  const [editingGastoId, setEditingGastoId] = useState<number | null>(null);
  const [gastoToDelete, setGastoToDelete] = useState<number | null>(null);
  const [nuevoConcepto, setNuevoConcepto] = useState("");
  const [gastoSearch, setGastoSearch] = useState("");
  const [gastoPage, setGastoPage] = useState(1);

  // ── Datos ─────────────────────────────────────────────────────────────────
  const gastos = cajaActual?.Gasto || [];

  const filteredGastos = useMemo(() => {
    if (!gastoSearch.trim()) return gastos;
    const q = gastoSearch.toLowerCase();
    return gastos.filter(
      (g: any) =>
        g.Descripcion?.toLowerCase().includes(q) ||
        g.ConceptoGastos?.Descripcion?.toLowerCase().includes(q),
    );
  }, [gastos, gastoSearch]);

  const paginatedGastos = useMemo(() => {
    const start = (gastoPage - 1) * GASTO_LIMIT;
    return filteredGastos.slice(start, start + GASTO_LIMIT);
  }, [filteredGastos, gastoPage]);

  const gastoPaginationMeta = useMemo(
    () => ({
      total: filteredGastos.length,
      page: gastoPage,
      limit: GASTO_LIMIT,
      totalPages: Math.max(1, Math.ceil(filteredGastos.length / GASTO_LIMIT)),
    }),
    [filteredGastos.length, gastoPage],
  );

  // Efectivo en el cajón (apertura + entradas - salidas). Al editar un gasto,
  // lo que ese gasto ya había sacado vuelve a estar disponible.
  const efectivoDeEsteGasto = editingGastoId
    ? (gastos.find((g: any) => g.Id === editingGastoId)?.FormaPago ?? [])
        .filter((f: any) => f.TipoPago === TIPO_PAGO.EFECTIVO)
        .reduce((s: number, f: any) => s + Number(f.Monto), 0)
    : 0;
  const efectivoDisponible = cajaActual
    ? Number(cajaActual.MontoInicial || 0) +
      Number(cajaActual.TotalEntradaEfectivo || 0) -
      Number(cajaActual.TotalSalidaEfectivo || 0) +
      efectivoDeEsteGasto
    : 0;
  const efectivoDelGasto = nuevoGasto.pagos
    .filter((p) => p.tipoPago === TIPO_PAGO.EFECTIVO)
    .reduce((s, p) => s + (parseFloat(p.monto.replace(",", ".")) || 0), 0);
  const superaEfectivo =
    efectivoDelGasto > 0 && efectivoDelGasto > efectivoDisponible + 0.001;

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleAgregarConcepto = async () => {
    if (!nuevoConcepto) return;
    try {
      await agregarConceptoGasto(nuevoConcepto);
      onConceptoChange();
      setNuevoConcepto("");
      addToast({ title: "Concepto creado", color: "success" });
    } catch (error) {
      addToast({
        title: "Error",
        description:
          error instanceof Error
            ? error.message
            : "No se pudo crear el concepto",
        color: "danger",
      });
    }
  };

  const handleAgregarGasto = async () => {
    try {
      const pagosFormatted = nuevoGasto.pagos.map((p) =>
        lineaParaEnviar({ ...p, monto: parseFloat(p.monto.replace(",", ".")) }),
      );
      for (const [i, linea] of pagosFormatted.entries()) {
        const { original } = nuevoGasto.pagos[i];
        const conservaSinSubtipo = !!original?.sinSubtipo && original.tipoPago === linea.tipoPago;
        const r = lineaPagoSchema("GASTO", { exigirSubtipo: !conservaSinSubtipo }).safeParse(linea);
        if (!r.success) {
          addToast({ title: "Atención", description: r.error.issues[0].message, color: "warning" });
          return;
        }
      }

      if (editingGastoId) {
        await editarGasto({
          id: editingGastoId,
          conceptoId: Number(nuevoGasto.conceptoId),
          descripcion: nuevoGasto.descripcion,
          pagos: pagosFormatted,
        });
        addToast({ title: "Gasto actualizado", color: "success" });
      } else {
        await agregarGasto({
          conceptoId: Number(nuevoGasto.conceptoId),
          descripcion: nuevoGasto.descripcion,
          pagos: pagosFormatted,
        });
        addToast({ title: "Gasto registrado", color: "success" });
      }

      onGastoChange();
      setNuevoGasto({ conceptoId: "", descripcion: "", pagos: [] });
      setEditingGastoId(null);
    } catch (error: any) {
      medios.refrescar();
      addToast({
        title: "Error",
        description:
          error?.message ||
          (editingGastoId
            ? "No se pudo actualizar el gasto"
            : "No se pudo registrar el gasto"),
        color: "danger",
      });
    }
  };

  const prepareEditGasto = useCallback(
    (gasto: any) => {
      setEditingGastoId(gasto.Id);
      const pagos =
        gasto.FormaPago?.map((fp: any): PagoGasto => {
          const { tarjeta, plataforma, ...linea } = lineaDeFormaPago(fp);
          return {
            ...linea,
            monto: fp.Monto.toString().replace(".", ","),
            original: {
              tipoPago: linea.tipoPago,
              sinSubtipo: linea.tipoPago === TIPO_PAGO.TARJETA && !linea.tipoTarjeta,
              ...(linea.tarjetaId ? { tarjeta: { id: linea.tarjetaId, nombre: tarjeta ?? "Tarjeta" } } : {}),
              ...(linea.plataformaPagoId
                ? { plataforma: { id: linea.plataformaPagoId, nombre: plataforma ?? "Plataforma" } }
                : {}),
            },
          };
        }) || [];
      setNuevoGasto({
        conceptoId: String(gasto.ConceptoGastoId),
        descripcion: gasto.Descripcion,
        pagos,
      });
      onGastoOpen();
    },
    [onGastoOpen],
  );

  const handleEliminarGasto = async () => {
    if (!gastoToDelete) return;
    try {
      await eliminarGasto(gastoToDelete);
      addToast({ title: "Gasto eliminado", color: "success" });
      onDeleteChange();
      setGastoToDelete(null);
    } catch (error: any) {
      addToast({
        title: "Error",
        description: error?.message || "No se pudo eliminar el gasto",
        color: "danger",
      });
    }
  };

  // ── Render celda ──────────────────────────────────────────────────────────
  const renderGastoCell = useCallback(
    (gasto: any, columnKey: React.Key) => {
      switch (columnKey) {
        case "descripcion":
          return (
            <span className="text-sm font-medium text-gray-800">
              {gasto.Descripcion}
            </span>
          );
        case "concepto":
          return (
            <Chip size="sm" variant="flat" color="danger" className="text-xs">
              {gasto.ConceptoGastos?.Descripcion || "Gasto"}
            </Chip>
          );
        case "formaPago":
          return (
            <div className="">
              {gasto.FormaPago?.map((p: any) => (
                <Chip key={p.Id} size="sm" variant="flat" className="text-xs">
                  {textoLineaPago(lineaDeFormaPago(p))}
                </Chip>
              ))}
            </div>
          );
        case "fecha":
          return formatDate(gasto.Fecha);
        case "monto":
          return (
            <span className="font-semibold text-danger">
              -{formatMoney(gasto.Monto)}
            </span>
          );
        case "acciones":
          return (
            <div className="flex gap-1 justify-center">
              <Button
                isIconOnly
                size="sm"
                variant="light"
                color="warning"
                onPress={() => prepareEditGasto(gasto)}
              >
                <Pencil size={16} />
              </Button>
              <Button
                isIconOnly
                size="sm"
                variant="light"
                color="danger"
                onPress={() => {
                  setGastoToDelete(gasto.Id);
                  onDeleteOpen();
                }}
              >
                <Trash2 size={16} />
              </Button>
            </div>
          );
        default:
          return null;
      }
    },
    [prepareEditGasto, onDeleteOpen],
  );

  // ── Caja cerrada ──────────────────────────────────────────────────────────
  if (!isCajaAbierta || !cajaActual) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-6 text-gray-500 px-4">
        <div className="p-6 rounded-full bg-gray-50 border border-gray-200">
          <Lock className="w-10 h-10 sm:w-16 sm:h-16 text-gray-300" />
        </div>
        <div className="text-center max-w-xs">
          <h2 className="text-lg sm:text-xl font-semibold text-gray-700">
            La caja está cerrada
          </h2>
          <p className="text-sm mt-1">
            Debés abrir la caja para comenzar a registrar operaciones.
          </p>
        </div>
        <Button
          onPress={() => onAbrirChange()}
          className="bg-[#0F2233] text-white font-semibold px-5 h-10 rounded-xl gap-2 hover:bg-[#0F2233]/80 transition-all shadow-sm text-sm"
          startContent={<Unlock size={15} strokeWidth={2.5} />}
        >
          Abrir Caja
        </Button>
        <ModalAbrirCaja open={isAbrirOpen} onClose={onAbrirChange} />
      </div>
    );
  }

  // ── Vista principal ───────────────────────────────────────────────────────
  return (
    <>
      <GenericTable
        data={paginatedGastos}
        columns={gastosColumns}
        isLoading={isLoading}
        isError={false}
        search={gastoSearch}
        onSearchChange={(val) => {
          setGastoSearch(val);
          setGastoPage(1);
        }}
        searchPlaceholder="Buscar gasto..."
        page={gastoPage}
        onPageChange={setGastoPage}
        paginationMeta={gastoPaginationMeta}
        isRefreshing={isFetching}
        onRefresh={refetch}
        renderCell={renderGastoCell}
        emptyText="No hay gastos registrados en esta caja."
        printConfig={{ title: "Gastos de Caja" }}
        onNewClick={() => {
          setEditingGastoId(null);
          setNuevoGasto({ conceptoId: "", descripcion: "", pagos: [] });
          onGastoOpen();
        }}
        newButtonText="Nuevo Gasto"
      />

      {/* ── Modal Nuevo / Editar Gasto ─────────────────────────────────── */}
      <Modal
        isOpen={isGastoOpen}
        onOpenChange={onGastoChange}
        size="2xl"
        placement="center"
        backdrop="opaque"
        scrollBehavior="inside"
        motionProps={modalMotionProps}
        classNames={{
          wrapper: "z-[1000]",
          base: "bg-white shadow-2xl border border-slate-200",
          closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3 pr-8">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: "#67afc3" }}
                  >
                    <Receipt size={18} className="text-white" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-base font-bold text-slate-800 leading-tight">
                      {editingGastoId ? "Editar Gasto" : "Registrar Gasto"}
                    </span>
                    <span className="text-xs text-slate-400 font-normal">
                      {editingGastoId
                        ? "Modificá los datos del gasto"
                        : "Registrá un nuevo gasto de caja"}
                    </span>
                  </div>
                </div>
              </ModalHeader>

              <ModalBody className="py-5 gap-4">
                <div className="flex gap-2 items-end">
                  <Select
                    label="Concepto"
                    placeholder="Seleccione un concepto"
                    selectedKeys={
                      nuevoGasto.conceptoId ? [nuevoGasto.conceptoId] : []
                    }
                    onChange={(e) =>
                      setNuevoGasto({
                        ...nuevoGasto,
                        conceptoId: e.target.value,
                      })
                    }
                    className="flex-1"
                  >
                    {conceptosGasto?.map((c) => (
                      <SelectItem key={c.Id.toString()}>
                        {c.Descripcion}
                      </SelectItem>
                    ))}
                  </Select>
                  <Button
                    isIconOnly
                    variant="flat"
                    className="bg-[#67afc3]/10 text-[#67afc3] hover:bg-[#67afc3]/20"
                    onPress={onConceptoOpen}
                    aria-label="Nuevo concepto"
                  >
                    <Plus size={20} />
                  </Button>
                </div>

                <Input
                  label="Descripción"
                  placeholder="Detalle del gasto"
                  value={nuevoGasto.descripcion}
                  onValueChange={(val) =>
                    setNuevoGasto({ ...nuevoGasto, descripcion: val })
                  }
                />

                <div className="border border-slate-100 bg-slate-50/60 p-4 rounded-2xl flex flex-col gap-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-semibold text-slate-600">
                      Formas de Pago
                    </span>
                    <Button
                      size="sm"
                      variant="light"
                      startContent={<Plus size={14} />}
                      className="text-[#67afc3] hover:bg-[#67afc3]/10 font-medium"
                      onPress={() => {
                        // El primero sin usar; si ya están todos, se puede repetir
                        const nextType =
                          ofrecidos.find((m) => !nuevoGasto.pagos.some((p) => p.tipoPago === m)) ??
                          ofrecidos[0];
                        if (nextType) {
                          setNuevoGasto({
                            ...nuevoGasto,
                            pagos: [
                              ...nuevoGasto.pagos,
                              { tipoPago: nextType, monto: "" },
                            ],
                          });
                        }
                      }}
                      isDisabled={ofrecidos.length === 0}
                    >
                      Agregar Pago
                    </Button>
                  </div>

                  {ofrecidos.length === 0 && <AvisoSinMedios />}
                  {nuevoGasto.pagos.map((pago, index) => (
                    <div key={index} className="flex flex-col gap-2">
                      <div className="flex gap-2 items-center">
                        <Select
                          label="Tipo"
                          className="w-1/3"
                          size="sm"
                          disallowEmptySelection
                          selectedKeys={[String(pago.tipoPago)]}
                          onChange={(e) => {
                            // Al cambiar de medio, el detalle del anterior no sirve
                            if (e.target.value) {
                              reemplazarPago(index, {
                                tipoPago: Number(e.target.value),
                                monto: pago.monto,
                                original: pago.original,
                              });
                            }
                          }}
                        >
                          {MEDIOS_PAGO.filter(
                            (m) => ofrecidos.includes(m) || m === pago.original?.tipoPago,
                          ).map((m) => (
                            <SelectItem key={m}>{textoMedio(m)}</SelectItem>
                          ))}
                        </Select>
                        <Input
                          label="Monto"
                          size="sm"
                          placeholder="0.00"
                          value={pago.monto}
                          onValueChange={(val) =>
                            handleNumberInput(val, (monto) => reemplazarPago(index, { ...pago, monto }))
                          }
                          className="flex-1"
                        />
                        <Button
                          isIconOnly
                          size="sm"
                          color="danger"
                          variant="light"
                          aria-label={`Quitar pago ${index + 1}`}
                          onPress={() =>
                            setNuevoGasto({
                              ...nuevoGasto,
                              pagos: nuevoGasto.pagos.filter((_, i) => i !== index),
                            })
                          }
                        >
                          <TrendingDown size={16} />
                        </Button>
                      </div>
                      <DetallePago
                        key={pago.tipoPago}
                        tipoPago={pago.tipoPago}
                        detalle={pago}
                        onCambio={(detalle) => reemplazarPago(index, { ...pago, ...detalle })}
                        tarjetas={conOriginal(medios.tarjetas, pago.original?.tarjeta)}
                        plataformas={conOriginal(medios.plataformas, pago.original?.plataforma)}
                      />
                    </div>
                  ))}

                  <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                    <span className="text-sm font-semibold text-slate-600">
                      Total:
                    </span>
                    <span
                      className="font-bold text-lg"
                      style={{ color: "#67afc3" }}
                    >
                      {formatMoney(
                        nuevoGasto.pagos.reduce(
                          (acc, p) =>
                            acc + (parseFloat(p.monto.replace(",", ".")) || 0),
                          0,
                        ),
                      )}
                    </span>
                  </div>
                </div>

                {superaEfectivo && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
                  >
                    <p className="font-semibold">
                      El pago en efectivo supera lo que hay en la caja (
                      {formatMoney(efectivoDisponible)}).
                    </p>
                    <p className="text-xs mt-0.5">
                      Podés guardarlo igual, pero al cerrar el efectivo esperado
                      va a quedar negativo.
                    </p>
                  </div>
                )}
              </ModalBody>

              <ModalFooter className="border-t border-slate-100 gap-2">
                <Button
                  variant="light"
                  className="font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
                  onPress={onClose}
                >
                  Cancelar
                </Button>
                <Button
                  className="modal-primary-action font-bold rounded-xl"
                  onPress={handleAgregarGasto}
                  isLoading={isAddingGasto || isEditingGasto}
                  isDisabled={
                    nuevoGasto.pagos.length === 0 ||
                    !nuevoGasto.conceptoId ||
                    !nuevoGasto.descripcion ||
                    nuevoGasto.pagos.some(
                      (p) =>
                        !p.monto || parseFloat(p.monto.replace(",", ".")) <= 0,
                    )
                  }
                >
                  {editingGastoId ? "Actualizar" : "Guardar"}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* ── Modal Nuevo Concepto ───────────────────────────────────────── */}
      <Modal
        isOpen={isConceptoOpen}
        onOpenChange={onConceptoChange}
        size="sm"
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
        classNames={{
          wrapper: "z-[1000]",
          base: "bg-white shadow-2xl border border-slate-200",
          closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3 pr-8">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: "#67afc3" }}
                  >
                    <Tag size={18} className="text-white" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-base font-bold text-slate-800 leading-tight">
                      Nuevo Concepto
                    </span>
                    <span className="text-xs text-slate-400 font-normal">
                      Agregá una categoría de gasto
                    </span>
                  </div>
                </div>
              </ModalHeader>

              <ModalBody className="py-5">
                <Input
                  label="Descripción"
                  placeholder="Ej: Limpieza, Insumos..."
                  value={nuevoConcepto}
                  onValueChange={setNuevoConcepto}
                />
              </ModalBody>

              <ModalFooter className="border-t border-slate-100 gap-2">
                <Button
                  variant="light"
                  className="font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
                  onPress={onClose}
                >
                  Cancelar
                </Button>
                <Button
                  className="modal-primary-action font-bold rounded-xl"
                  onPress={handleAgregarConcepto}
                  isLoading={isAddingConcepto}
                >
                  Guardar
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* ── Modal Confirmar Eliminación ────────────────────────────────── */}
      <Modal
        isOpen={isDeleteOpen}
        onOpenChange={onDeleteChange}
        size="sm"
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
        classNames={{
          wrapper: "z-[1000]",
          base: "bg-white shadow-2xl border border-slate-200",
          closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3 pr-8">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 bg-rose-100">
                    <Trash2 size={18} className="text-rose-600" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-base font-bold text-slate-800 leading-tight">
                      Eliminar Gasto
                    </span>
                    <span className="text-xs text-slate-400 font-normal">
                      Esta acción no se puede deshacer
                    </span>
                  </div>
                </div>
              </ModalHeader>

              <ModalBody className="py-5">
                <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 flex flex-col gap-1">
                  <p className="text-sm font-semibold text-rose-700">
                    ¿Estás seguro de que deseas eliminar este gasto?
                  </p>
                  <p className="text-xs text-rose-500">
                    Se revertirán los movimientos registrados en la caja.
                  </p>
                </div>
              </ModalBody>

              <ModalFooter className="border-t border-slate-100 gap-2">
                <Button
                  variant="light"
                  className="font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
                  onPress={onClose}
                >
                  Cancelar
                </Button>
                <Button
                  className="bg-rose-500 hover:bg-rose-600 text-white font-bold rounded-xl shadow-md shadow-rose-500/30"
                  onPress={handleEliminarGasto}
                  isLoading={isDeletingGasto}
                >
                  Eliminar
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
