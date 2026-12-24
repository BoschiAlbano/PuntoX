"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  addToast,
} from "@heroui/react";
import { Link2, Link2Off, MessageCircle, Share2 } from "lucide-react";
import { esCompartible } from "@/lib/comprobantes/compartible";
import type { FacturaElectronicaCompartible } from "@/lib/comprobantes/compartible";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import { modalMotionProps } from "@/lib/motionConfig";
import { urlWhatsappComprobante } from "@/lib/utils/whatsapp";
import { useUserStore } from "@/store/useUserStore";

/** Permiso para crear y anular el link (D10). */
const PERMISO_ESCRITURA = "ventas:set";

export interface CompartirComprobanteProps {
  /** Id del comprobante. */
  comprobanteId: number;
  /** Tipo local del comprobante (R4). */
  tipoComprobante: number;
  /** Registro de ARCA del comprobante; `null` si no pasó por ARCA (R4). */
  facturaElectronica?: FacturaElectronicaCompartible | null;
  /** Estado fiscal visible: con ARCA, una factura en "No" no admite links nuevos (SPEC-FISC-004 PD7). */
  estadoVisible?: EstadoVisibleFiscal | null;
  /** Nombre del cliente para el saludo (R9). */
  nombreCliente?: string | null;
  /** Teléfono del cliente, tal como está cargado (R9). */
  telefonoCliente?: string | null;
  /** Ej. "Factura B 0001-00000123". */
  etiqueta: string;
  /** Nombre del comercio para el mensaje. */
  comercio?: string | null;
  /** Clases extra del botón (el estilo cambia según dónde se use). */
  className?: string;
}

interface EnlaceVigente {
  token: string;
  ruta: string;
}

/** Saca el mensaje de un error de la API (`{ error: { message } }` o texto). */
async function mensajeDeError(res: Response, porDefecto: string) {
  try {
    const body = await res.json();
    const e = body?.error;
    return (typeof e === "string" ? e : e?.message) || porDefecto;
  } catch {
    return porDefecto;
  }
}

/** Copia al portapapeles; si el navegador no deja, prueba con el método viejo. */
async function copiarAlPortapapeles(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    return;
  } catch {
    const area = document.createElement("textarea");
    area.value = texto;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    if (!ok) throw new Error("No se pudo copiar el link");
  }
}

/**
 * Botón "Compartir" de un comprobante (SPEC-COMP-002, D4): WhatsApp, copiar
 * el link y anularlo. Solo se muestra si el comprobante se puede compartir
 * (R4) y el usuario tiene `ventas:set`.
 */
export default function CompartirComprobante({
  comprobanteId,
  tipoComprobante,
  facturaElectronica,
  estadoVisible,
  nombreCliente,
  telefonoCliente,
  etiqueta,
  comercio,
  className,
}: CompartirComprobanteProps) {
  const queryClient = useQueryClient();
  const { isAdministrador, isSuperAdmin, permissions } = useUserStore();
  const [ocupado, setOcupado] = useState(false);
  const [confirmarAnular, setConfirmarAnular] = useState(false);

  const puedeEscribir =
    !!isAdministrador ||
    !!isSuperAdmin ||
    !!permissions?.includes(PERMISO_ESCRITURA);
  const compartible = esCompartible({ tipoComprobante, facturaElectronica, estadoVisible });
  // Una factura en "No" puede tener un link de antes de activar ARCA: hay que poder anularlo
  const puedeTenerEnlace = puedeEscribir && (compartible || estadoVisible === "No");

  const queryKey = ["enlace-comprobante", comprobanteId];
  const { data: enlaceVigente } = useQuery({
    queryKey,
    queryFn: async () => {
      const res = await fetch(
        `/api/comprobantes/enlace?comprobanteId=${comprobanteId}`,
      );
      if (!res.ok) return null;
      const body = await res.json();
      return (body.enlace as EnlaceVigente | null) ?? null;
    },
    enabled: puedeTenerEnlace,
    staleTime: 0,
  });

  const tieneEnlace = !!enlaceVigente;
  if (!puedeTenerEnlace || (!compartible && !tieneEnlace)) return null;

  /** Pide el link (D5: si ya hay uno vigente devuelve el mismo) y arma la URL completa. */
  const pedirLink = async (): Promise<string> => {
    const res = await fetch("/api/comprobantes/enlace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comprobanteId }),
    });
    if (!res.ok) {
      throw new Error(await mensajeDeError(res, "No se pudo crear el link"));
    }
    const { ruta } = (await res.json()) as EnlaceVigente;
    queryClient.invalidateQueries({ queryKey });
    return `${window.location.origin}${ruta}`;
  };

  const avisarError = (e: unknown) =>
    addToast({
      title: "No se pudo compartir",
      description: e instanceof Error ? e.message : "Error inesperado",
      color: "danger",
    });

  const compartirPorWhatsapp = async () => {
    // La pestaña se abre ya, dentro del toque del usuario: después del await
    // los bloqueadores de ventanas emergentes la frenarían.
    const ventana = window.open("about:blank", "_blank");
    setOcupado(true);
    try {
      const link = await pedirLink();
      const url = urlWhatsappComprobante({
        telefono: telefonoCliente,
        nombreCliente,
        etiqueta,
        comercio,
        link,
      });
      if (ventana) {
        ventana.location.href = url;
      } else if (!window.open(url, "_blank")) {
        addToast({
          title: "Ventana bloqueada",
          description:
            "Permití las ventanas emergentes de este sitio para abrir WhatsApp.",
          color: "warning",
        });
      }
    } catch (e) {
      ventana?.close();
      avisarError(e);
    } finally {
      setOcupado(false);
    }
  };

  const copiarLink = async () => {
    setOcupado(true);
    try {
      const link = await pedirLink();
      await copiarAlPortapapeles(link);
      addToast({ title: "Link copiado", color: "success" });
    } catch (e) {
      avisarError(e);
    } finally {
      setOcupado(false);
    }
  };

  const anularLink = async () => {
    setOcupado(true);
    try {
      const res = await fetch(
        `/api/comprobantes/enlace?comprobanteId=${comprobanteId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new Error(await mensajeDeError(res, "No se pudo anular el link"));
      }
      await queryClient.invalidateQueries({ queryKey });
      setConfirmarAnular(false);
      addToast({ title: "Link anulado", color: "success" });
    } catch (e) {
      addToast({
        title: "No se pudo anular el link",
        description: e instanceof Error ? e.message : "Error inesperado",
        color: "danger",
      });
    } finally {
      setOcupado(false);
    }
  };

  const opciones = [
    {
      key: "whatsapp",
      label: "WhatsApp",
      icono: <MessageCircle size={16} className="text-emerald-600" />,
    },
    {
      key: "copiar",
      label: "Copiar link",
      icono: <Link2 size={16} className="text-slate-600" />,
    },
    ...(tieneEnlace
      ? [
          {
            key: "anular",
            label: "Anular link",
            icono: <Link2Off size={16} className="text-red-500" />,
          },
        ]
      : []),
  ];

  const alElegir = (key: string | number) => {
    if (key === "whatsapp") void compartirPorWhatsapp();
    else if (key === "copiar") void copiarLink();
    else if (key === "anular") setConfirmarAnular(true);
  };

  return (
    <>
      <Dropdown placement="bottom-end">
        <DropdownTrigger>
          <Button
            size="sm"
            variant="bordered"
            aria-label="Compartir"
            isLoading={ocupado}
            className={
              className ??
              "bg-white border-slate-300 text-slate-700 font-bold px-3 sm:px-5 h-9 sm:h-11 rounded-xl shadow-sm cursor-pointer shrink-0"
            }
            startContent={ocupado ? undefined : <Share2 size={16} strokeWidth={2.5} />}
          >
            Compartir
          </Button>
        </DropdownTrigger>
        <DropdownMenu
          aria-label="Opciones para compartir"
          items={opciones}
          onAction={alElegir}
        >
          {(op) => (
            <DropdownItem
              key={op.key}
              textValue={op.label}
              startContent={op.icono}
              className={op.key === "anular" ? "text-red-500" : undefined}
              color={op.key === "anular" ? "danger" : "default"}
            >
              {op.label}
            </DropdownItem>
          )}
        </DropdownMenu>
      </Dropdown>

      <Modal
        isOpen={confirmarAnular}
        onOpenChange={setConfirmarAnular}
        placement="center"
        backdrop="opaque"
        motionProps={modalMotionProps}
        size="md"
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="text-lg font-extrabold text-slate-800">
                Anular el link
              </ModalHeader>
              <ModalBody>
                <p className="text-sm text-slate-600">
                  Quien tenga el link ya no va a poder abrir el comprobante. Si
                  lo volvés a compartir, se crea un link nuevo.
                </p>
              </ModalBody>
              <ModalFooter className="flex w-full gap-2">
                <Button
                  variant="light"
                  className="flex-1 font-medium text-slate-500"
                  onPress={onClose}
                  isDisabled={ocupado}
                >
                  Volver
                </Button>
                <Button
                  className="flex-1 bg-red-500 font-semibold text-white"
                  onPress={() => void anularLink()}
                  isLoading={ocupado}
                >
                  Anular link
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
