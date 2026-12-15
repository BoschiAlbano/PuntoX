"use client";

/**
 * Aceptar la invitación de un proveedor (SPEC-PROV-003, D4, D7, D14, D16, R5).
 * La tienda ve al proveedor que la invita, elige su sucursal de entrega y su
 * proveedor local y acepta. El vínculo queda aprobado o, si el CUIT no coincide,
 * pendiente de que el proveedor lo confirme.
 */
import { useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { AlertTriangle, CheckCircle2, Clock, Info } from "lucide-react";
import {
  useAceptarInvitacion,
  useInvitacion,
  type PerfilProveedorDto,
  type ProveedorLocalSugeridoDto,
} from "@/hooks/useMarketplace";
import { PerfilProveedorCard } from "./PerfilProveedorCard";
import { SelectorProveedorLocal } from "./SelectorProveedorLocal";
import { SelectorSucursalEntrega } from "./SelectorSucursalEntrega";
import { useFormularioVinculo } from "./useFormularioVinculo";
import { formatearFecha, nombreProveedor } from "./presentacion";

const URL_MIS_PROVEEDORES = "/compras/marketplace/proveedores";

/** Un vínculo en estos estados ya no necesita la invitación (D16). */
const ESTADOS_YA_VINCULADO = ["APROBADO", "SUSPENDIDO", "BLOQUEADO"];

function Aviso({
  tono,
  children,
}: {
  tono: "error" | "info" | "ok" | "espera";
  children: React.ReactNode;
}) {
  const estilos = {
    error: "border-rose-200 bg-rose-50 text-rose-700",
    info: "border-sky-200 bg-sky-50 text-sky-800",
    ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
    espera: "border-amber-200 bg-amber-50 text-amber-800",
  }[tono];
  const Icono = { error: AlertTriangle, info: Info, ok: CheckCircle2, espera: Clock }[tono];
  return (
    <div
      role={tono === "error" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${estilos}`}
    >
      <Icono size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

function IrAMisProveedores() {
  return (
    <Link
      href={URL_MIS_PROVEEDORES}
      className="text-sm font-bold text-[#0066FF] hover:text-[#0050cb] hover:underline"
    >
      Ir a Mis proveedores
    </Link>
  );
}

/** Formulario de aceptación; se monta cuando ya están los sugeridos. */
function FormularioAceptar({
  token,
  proveedor,
  venceEn,
  sugeridos,
  pendiente,
  onAceptada,
}: {
  token: string;
  proveedor: PerfilProveedorDto;
  venceEn: string;
  sugeridos: ProveedorLocalSugeridoDto[];
  pendiente: boolean;
  onAceptada: (estado: "APROBADO" | "PENDIENTE") => void;
}) {
  const aceptar = useAceptarInvitacion(token);
  const form = useFormularioVinculo(sugeridos);
  const [error, setError] = useState<string | null>(null);

  const enviar = () => {
    if (form.sucursalId === null) return;
    setError(null);
    aceptar.mutate(
      { sucursalEntregaId: form.sucursalId, proveedorLocal: form.eleccion() },
      {
        onSuccess: (respuesta) => onAceptada(respuesta.vinculo.estado),
        onError: (e) => {
          form.manejarFaltantes(e);
          setError(e.message);
        },
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.listo) enviar();
      }}
    >
      <PerfilProveedorCard proveedor={proveedor} />
      <p className="text-xs text-slate-500">
        La invitación vence el {formatearFecha(venceEn)}.
      </p>

      {pendiente && (
        <Aviso tono="info">
          Ya le enviaste una solicitud a este proveedor. Al aceptar la invitación se resuelve.
        </Aviso>
      )}

      <SelectorSucursalEntrega
        value={form.sucursalId}
        onChange={form.setSucursalId}
        isDisabled={aceptar.isPending}
      />

      <SelectorProveedorLocal
        sugeridos={sugeridos}
        estado={form.local}
        onChange={form.setLocal}
        faltan={form.faltan}
        isDisabled={aceptar.isPending}
      />

      {error && <Aviso tono="error">{error}</Aviso>}

      <div className="flex justify-end">
        <Button
          type="submit"
          color="primary"
          isLoading={aceptar.isPending}
          isDisabled={!form.listo}
        >
          Aceptar
        </Button>
      </div>
    </form>
  );
}

export default function VincularInvitacion({ token }: { token: string }) {
  const invitacion = useInvitacion(token);
  // Tras aceptar, la invitación figura como usada: manda el resultado guardado
  const [resultado, setResultado] = useState<{
    estado: "APROBADO" | "PENDIENTE";
    nombre: string;
  } | null>(null);

  const contenedor = "mx-auto flex w-full max-w-xl flex-col gap-4";

  if (invitacion.isLoading) {
    return (
      <p className="py-10 text-center text-sm text-slate-500" role="status">
        Cargando la invitación…
      </p>
    );
  }

  if (resultado) {
    return (
      <div className={contenedor}>
        {resultado.estado === "APROBADO" ? (
          <Aviso tono="ok">¡Listo! Ya estás vinculado con {resultado.nombre}.</Aviso>
        ) : (
          <Aviso tono="espera">
            Tu proveedor tiene que confirmar la vinculación. Te avisamos cuando lo haga.
          </Aviso>
        )}
        <IrAMisProveedores />
      </div>
    );
  }

  if (invitacion.isError || !invitacion.data) {
    return (
      <div className={contenedor}>
        <Aviso tono="error">
          {invitacion.error?.message ?? "No se pudo cargar la invitación"}
        </Aviso>
      </div>
    );
  }

  const datos = invitacion.data;

  if (!datos.valida) {
    return (
      <div className={contenedor}>
        <Aviso tono="error">{datos.mensaje}</Aviso>
      </div>
    );
  }

  const nombre = nombreProveedor(datos.proveedor);

  if (datos.vinculo && ESTADOS_YA_VINCULADO.includes(datos.vinculo.estado)) {
    return (
      <div className={contenedor}>
        <PerfilProveedorCard proveedor={datos.proveedor} />
        <Aviso tono="info">Ya estás vinculado con este proveedor.</Aviso>
        <IrAMisProveedores />
      </div>
    );
  }

  return (
    <div className={contenedor}>
      <h2 className="text-xl font-extrabold text-slate-800">
        {nombre} te invita a comprarle por PuntoX
      </h2>
      <FormularioAceptar
        token={token}
        proveedor={datos.proveedor}
        venceEn={datos.venceEn}
        sugeridos={datos.proveedoresLocalesSugeridos}
        pendiente={datos.vinculo?.estado === "PENDIENTE"}
        onAceptada={(estado) => setResultado({ estado, nombre })}
      />
    </div>
  );
}
