"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  Divider,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Textarea,
  addToast,
} from "@heroui/react";
import { BadgeCheck, Copy, ExternalLink } from "lucide-react";

/**
 * Constancia de inscripción de ARCA (servicio público). VERIFICAR AL IMPLEMENTAR:
 * no se pudo confirmar que esta URL siga vigente ni que acepte el CUIT por parámetro,
 * por eso el botón solo abre el sitio y el CUIT se copia aparte. Abrirla NUNCA verifica.
 */
export const URL_CONSTANCIA_ARCA =
  "https://seti.afip.gob.ar/padron-puc-constancia-internet/ConsultaConstanciaAction.do";

export type EstadoVerificacion = "SIN_SOLICITAR" | "PENDIENTE" | "VERIFICADO" | "RECHAZADO";

export type PerfilVerificacion = {
  descripcion: string | null;
  estadoVerificacion: EstadoVerificacion;
  fechaSolicitudVerificacion: string | null;
  fechaVerificacion: string | null;
  observacionVerificacion: string | null;
  mostrarEnDirectorio: boolean;
  preciosPublicos: string;
};

type Accion = "VERIFICAR" | "RECHAZAR" | "QUITAR";

const ESTADOS: Record<
  EstadoVerificacion,
  { texto: string; color: "default" | "warning" | "success" | "danger" }
> = {
  SIN_SOLICITAR: { texto: "Sin solicitar", color: "default" },
  PENDIENTE: { texto: "Pendiente de verificación", color: "warning" },
  VERIFICADO: { texto: "Verificado", color: "success" },
  RECHAZADO: { texto: "Rechazado", color: "danger" },
};

const PRECIOS: Record<string, string> = {
  OCULTOS: "Ocultos",
  SOLO_CLIENTES: "Solo clientes",
  PUBLICOS: "Públicos",
};

const fecha = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-AR") : "—";

/** Bloque de verificación manual de un proveedor en su ficha del superadmin. */
export default function VerificacionProveedor({
  tenantId,
  cuit,
  perfil,
}: {
  tenantId: string;
  cuit: string | null;
  perfil: PerfilVerificacion;
}) {
  const queryClient = useQueryClient();
  const [accion, setAccion] = useState<Accion | null>(null);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const estado = ESTADOS[perfil.estadoVerificacion];
  const exigeMotivo = accion === "RECHAZAR" || accion === "QUITAR";

  const mutation = useMutation({
    mutationFn: async ({ accion, observacion }: { accion: Accion; observacion?: string }) => {
      const res = await fetch(`/api/admin/tenants/${tenantId}/verificacion`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion, ...(observacion ? { observacion } : {}) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "No se pudo actualizar la verificación");
      }
      return res.json();
    },
    onSuccess: () => {
      addToast({ title: "Verificación actualizada", color: "success" });
      cerrar();
      queryClient.invalidateQueries({ queryKey: ["admin-tenant", tenantId] });
      queryClient.invalidateQueries({ queryKey: ["admin-tenants"] });
    },
    onError: (e: Error) => {
      // 409: el estado cambió; se informa y se recarga la ficha
      setError(e.message);
      queryClient.invalidateQueries({ queryKey: ["admin-tenant", tenantId] });
    },
  });

  const cerrar = () => {
    setAccion(null);
    setMotivo("");
    setError("");
  };

  const copiarCuit = async () => {
    if (!cuit) return;
    try {
      await navigator.clipboard.writeText(cuit);
      addToast({ title: "CUIT copiado", color: "success" });
    } catch {
      addToast({ title: "No se pudo copiar el CUIT", color: "danger" });
    }
  };

  const confirmar = () => {
    if (!accion) return;
    const texto = motivo.trim();
    if (exigeMotivo && !texto) {
      setError("El motivo es obligatorio.");
      return;
    }
    setError("");
    mutation.mutate({ accion, observacion: exigeMotivo ? texto : undefined });
  };

  const titulos: Record<Accion, string> = {
    VERIFICAR: "Verificar proveedor",
    RECHAZAR: "Rechazar verificación",
    QUITAR: "Quitar verificación",
  };

  return (
    <Card className="shadow-sm mt-6">
      <CardHeader className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold flex items-center gap-2">
          <BadgeCheck className="w-4 h-4" /> Verificación del Marketplace
        </h3>
        <Chip size="sm" variant="flat" color={estado.color}>
          {estado.texto}
        </Chip>
      </CardHeader>
      <Divider />
      <CardBody className="space-y-3">
        <Fila label="CUIT" value={cuit || "—"} />
        <Fila label="Descripción" value={perfil.descripcion || "—"} />
        <Fila label="Solicitada el" value={fecha(perfil.fechaSolicitudVerificacion)} />
        <Fila label="Verificada el" value={fecha(perfil.fechaVerificacion)} />
        <Fila
          label="Aparecer en el directorio"
          value={perfil.mostrarEnDirectorio ? "Sí" : "No"}
        />
        <Fila label="Precios" value={PRECIOS[perfil.preciosPublicos] ?? perfil.preciosPublicos} />
        {perfil.observacionVerificacion && (
          <Fila label="Último motivo" value={perfil.observacionVerificacion} />
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            as="a"
            href={URL_CONSTANCIA_ARCA}
            target="_blank"
            rel="noopener noreferrer"
            size="sm"
            variant="flat"
            startContent={<ExternalLink className="w-4 h-4" />}
          >
            Ver constancia en ARCA
          </Button>
          <Button
            size="sm"
            variant="flat"
            startContent={<Copy className="w-4 h-4" />}
            isDisabled={!cuit}
            onPress={copiarCuit}
          >
            Copiar CUIT
          </Button>
        </div>
        <p className="text-xs text-slate-500">
          Abrir la constancia no verifica al proveedor: la decisión se toma con los botones.
        </p>

        <div className="flex flex-wrap gap-2">
          {perfil.estadoVerificacion === "PENDIENTE" && (
            <>
              <Button size="sm" color="success" onPress={() => setAccion("VERIFICAR")}>
                Verificar
              </Button>
              <Button size="sm" color="danger" variant="flat" onPress={() => setAccion("RECHAZAR")}>
                Rechazar
              </Button>
            </>
          )}
          {perfil.estadoVerificacion === "VERIFICADO" && (
            <Button size="sm" color="danger" variant="flat" onPress={() => setAccion("QUITAR")}>
              Quitar verificación
            </Button>
          )}
        </div>
      </CardBody>

      <Modal
        isOpen={accion !== null}
        onClose={cerrar}
        placement="center"
        backdrop="opaque"
      >
        <ModalContent>
          <ModalHeader>{accion ? titulos[accion] : ""}</ModalHeader>
          <ModalBody>
            {accion === "VERIFICAR" ? (
              <p className="text-sm">
                El proveedor quedará verificado y se le avisará.              </p>
            ) : (
              <p className="text-sm">
                El motivo es obligatorio y lo va a ver el proveedor.
              </p>
            )}
            {exigeMotivo ? (
              <Textarea
                label="Motivo"
                value={motivo}
                onValueChange={setMotivo}
                maxLength={500}
                isInvalid={!!error}
                errorMessage={error}
              />
            ) : (
              error && <p className="text-sm text-danger">{error}</p>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={cerrar}>
              Cancelar
            </Button>
            <Button color="primary" onPress={confirmar} isLoading={mutation.isPending}>
              Confirmar
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Card>
  );
}

function Fila({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-sm text-slate-500 shrink-0">{label}</span>
      <span className="text-sm font-medium text-slate-800 text-right">{value}</span>
    </div>
  );
}
