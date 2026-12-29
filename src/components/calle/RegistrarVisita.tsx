"use client";

/** Registrar o corregir la visita de hoy (SPEC-CALLE-002 D5, D6). Un error no borra lo escrito. */
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalHeader, Textarea, addToast } from "@heroui/react";
import { useMutation } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { modalClassNames } from "@/components/marketplace/modalEstilos";
import { MensajeError } from "@/components/portal-proveedor/preventa/Campos";
import { modalMotionProps } from "@/lib/motionConfig";
import { achicarImagen } from "@/lib/utils/achicarImagen";
import type { RegistrarVisitaInput } from "@/lib/validations/calle.schema";
import { pedirCalle, useRefrescarCalle, type Ficha } from "./api";
import { AvisoLejos } from "./AvisoLejos";
import { BOTON, PRINCIPAL } from "./Piezas";
import { TEXTO_ESTADO, TEXTO_MOTIVO } from "./textos";
import { useUbicacion } from "./useUbicacion";

type Resultado = NonNullable<RegistrarVisitaInput["resultado"]>;
type Motivo = NonNullable<RegistrarVisitaInput["motivo"]>;

const RESULTADOS: Resultado[] = ["SIN_PEDIDO", "CERRADO", "NO_ATENDIO"];
const MOTIVOS = Object.keys(TEXTO_MOTIVO) as Motivo[];

function Opciones<T extends string>({
  titulo,
  opciones,
  textos,
  valor,
  onElegir,
}: {
  titulo: string;
  opciones: readonly T[];
  textos: Record<T, string>;
  valor: T | null;
  onElegir: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={titulo} className="flex flex-col gap-2">
      <p className="font-semibold text-slate-900">{titulo}</p>
      {opciones.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={valor === o}
          onClick={() => onElegir(o)}
          className={`min-h-12 rounded-xl border-2 px-4 text-left text-base font-semibold ${
            valor === o ? "border-[#0066FF] bg-blue-50 text-[#0050cb]" : "border-slate-200 text-slate-800"
          }`}
        >
          {textos[o]}
        </button>
      ))}
    </div>
  );
}

export function RegistrarVisita({ ficha, onClose }: { ficha: Ficha; onClose: () => void }) {
  const previa = ficha.visitaDeHoy;
  const conPedido = previa?.resultado === "CON_PEDIDO";
  const [resultado, setResultado] = useState<Resultado | null>(
    previa && previa.resultado !== "CON_PEDIDO" ? previa.resultado : null,
  );
  const [motivo, setMotivo] = useState<Motivo | null>(previa?.motivo ?? null);
  const [notas, setNotas] = useState(previa?.notas ?? "");
  const [foto, setFoto] = useState<File | null>(null);
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  const { ubicacion, buscando, paraGuardar } = useUbicacion();
  const refrescar = useRefrescarCalle();

  const vista = useMemo(() => (foto ? URL.createObjectURL(foto) : null), [foto]);
  useEffect(() => () => void (vista && URL.revokeObjectURL(vista)), [vista]);

  const guardar = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const datos: RegistrarVisitaInput = {
        clienteId: ficha.id,
        ...(resultado && { resultado }),
        ...(resultado === "SIN_PEDIDO" && motivo && { motivo }),
        notas,
        ubicacion: await paraGuardar(),
        ...(quitarFoto && !foto && { quitarFoto }),
      };
      let cuerpo: unknown = datos;
      if (foto) {
        const form = new FormData();
        form.set("datos", JSON.stringify(datos));
        form.set("foto", foto);
        cuerpo = form;
      }
      return pedirCalle<{ id: number }>("visitas", { metodo: "POST", cuerpo });
    },
    onSuccess: () => {
      void refrescar();
      addToast({ title: "Visita guardada", color: "success" });
      onClose();
    },
  });

  const elegirFoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const elegida = e.target.files?.[0];
    // Así se puede volver a elegir la misma
    e.target.value = "";
    if (!elegida) return;
    setErrorFoto(null);
    setPreparando(true);
    try {
      setFoto(await achicarImagen(elegida));
    } catch {
      setErrorFoto("No se pudo leer la foto. Probá con otra o guardá sin foto");
    } finally {
      setPreparando(false);
    }
  };

  const quedaFoto = previa?.tieneFoto && !quitarFoto;
  const completo = conPedido || (resultado !== null && (resultado !== "SIN_PEDIDO" || motivo !== null));

  return (
    <Modal
      isOpen
      onOpenChange={(abierto) => !abierto && !guardar.isPending && onClose()}
      isDismissable={false}
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={modalClassNames}
    >
      <ModalContent>
        <ModalHeader>{previa ? "Visita de hoy" : "Registrar visita"}</ModalHeader>
        {/* El botón va con el contenido: en un pie fijo lo taparía el teclado (PD13) */}
        <ModalBody>
          <div className="flex flex-col gap-5">
            <AvisoLejos telefono={ubicacion} cliente={ficha} />
            {conPedido ? (
              <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
                Hoy le tomaste un pedido. Podés cambiar las notas y la foto.
              </p>
            ) : (
              <>
                <Opciones
                  titulo="¿Cómo te fue?"
                  opciones={RESULTADOS}
                  textos={TEXTO_ESTADO}
                  valor={resultado}
                  onElegir={setResultado}
                />
                {resultado === "SIN_PEDIDO" && (
                  <Opciones
                    titulo="¿Por qué no pidió?"
                    opciones={MOTIVOS}
                    textos={TEXTO_MOTIVO}
                    valor={motivo}
                    onElegir={setMotivo}
                  />
                )}
              </>
            )}
            <Textarea
              label="Notas (opcional)"
              value={notas}
              onValueChange={setNotas}
              maxLength={500}
              minRows={2}
              classNames={{ input: "text-base" }}
            />
            <div className="flex flex-col gap-2">
              {vista && (
                // eslint-disable-next-line @next/next/no-img-element -- es un archivo del teléfono
                <img src={vista} alt="Foto de la visita" className="max-h-48 rounded-xl object-contain" />
              )}
              {quedaFoto && !foto && <p className="text-sm text-slate-600">Esta visita ya tiene una foto.</p>}
              <label
                className={`${BOTON} flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-100 text-slate-800 focus-within:ring-2 focus-within:ring-[#0066FF]`}
              >
                <Camera size={18} aria-hidden />
                {preparando ? "Preparando…" : foto || quedaFoto ? "Cambiar foto" : "Sacar foto (opcional)"}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={elegirFoto}
                />
              </label>
              {(foto || quedaFoto) && (
                <Button
                  variant="light"
                  className={BOTON}
                  onPress={() => (foto ? setFoto(null) : setQuitarFoto(true))}
                >
                  Quitar foto
                </Button>
              )}
              {errorFoto && <MensajeError>{errorFoto}</MensajeError>}
            </div>
            {!buscando && !ubicacion && (
              <p className="text-sm text-slate-600">
                No tenemos la ubicación del teléfono: la visita se guarda sin ella.
              </p>
            )}
            {guardar.error && <MensajeError>{guardar.error.message}</MensajeError>}
            <Button
              className={PRINCIPAL}
              isDisabled={!completo || preparando}
              isLoading={guardar.isPending}
              onPress={() => guardar.mutate()}
            >
              Guardar visita
            </Button>
          </div>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
