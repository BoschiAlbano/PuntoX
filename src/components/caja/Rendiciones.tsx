"use client";

/** Rendiciones de la calle en la caja del depósito (SPEC-CALLE-003 D12, §5.4). */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, Pagination } from "@heroui/react";
import { HandCoins, History, Inbox } from "lucide-react";
import CrudPageTabs from "@/components/shared/CrudPageTabs";
import { EstadoConsulta } from "@/components/portal-proveedor/preventa/Campos";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { formatearPesos } from "@/lib/pedidos/numero";
import { RecibirRendicion } from "./RecibirRendicion";
import { SIN_RECIBIR, useRendiciones, type CajaDeRendiciones, type Rendicion } from "./useRendiciones";

/** Quién las recibe, si no es esta persona. */
function QuienRecibe({ caja }: { caja: CajaDeRendiciones }) {
  if (caja.puedeRecibir) return null;
  return (
    <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      {!caja.abierta ? (
        <>
          Abrí la caja para recibir rendiciones.{" "}
          <Link href="/caja" className="font-bold text-[#0066FF] hover:underline">
            Ir a Caja
          </Link>
        </>
      ) : caja.responsable ? (
        `Las recibe ${caja.responsable}, que tiene la caja abierta.`
      ) : (
        "Las recibe quien tenga su propia caja abierta en esta sucursal."
      )}
    </p>
  );
}

function Fila({ r, puedeRecibir, onAbrir }: { r: Rendicion; puedeRecibir: boolean; onAbrir: () => void }) {
  const recibida = r.estado === "RECIBIDA";
  const { cobrado, gastado, efectivo } = r.esperado;
  const datos: [string, string][] = [
    ["Efectivo a entregar", formatearPesos(efectivo)],
    ...(r.efectivoDeclarado !== null
      ? [["Dice que trae", formatearPesos(r.efectivoDeclarado)] as [string, string]]
      : []),
    ["Cheques", formatearPesos(cobrado.cheque)],
    ["Transferencias", formatearPesos(cobrado.transferencia)],
    ["Gastos", formatearPesos(gastado)],
    ...(recibida ? [["Diferencia", formatearPesos(r.diferencia ?? 0)] as [string, string]] : []),
  ];
  const texto = puedeRecibir && !recibida ? "Recibir" : "Ver";
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold wrap-anywhere text-slate-800">{r.persona}</h2>
          <span className="text-sm text-slate-500">N.º {r.numero}</span>
          <Chip
            size="sm"
            variant="flat"
            color={recibida ? "success" : r.estado === "ENTREGADA" ? "primary" : "warning"}
          >
            {recibida ? "Recibida" : r.estado === "ENTREGADA" ? "Entregada" : "En la calle"}
          </Chip>
        </div>
        <p className="text-xs text-slate-500">
          {recibida && r.fechaRecepcion
            ? `La recibió ${r.recibio ?? "la caja"} el ${formatearFechaHora(r.fechaRecepcion)}`
            : r.fechaEntrega
              ? `La entregó el ${formatearFechaHora(r.fechaEntrega)}`
              : `Abierta desde el ${formatearFechaHora(r.desde)}`}
        </p>
        <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          {datos.map(([etiqueta, valor]) => (
            <div key={etiqueta}>
              <dt className="text-xs text-slate-500">{etiqueta}</dt>
              <dd className="text-sm font-bold text-slate-800">{valor}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Button
        color={texto === "Recibir" ? "primary" : "default"}
        variant={texto === "Recibir" && r.estado === "ENTREGADA" ? "solid" : "flat"}
        className="font-bold"
        aria-label={`${texto} la rendición de ${r.persona}`}
        onPress={onAbrir}
      >
        {texto}
      </Button>
    </li>
  );
}

function Lista({ estado, vacio }: { estado: string; vacio: string }) {
  const [pagina, setPagina] = useState(1);
  const [abierta, setAbierta] = useState<number | null>(null);
  const consulta = useRendiciones(estado, pagina);
  const datos = consulta.data;
  // Primero las que ya trajeron
  const filas = [...(datos?.data ?? [])].sort(
    (a, b) => Number(b.estado === "ENTREGADA") - Number(a.estado === "ENTREGADA"),
  );
  const elegida = filas.find((r) => r.id === abierta);
  return (
    <EstadoConsulta consulta={consulta}>
      {datos && (
        <div className="flex flex-col gap-3">
          {estado === SIN_RECIBIR && <QuienRecibe caja={datos.caja} />}
          {filas.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              {vacio}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {filas.map((r) => (
                <Fila
                  key={r.id}
                  r={r}
                  puedeRecibir={datos.caja.puedeRecibir}
                  onAbrir={() => setAbierta(r.id)}
                />
              ))}
            </ul>
          )}
          {datos.pagination.totalPages > 1 && (
            <Pagination
              className="self-center"
              page={pagina}
              total={datos.pagination.totalPages}
              onChange={setPagina}
            />
          )}
          {elegida && (
            <RecibirRendicion
              key={elegida.id}
              rendicion={elegida}
              puedeRecibir={datos.caja.puedeRecibir}
              onClose={() => setAbierta(null)}
            />
          )}
        </div>
      )}
    </EstadoConsulta>
  );
}

export function Rendiciones() {
  const comunes = { headerTitle: "Rendiciones", headerIcon: <HandCoins size={22} aria-hidden /> };
  return (
    <CrudPageTabs
      ariaLabel="Rendiciones"
      tabs={[
        {
          ...comunes,
          key: "por-recibir",
          title: "Por recibir",
          icon: <Inbox size={18} aria-hidden />,
          headerDescription:
            "La plata que cobraron los repartidores y los preventistas. Entra en la caja cuando la recibís.",
          children: <Lista estado={SIN_RECIBIR} vacio="No hay rendiciones por recibir." />,
        },
        {
          ...comunes,
          key: "recibidas",
          title: "Recibidas",
          icon: <History size={18} aria-hidden />,
          headerDescription: "Las que ya entraron en una caja, con su diferencia.",
          children: <Lista estado="RECIBIDA" vacio="Todavía no se recibió ninguna." />,
        },
      ]}
    />
  );
}
