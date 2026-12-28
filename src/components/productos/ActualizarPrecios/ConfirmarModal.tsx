"use client";

/**
 * Confirmar una actualización de precios: en el momento o programada para otro día
 * (SPEC-PREC-001 §5.4). Un error no cierra el modal ni borra lo escrito.
 */
import { useRef, useState } from "react";
import {
  Input,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  Chip,
  Radio,
  RadioGroup,
} from "@heroui/react";
import { AlertCircle, CalendarClock, CheckCircle2 } from "lucide-react";
import type { RefsPorAudiencia } from "@/components/portal-proveedor/comunicados/SelectorAudiencia";
import type { AudienciaManual } from "@/components/portal-proveedor/comunicados/tipos";
import { inputClassNames } from "@/components/portal-proveedor/publicaciones/modalEstilos";
import {
  ErrorCambioPrecio,
  useVistaPreviaCambio,
  type OpcionesCambio,
  type ReglaActualizacion,
} from "@/hooks/useActualizarPrecios";
import { modalMotionProps } from "@/lib/motionConfig";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { AvisoClientes } from "./AvisoClientes";
import { ResumenVistaPrevia } from "./ResumenVistaPrevia";

/** Los mismos topes que controla el servidor. */
const DIAS_MAX_PROGRAMAR = 90;
const DESCRIPCION_MAX = 200;
const DETALLES_A_LA_VISTA = 3;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Si falla, lanza: el modal muestra el error y sigue abierto. */
  onConfirm: (opciones: OpcionesCambio) => Promise<void> | void;
  regla: ReglaActualizacion;
  articuloIds: number[];
  listas?: { Id: number; Nombre: string }[];
  isApplying: boolean;
}

function errorDeFecha(fecha: string, hoy: string): string | undefined {
  if (!fecha) return "Elegí la fecha";
  if (fecha <= hoy) return "Elegí una fecha a partir de mañana o aplicalo ahora";
  if (fecha > sumarDias(hoy, DIAS_MAX_PROGRAMAR)) {
    return `Se puede programar hasta ${DIAS_MAX_PROGRAMAR} días para adelante`;
  }
}

type PropsContenido = Omit<Props, "isOpen">;

function Contenido({
  onClose,
  onConfirm,
  isApplying,
  listas = [],
  ...alAbrir
}: PropsContenido) {
  // Lo elegido al abrir: al terminar se limpia la selección y el modal todavía se está cerrando
  const [{ regla, articuloIds }] = useState(alAbrir);
  const count = articuloIds.length;
  const hoy = fechaArgentina(new Date());
  const manana = sumarDias(hoy, 1);

  const [cuando, setCuando] = useState<"ahora" | "programar">("ahora");
  const [fecha, setFecha] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [avisar, setAvisar] = useState(false);
  /** `null` = la sugerida. */
  const [audienciaElegida, setAudienciaElegida] = useState<AudienciaManual | null>(null);
  const [refsElegidas, setRefsElegidas] = useState<RefsPorAudiencia | null>(null);
  const [validar, setValidar] = useState(false);
  const [error, setError] = useState<{ mensaje: string; detalles: string[] } | null>(null);
  /** Evita el doble envío; solo se libera si falla. */
  const enviando = useRef(false);
  const programar = cuando === "programar";

  // Programar deja afuera los dados de baja. El resultado no depende de qué día sea.
  const vistaPrevia = useVistaPreviaCambio({
    ...regla,
    articuloIds,
    ...(programar && { vigenteDesde: manana }),
  });

  const aviso = programar ? (vistaPrevia.data?.aviso ?? null) : null;
  const sugerida = aviso?.audienciaSugerida;
  const audiencia = audienciaElegida ?? sugerida?.audiencia ?? "CLIENTES";
  const refs: RefsPorAudiencia = refsElegidas ?? {
    LOCALIDADES: [],
    ZONAS: [],
    LISTA_PRECIO: (sugerida?.audienciaRefIds ?? []).map((id) => ({
      id,
      nombre: listas.find((l) => Number(l.Id) === id)?.Nombre ?? "Lista elegida",
    })),
  };
  const refIds =
    audiencia === "CLIENTES" || audiencia === "SEGUIDORES"
      ? []
      : refs[audiencia].map((r) => r.id);
  const audienciaCompleta =
    audiencia === "CLIENTES" || audiencia === "SEGUIDORES" || refIds.length > 0;
  const seAvisa = avisar && aviso !== null && aviso.articulosPublicados > 0;

  const errorFecha = programar ? errorDeFecha(fecha, hoy) : undefined;
  const errorAudiencia =
    seAvisa && !audienciaCompleta ? "Elegí al menos una opción" : undefined;

  const confirmar = async () => {
    if (enviando.current || isApplying) return;
    setValidar(true);
    if (errorFecha || errorAudiencia) return;

    enviando.current = true;
    setError(null);
    try {
      await onConfirm(
        programar
          ? {
              vigenteDesde: fecha,
              ...(descripcion.trim() && { descripcion: descripcion.trim() }),
              ...(seAvisa && { aviso: { audiencia, audienciaRefIds: refIds } }),
            }
          : {},
      );
    } catch (e) {
      enviando.current = false;
      setError({
        mensaje: e instanceof Error ? e.message : "Ocurrió un error inesperado.",
        detalles: e instanceof ErrorCambioPrecio ? e.detalles : [],
      });
    }
  };

  const esCosto = regla.objetivo === "costo";

  // Sobre listas el ajuste va al % de ganancia: el % es "sobre la ganancia
  // actual" y el monto fijo son "puntos de ganancia".
  const getTipoLabel = () => {
    switch (regla.tipo) {
      case "incremento_porcentaje":
        return esCosto
          ? "incremento en porcentaje"
          : "incremento en % sobre la ganancia actual";
      case "decremento_porcentaje":
        return esCosto
          ? "descuento en porcentaje"
          : "descuento en % sobre la ganancia actual";
      case "incremento_fijo":
        return esCosto ? "incremento fijo" : "suma de puntos de ganancia";
      case "decremento_fijo":
        return esCosto ? "descuento fijo" : "resta de puntos de ganancia";
      default:
        return "";
    }
  };

  const isPorcentaje = regla.tipo.includes("porcentaje");
  const valorLabel = isPorcentaje
    ? `${regla.valor}%`
    : esCosto
      ? `$${regla.valor}`
      : `${regla.valor} pts`;

  const destinoLabel = esCosto
    ? "el precio de costo (y se recalculan sus listas de precio activas con su markup)"
    : regla.objetivo === "lista_especifica"
      ? "el % de ganancia de la lista elegida (el precio final se recalcula desde el costo)"
      : "el % de ganancia de todas sus listas de precio activas (el precio final se recalcula desde el costo)";

  return (
    <>
      <ModalHeader className="flex gap-2.5 items-center py-4">
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}
        >
          <AlertCircle className="text-[#D97706] w-4 h-4" />
        </div>
        <span
          className="font-bold text-[#0F2233]"
          style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
        >
          Confirmar Actualización
        </span>
      </ModalHeader>
      <ModalBody className="py-6">
        <div className="flex flex-col gap-4">
          <p className="text-[#475569] text-sm" style={{ fontFamily: "Inter, sans-serif" }}>
            Estás por {programar ? "programar un cambio en" : "actualizar"}{" "}
            <strong className="text-[#0F2233] font-semibold">
              {count} {count === 1 ? "artículo" : "artículos"}
            </strong>:
            se modifica {destinoLabel}.
            {!esCosto &&
              " Los artículos sin precio de costo se omiten."}
          </p>

          <div
            className="p-4 rounded-xl flex flex-col gap-2.5"
            style={{
              background: "#FFFFFF",
              border: "1px solid #E2E8F0",
              boxShadow: "0 0 0 1px #E2E8F0",
            }}
          >
            <div className="flex justify-between items-center gap-3 text-sm">
              <span className="text-[#64748B]">Tipo de ajuste:</span>
              <span className="font-semibold text-right text-[#0F2233] capitalize">
                {getTipoLabel()}
              </span>
            </div>
            <div className="w-full h-px bg-[#F1F5F9]" />
            <div className="flex justify-between items-center text-sm">
              <span className="text-[#64748B]">Valor:</span>
              <strong
                className="text-lg font-bold"
                style={{
                  fontFamily: "'Plus Jakarta Sans', sans-serif",
                  color: "#0F2233",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {valorLabel}
              </strong>
            </div>
            {regla.redondear && (
              <>
                <div className="w-full h-px bg-[#F1F5F9]" />
                <div className="flex justify-between items-center text-sm">
                  <span className="text-[#64748B]">Redondeo:</span>
                  <Chip
                    size="sm"
                    variant="flat"
                    className="font-bold text-[#92400E] bg-[#FEF3C7] border border-[#FDE68A]"
                  >
                    {regla.redondeoTipo === "ceil_99"
                      ? "★ Ceil $99"
                      : regla.redondeoTipo}
                  </Chip>
                </div>
              </>
            )}
          </div>

          <ResumenVistaPrevia
            data={vistaPrevia.isPlaceholderData ? undefined : vistaPrevia.data}
            error={vistaPrevia.isFetching ? null : vistaPrevia.error}
            onReintentar={() => void vistaPrevia.refetch()}
            total={count}
            programar={programar}
          />

          <RadioGroup
            label="¿Cuándo se aplica?"
            value={cuando}
            onValueChange={(v) => {
              setCuando(v as typeof cuando);
              setValidar(false);
              setError(null);
            }}
            isDisabled={isApplying}
            classNames={{
              label: "text-sm font-semibold text-slate-700",
              wrapper: "grid grid-cols-1 sm:grid-cols-2",
            }}
          >
            <Radio value="ahora">Aplicar ahora</Radio>
            <Radio value="programar">Programar para</Radio>
          </RadioGroup>

          {programar && (
            <>
              <Input
                type="date"
                label="Fecha"
                labelPlacement="outside"
                value={fecha}
                onValueChange={(v) => {
                  setFecha(v);
                  setError(null);
                }}
                min={manana}
                max={sumarDias(hoy, DIAS_MAX_PROGRAMAR)}
                description="Se aplica ese día a la madrugada"
                isInvalid={validar && !!errorFecha}
                errorMessage={errorFecha}
                isDisabled={isApplying}
                className="sm:max-w-xs"
                classNames={inputClassNames}
              />
              <Input
                label="Descripción (opcional)"
                labelPlacement="outside"
                placeholder="Aumento lácteos diciembre"
                value={descripcion}
                onValueChange={setDescripcion}
                maxLength={DESCRIPCION_MAX}
                description={`${descripcion.length}/${DESCRIPCION_MAX}`}
                isDisabled={isApplying}
                classNames={inputClassNames}
              />
              <p className="text-xs text-slate-500">
                Se calcula sobre el precio de hoy. Si un artículo tiene otro cambio
                programado, no se suman: gana el último.
              </p>
              {aviso && (
                <AvisoClientes
                  aviso={aviso}
                  avisar={seAvisa}
                  onAvisar={(v) => {
                    setAvisar(v);
                    setError(null);
                  }}
                  audiencia={audiencia}
                  refs={refs}
                  refIds={refIds}
                  audienciaCompleta={audienciaCompleta}
                  onAudiencia={setAudienciaElegida}
                  onRefs={(a, r) => {
                    // Tocar las listas ya es elegir la audiencia
                    setAudienciaElegida(a);
                    setRefsElegidas({ ...refs, [a]: r });
                  }}
                  error={validar ? errorAudiencia : undefined}
                  isDisabled={isApplying}
                />
              )}
            </>
          )}

          <p className="text-xs text-slate-500">
            {programar
              ? "Lo podés cancelar antes de esa fecha en Cambios de precio."
              : "Esta operación no se puede deshacer de forma automática. Se recomienda haber verificado los cambios en la vista previa."}
          </p>
        </div>
      </ModalBody>
      <ModalFooter className="flex-wrap">
        {/* En el pie, que siempre está a la vista: el cuerpo se desplaza */}
        {error && (
          <div role="alert" className="w-full text-sm text-red-600">
            <p>{error.mensaje}</p>
            {error.detalles.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {error.detalles.slice(0, DETALLES_A_LA_VISTA).map((d) => (
                  <li key={d} className="break-words">{d}</li>
                ))}
                {error.detalles.length > DETALLES_A_LA_VISTA && (
                  <li>y {error.detalles.length - DETALLES_A_LA_VISTA} más</li>
                )}
              </ul>
            )}
          </div>
        )}
        <Button variant="light" onPress={onClose} isDisabled={isApplying}
          className="text-[#64748B]"
        >
          Cancelar
        </Button>
        <Button
          onPress={() => void confirmar()}
          isLoading={isApplying}
          startContent={
            !isApplying &&
            (programar ? <CalendarClock className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />)
          }
          className="font-bold text-white"
          style={{
            background: "#FF6100",
            boxShadow: "0 4px 14px 0 rgba(255,97,0,0.35)",
          }}
        >
          {programar ? "Programar cambio" : "Confirmar y aplicar"}
        </Button>
      </ModalFooter>
    </>
  );
}

export function ConfirmarModal({ isOpen, ...contenido }: Props) {
  const cerrar = () => {
    if (!contenido.isApplying) contenido.onClose();
  };
  return (
    <Modal
      isOpen={isOpen}
      onClose={cerrar}
      size="xl"
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      // Un toque afuera no puede borrar lo escrito
      isDismissable={false}
      motionProps={modalMotionProps}
      classNames={{
        base: "border border-[#E2E8F0] shadow-2xl overflow-hidden",
        header: "border-b border-[#E2E8F0]",
        body: "py-0",
        footer: "border-t border-[#E2E8F0] bg-[#F8FAFC]",
        backdrop: "bg-[#0F172A]/40 backdrop-blur-sm",
      }}
    >
      <ModalContent>
        <Contenido {...contenido} />
      </ModalContent>
    </Modal>
  );
}
