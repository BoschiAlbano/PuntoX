"use client";

/**
 * Detalle de una transferencia (SPEC-STOCK-001, D2, D3, D8, D12, §5.4). El borrador se edita acá
 * mismo; "Recibir" sale solo con el destino activo y "Anular" solo con el origen.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, addToast } from "@heroui/react";
import { ArrowLeft, Ban, FileText, PackageCheck } from "lucide-react";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { RecibirTransferencia } from "./RecibirTransferencia";
import { TransferenciaForm } from "./TransferenciaForm";
import { COLOR_ESTADO, TEXTO_ESTADO, conUnidad, textoArticulos, type Transferencia } from "./tipos";
import {
  RUTA_TRANSFERENCIAS,
  URL_TRANSFERENCIAS,
  useAccionTransferencia,
  useSesionTransferencias,
  useTransferencia,
} from "./useTransferencias";

export function VolverATransferencias() {
  return (
    <Link
      href={RUTA_TRANSFERENCIAS}
      className="inline-flex w-fit items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline"
    >
      <ArrowLeft size={16} aria-hidden /> Volver a transferencias
    </Link>
  );
}

function Pasos({ t }: { t: Transferencia }) {
  const pasos = [
    { texto: "Armada", paso: t.creacion },
    { texto: "Enviada", paso: t.envio },
    { texto: "Recibida", paso: t.recepcion },
    { texto: "Anulada", paso: t.anulacion },
  ];
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {pasos.map(
        ({ texto, paso }) =>
          paso && (
            <div key={texto}>
              <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{texto}</dt>
              <dd className="mt-0.5 text-sm font-medium text-slate-700">
                {paso.usuario ?? "—"}
                <span className="block text-xs font-normal text-slate-500">{formatearFechaHora(paso.fecha)}</span>
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

function Renglones({ t }: { t: Transferencia }) {
  const recibida = t.estado === "RECIBIDA";
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5">
      <table className="w-full min-w-[420px] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            <th className="py-2 pr-3">Artículo</th>
            <th className="px-3 py-2 text-right">{t.envio ? "Enviada" : "Cantidad"}</th>
            {recibida && <th className="px-3 py-2 text-right">Recibida</th>}
            {recibida && <th className="py-2 pl-3 text-right">Diferencia</th>}
          </tr>
        </thead>
        <tbody>
          {t.renglones.map((r) => (
            <tr
              key={r.articuloId}
              data-testid={`renglon-${r.articuloId}`}
              className={`border-b border-slate-50 ${r.diferencia ? "bg-amber-50" : ""}`}
            >
              <td className="py-2 pr-3">
                <span className="font-semibold text-slate-800">{r.descripcion}</span>
                <span className="block text-[11px] text-slate-400">Cód. {r.codigo}</span>
              </td>
              <td className="px-3 py-2 text-right text-slate-700">{conUnidad(r.enviada, r.tipoVenta)}</td>
              {recibida && (
                <td className="px-3 py-2 text-right text-slate-700">{conUnidad(r.recibida ?? 0, r.tipoVenta)}</td>
              )}
              {recibida && (
                <td className="py-2 pl-3 text-right font-semibold text-amber-800">
                  {r.diferencia ? `Falta ${conUnidad(r.diferencia, r.tipoVenta)}` : "—"}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TransferenciaDetalle({ id }: { id: number }) {
  const { data: t, isError, error, refetch } = useTransferencia(id);
  const { sucursalId, puedeEscribir } = useSesionTransferencias();
  const accion = useAccionTransferencia();
  const [recibiendo, setRecibiendo] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [errorAnular, setErrorAnular] = useState<string | null>(null);

  if (!t) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-8 sm:px-6">
        <VolverATransferencias />
        {isError ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-red-600" role="alert">
              {error instanceof Error ? error.message : "No se pudo cargar la transferencia"}
            </p>
            <Button size="sm" variant="flat" onPress={() => refetch()}>
              Reintentar
            </Button>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-slate-500" role="status">
            Cargando la transferencia…
          </p>
        )}
      </div>
    );
  }

  const enOrigen = t.origen.id === sucursalId;
  const enDestino = t.destino.id === sucursalId;
  const borrador = t.estado === "BORRADOR";
  const enviada = t.estado === "ENVIADA";
  const editable = borrador && puedeEscribir && enOrigen;
  const puedeRecibir = enviada && puedeEscribir && enDestino;
  const puedeAnular = (borrador || enviada) && puedeEscribir && enOrigen;
  const marca = t.conDiferencias
    ? "Con diferencias"
    : t.diasPendiente !== null
      ? `Pendiente hace ${t.diasPendiente} días`
      : null;

  const anular = async () => {
    setErrorAnular(null);
    try {
      await accion.mutateAsync({ id: t.id, accion: "ANULAR" });
      addToast({ title: `Transferencia N.º ${t.numero} anulada`, color: "success" });
      setAnulando(false);
    } catch (e) {
      setErrorAnular(e instanceof Error ? e.message : "No se pudo anular la transferencia");
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-8 sm:px-6">
      <VolverATransferencias />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Transferencia N.º {t.numero}</h1>
            <Chip size="sm" variant="flat" color={COLOR_ESTADO[t.estado]}>
              {TEXTO_ESTADO[t.estado]}
            </Chip>
            {marca && (
              <Chip size="sm" variant="flat" color="warning">
                {marca}
              </Chip>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            De {t.origen.nombre} a {t.destino.nombre} · {textoArticulos(t.renglones.length)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(enviada || t.estado === "RECIBIDA") && (
            <a
              href={`${URL_TRANSFERENCIAS}/${t.id}/imprimir`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
            >
              <FileText size={16} aria-hidden /> Imprimir
            </a>
          )}
          {puedeAnular && (
            <Button
              variant="flat"
              color="danger"
              startContent={<Ban size={16} aria-hidden />}
              onPress={() => setAnulando(true)}
            >
              Anular
            </Button>
          )}
          {puedeRecibir && !recibiendo && (
            <Button
              color="primary"
              className="font-bold"
              startContent={<PackageCheck size={16} aria-hidden />}
              onPress={() => setRecibiendo(true)}
            >
              Recibir
            </Button>
          )}
        </div>
      </header>

      {enviada && puedeEscribir && !enDestino && (
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Para recibirla hay que tener activa la sucursal {t.destino.nombre}.
        </p>
      )}

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <Pasos t={t} />
        {!editable && t.observacion && (
          <p className="text-sm text-slate-600">
            <span className="font-bold">Observación:</span> {t.observacion}
          </p>
        )}
        {t.observacionRecepcion && (
          <p className="text-sm text-slate-600">
            <span className="font-bold">Al recibir:</span> {t.observacionRecepcion}
          </p>
        )}
      </section>

      {editable ? (
        <TransferenciaForm key={t.id} borrador={t} />
      ) : puedeRecibir && recibiendo ? (
        <RecibirTransferencia transferencia={t} onCancelar={() => setRecibiendo(false)} />
      ) : (
        <Renglones t={t} />
      )}

      <ConfirmarAccionModal
        isOpen={anulando}
        titulo="Anular la transferencia"
        descripcion={
          enviada
            ? `Las cantidades enviadas vuelven al stock de ${t.origen.nombre} y ${t.destino.nombre} ya no la puede recibir.`
            : "El borrador se anula. El stock no cambia."
        }
        textoConfirmar="Anular"
        isLoading={accion.isPending}
        error={errorAnular}
        onConfirmar={anular}
        onClose={() => {
          setAnulando(false);
          setErrorAnular(null);
        }}
      />
    </div>
  );
}
