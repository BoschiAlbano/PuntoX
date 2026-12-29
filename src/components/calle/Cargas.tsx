"use client";

/** Las cargas del repartidor: qué subir al vehículo y las paradas en orden (SPEC-CALLE-003 D5). */
import { useState } from "react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { useMutation } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { ConfirmarAccionModal } from "@/components/portal-proveedor/entregas/ConfirmarAccionModal";
import {
  formatearDia,
  plural,
  TEXTO_ESTADO_CARGA,
  TEXTO_RESULTADO,
  textoCobrar,
  type ResultadoParada,
} from "@/components/portal-proveedor/entregas/tipos";
import { formatearCantidad } from "@/components/portal-proveedor/pedidos/tipos";
import {
  pedirCalle,
  useMiCarga,
  useMisCargas,
  usePermisoCalle,
  useRefrescarCalle,
  type Carga,
  type FilaCarga,
} from "./api";
import { Encabezado, EstadoCalle, LINK_BOTON, Marca, PRINCIPAL, TARJETA } from "./Piezas";

export const COLOR_PARADA: Record<ResultadoParada, string> = {
  PENDIENTE: "bg-slate-100 text-slate-700",
  ENTREGADO: "bg-emerald-100 text-emerald-800",
  ENTREGADO_PARCIAL: "bg-amber-100 text-amber-900",
  NO_ENTREGADO: "bg-rose-100 text-rose-800",
};

function Salida({ carga }: { carga: Carga["carga"] }) {
  const [confirmando, setConfirmando] = useState(false);
  const refrescar = useRefrescarCalle();
  const salir = useMutation({
    networkMode: "always",
    mutationFn: () => pedirCalle(`cargas/${carga.id}`, { metodo: "PATCH", cuerpo: { accion: "SALIR" } }),
    onSuccess: () => setConfirmando(false),
    // También si falla: puede que la oficina ya la haya marcado
    onSettled: () => refrescar(),
  });
  return (
    <>
      <Button className={PRINCIPAL} onPress={() => setConfirmando(true)}>
        Salí
      </Button>
      <ConfirmarAccionModal
        isOpen={confirmando}
        titulo="¿Salís con esta carga?"
        descripcion="Desde ahora podés marcar las entregas. La oficina ya no le puede sumar ni quitar pedidos."
        textoConfirmar="Sí, salí"
        isLoading={salir.isPending}
        error={salir.error?.message}
        onConfirmar={() => salir.mutate()}
        onClose={() => setConfirmando(false)}
      />
    </>
  );
}

function Hoja({ id }: { id: number }) {
  const consulta = useMiCarga(id);
  const { puedeRepartir } = usePermisoCalle();
  const hoja = consulta.data;
  if (!hoja) return <EstadoCalle consulta={consulta}>{null}</EstadoCalle>;
  const { carga, paradas, totalPorArticulo } = hoja;
  const marcadas = paradas.filter((p) => p.resultado !== "PENDIENTE").length;
  return (
    <>
      <section className={TARJETA} aria-label={`Carga N.º ${carga.numero}`}>
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold text-slate-900">
          Carga N.º {carga.numero}
          <Marca color="bg-blue-100 text-blue-800">{TEXTO_ESTADO_CARGA[carga.estado]}</Marca>
        </h2>
        <p className="text-sm wrap-anywhere text-slate-600">
          {[carga.zona?.nombre, carga.vehiculo, carga.deposito.nombre].filter(Boolean).join(" · ")}
        </p>
        {carga.observaciones && (
          <p className="mt-1 text-sm whitespace-pre-line wrap-anywhere text-slate-700">{carga.observaciones}</p>
        )}
        <p className="mt-1 font-semibold text-slate-900">
          {marcadas} de {plural(paradas.length, "parada", "paradas")}
        </p>
      </section>
      <details className={TARJETA} open={carga.estado === "ARMADO"}>
        <summary className="flex min-h-11 cursor-pointer items-center font-bold text-slate-900">
          Total para cargar ({plural(totalPorArticulo.length, "artículo", "artículos")})
        </summary>
        <ul className="divide-y divide-slate-100">
          {totalPorArticulo.map((a) => (
            <li key={a.articuloId} className="flex justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 wrap-anywhere text-slate-700">
                {a.descripcion}
                {a.ubicacion && <span className="block text-slate-600">{a.ubicacion}</span>}
              </span>
              <span className="shrink-0 font-bold text-slate-900">
                {formatearCantidad(a.cantidad)} {a.unidad.toLowerCase()}
              </span>
            </li>
          ))}
        </ul>
      </details>
      {carga.estado === "ARMADO" && puedeRepartir && <Salida carga={carga} />}
      <ol className="flex flex-col gap-2" aria-label="Paradas">
        {paradas.map((p) => (
          <li key={p.paradaId}>
            <Link
              href={`/calle/paradas/${p.paradaId}`}
              className={`${TARJETA} flex items-center gap-3 active:bg-slate-50`}
            >
              <span className="w-6 shrink-0 text-center text-sm font-bold text-slate-500">{p.orden}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold wrap-anywhere text-slate-900">{p.cliente.nombre}</span>
                <span className="block text-sm wrap-anywhere text-slate-600">
                  {[p.direccion, p.localidad].filter(Boolean).join(", ")}
                </span>
                {p.horarioAtencion && (
                  <span className="block text-sm wrap-anywhere text-slate-600">{p.horarioAtencion}</span>
                )}
                <span className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                  <Marca color={COLOR_PARADA[p.resultado]}>{TEXTO_RESULTADO[p.resultado]}</Marca>
                  {p.resultado === "PENDIENTE" && (
                    <span className="font-semibold text-slate-800">{textoCobrar(p)}</span>
                  )}
                </span>
              </span>
              <ChevronRight size={20} className="shrink-0 text-slate-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
      {carga.estado !== "ARMADO" && (
        <Link href="/calle/rendicion" className={`${LINK_BOTON} bg-slate-100 text-slate-800`}>
          Ver mi rendición
        </Link>
      )}
    </>
  );
}

const etiqueta = (c: FilaCarga) =>
  `N.º ${c.numero} · ${c.estado === "CERRADO" ? "Cerrada" : plural(c.pendientes, "pendiente", "pendientes")}`;

export function Cargas({ elegida }: { elegida: number | null }) {
  const consulta = useMisCargas();
  const cargas = consulta.data?.data ?? [];
  const actual =
    cargas.find((c) => c.id === elegida) ??
    cargas.find((c) => c.estado === "EN_CURSO") ??
    cargas.find((c) => c.estado === "ARMADO") ??
    cargas[0];
  return (
    <>
      <Encabezado titulo="Mis cargas" detalle={actual?.fecha && formatearDia(actual.fecha)} />
      <EstadoCalle consulta={consulta}>
        {!actual ? (
          <div className={`${TARJETA} text-center`}>
            <h2 className="font-bold text-slate-900">No tenés cargas</h2>
            <p className="mt-1 text-slate-600">Cuando la oficina te asigne una, aparece acá.</p>
          </div>
        ) : (
          <>
            {cargas.length > 1 && (
              <nav aria-label="Elegir la carga" className="flex flex-wrap gap-2">
                {cargas.map((c) => (
                  <Link
                    key={c.id}
                    replace
                    href={`/calle/cargas?carga=${c.id}`}
                    aria-current={c.id === actual.id ? "true" : undefined}
                    className={`${LINK_BOTON} flex-1 basis-36 border-2 ${
                      c.id === actual.id ? "border-[#0066FF] bg-blue-50 text-[#0050cb]" : "border-slate-200 bg-white text-slate-800"
                    }`}
                  >
                    {etiqueta(c)}
                  </Link>
                ))}
              </nav>
            )}
            <Hoja key={actual.id} id={actual.id} />
          </>
        )}
      </EstadoCalle>
    </>
  );
}
