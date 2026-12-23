"use client";

/**
 * Tarjeta "Recepción de la tienda" del detalle del pedido del proveedor (SPEC-PROV-009, D10, D11,
 * D14, D22): si la tienda confirmó que recibió la mercadería ("Recepción confirmada por la tienda el
 * 05/12" o "Sin confirmar") y el bloque "Diferencias informadas" con lo entregado, lo recibido, el
 * motivo y el comentario de cada renglón. Con la diferencia `INFORMADA`, "Aceptar con NC" (pide
 * `pedidos_b2b:set` y `ventas:set`) y "Rechazar" (pide `pedidos_b2b:set`); resuelta, cómo terminó.
 * Solo en un pedido de una tienda con PuntoX que está en reparto o ya se entregó.
 */
import { useState } from "react";
import { Button, Chip } from "@heroui/react";
import { AlertTriangle, CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import { AceptarDiferenciaModal } from "./AceptarDiferenciaModal";
import { RechazarDiferenciaModal } from "./RechazarDiferenciaModal";
import {
  TEXTO_MOTIVO_RECEPCION,
  formatearCantidad,
  formatearDiaMes,
  renglonesConDiferencia,
  tieneRecepcionDeLaTienda,
  type PedidoDetalle,
} from "./tipos";
import { usePermisoPedidos } from "./usePedidosProveedor";

/** Los renglones donde la tienda contó menos de lo entregado. */
function TablaDiferencias({ pedido }: { pedido: PedidoDetalle }) {
  const filas = renglonesConDiferencia(pedido.renglones);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm" data-testid="tabla-diferencias">
        <thead>
          <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            <th className="py-2 pr-3">Artículo</th>
            <th className="px-3 py-2 text-right">Entregado</th>
            <th className="px-3 py-2 text-right">Recibido</th>
            <th className="px-3 py-2">Motivo</th>
            <th className="py-2 pl-3">Comentario</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 align-top" data-testid={`diferencia-${r.id}`}>
              <td className="py-2 pr-3 font-semibold text-slate-800">{r.descripcion}</td>
              <td className="px-3 py-2 text-right text-slate-700">
                {formatearCantidad(r.cantidadEntregada ?? r.cantidadFacturada)}
              </td>
              <td className="bg-amber-50 px-3 py-2 text-right font-bold text-amber-700">
                {formatearCantidad(r.cantidadRecibida ?? 0)}
              </td>
              <td className="px-3 py-2 text-slate-700">
                {r.motivoRecepcion ? TEXTO_MOTIVO_RECEPCION[r.motivoRecepcion] : "—"}
              </td>
              <td className="py-2 pl-3 text-slate-600">{r.comentarioRecepcion?.trim() || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Devuelve `null` si el pedido no tiene recepción para mostrar (otro tipo de cliente, o todavía no salió). */
export function RecepcionDeLaTienda({ pedido }: { pedido: PedidoDetalle }) {
  const { puedeAceptarDiferencia, puedeRechazarDiferencia } = usePermisoPedidos();
  const [aceptando, setAceptando] = useState(false);
  const [rechazando, setRechazando] = useState(false);

  const recepcion = pedido.recepcion;
  if (!recepcion || !tieneRecepcionDeLaTienda(pedido)) return null;

  const estado = recepcion.estadoDiferencia;
  const modalPedido = {
    id: pedido.id,
    numeroTexto: pedido.numeroTexto,
    cliente: pedido.cliente.nombre,
    esDevolucion: pedido.venta?.tipo === "Presupuesto" || pedido.venta?.tipo === "Remito",
  };

  return (
    <section data-testid="recepcion-tienda" className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">Recepción de la tienda</h2>

      {recepcion.confirmada ? (
        <p
          data-testid="recepcion-confirmada"
          className="flex items-center gap-2 text-sm font-semibold text-slate-700"
        >
          <CheckCircle2 size={16} className="text-emerald-600" aria-hidden />
          Recepción confirmada por la tienda el {formatearDiaMes(recepcion.fecha)}
        </p>
      ) : (
        <p data-testid="recepcion-sin-confirmar" className="flex items-center gap-2 text-sm font-semibold text-slate-500">
          <Clock size={16} aria-hidden />
          Sin confirmar
        </p>
      )}

      {recepcion.confirmada && estado === null && (
        <p data-testid="recepcion-sin-diferencias" className="mt-1 text-sm text-slate-500">
          La tienda no informó diferencias.
        </p>
      )}

      {estado !== null && (
        <div data-testid="diferencias-informadas" className="mt-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">Diferencias informadas</h3>
            {estado === "INFORMADA" && (
              <Chip size="sm" variant="flat" color="warning">
                Esperando tu respuesta
              </Chip>
            )}
            {estado === "ACEPTADA" && (
              <Chip size="sm" variant="flat" color="success">
                Aceptada
              </Chip>
            )}
            {estado === "RECHAZADA" && (
              <Chip size="sm" variant="flat" color="danger">
                Rechazada
              </Chip>
            )}
          </div>

          <TablaDiferencias pedido={pedido} />

          {estado === "INFORMADA" && (
            <div className="flex flex-col gap-3">
              <p
                role="status"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
              >
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
                La tienda recibió menos de lo que entregaste. Aceptala con una nota de crédito o rechazala con un
                comentario.
              </p>
              {(puedeAceptarDiferencia || puedeRechazarDiferencia) && (
                <div className="flex flex-wrap items-center gap-2">
                  {puedeAceptarDiferencia && (
                    <Button
                      className="bg-linear-to-r from-[#0066ff] to-[#0050cb] font-bold text-white"
                      data-testid="aceptar-diferencia"
                      startContent={<FileText size={16} aria-hidden />}
                      onPress={() => setAceptando(true)}
                    >
                      Aceptar con NC
                    </Button>
                  )}
                  {puedeRechazarDiferencia && (
                    <Button
                      color="danger"
                      variant="flat"
                      data-testid="rechazar-diferencia"
                      startContent={<XCircle size={16} aria-hidden />}
                      onPress={() => setRechazando(true)}
                    >
                      Rechazar
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {estado === "ACEPTADA" && (
            <p
              data-testid="diferencia-aceptada"
              className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
            >
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden />
              {recepcion.notaCreditoDiferenciaId !== null
                ? recepcion.notaCreditoDiferenciaNumero
                  ? `Aceptada con NC ${recepcion.notaCreditoDiferenciaNumero}. La tienda la registra en su cuenta.`
                  : "Aceptada con nota de crédito. La tienda la registra en su cuenta."
                : "Aceptada: la NC está por emitir en la caja del depósito."}
            </p>
          )}

          {estado === "RECHAZADA" && (
            <div
              data-testid="diferencia-rechazada"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"
            >
              <p className="font-bold">Rechazaste la diferencia</p>
              {recepcion.comentarioRechazo && <p className="mt-0.5">{recepcion.comentarioRechazo}</p>}
            </div>
          )}
        </div>
      )}

      <AceptarDiferenciaModal pedido={aceptando ? modalPedido : null} onClose={() => setAceptando(false)} />
      <RechazarDiferenciaModal pedido={rechazando ? modalPedido : null} onClose={() => setRechazando(false)} />
    </section>
  );
}
