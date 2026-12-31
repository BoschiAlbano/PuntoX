"use client";

/**
 * Preventa › Cargas (SPEC-CALLE-002 D16, D17): qué mercadería tiene cada preventista en la calle, la
 * salida, la vuelta y lo que se entregó de cada carga.
 */
import { useState } from "react";
import { Button, Chip, Pagination } from "@heroui/react";
import { Plus } from "lucide-react";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { useCurrency } from "@/hooks/useCurrency";
import { textoCantidad } from "@/lib/stock/cantidad";
import { formatCurrency } from "@/lib/utils/formatCurrency";
import { BOTON_PRINCIPAL, EstadoConsulta, SelectorOpcion } from "./Campos";
import { EntregasDeLaCarga } from "./EntregasDeLaCarga";
import { SalidaCargaModal } from "./SalidaCargaModal";
import { useCargas, type Carga, type EstadoCarga } from "./useCargasPreventista";
import { usePermisoPreventa, usePreventistas } from "./usePreventa";
import { VueltaCargaModal } from "./VueltaCargaModal";

const FILTROS: { estado: EstadoCarga | null; texto: string; vacio: string }[] = [
  { estado: "ABIERTA", texto: "En la calle", vacio: "Nadie tiene mercadería en la calle." },
  { estado: "CERRADA", texto: "Cerradas", vacio: "Todavía no volvió ninguna carga." },
  { estado: null, texto: "Todas", vacio: "Todavía no salió ninguna carga." },
];

function Renglones({ carga }: { carga: Carga }) {
  const cerrada = carga.estado === "CERRADA";
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-xs text-slate-500">
            <th className="py-2 pr-3 font-medium">Artículo</th>
            <th className="px-1.5 py-2 sm:px-3 text-right font-medium">Salió</th>
            <th className="px-1.5 py-2 sm:px-3 text-right font-medium">Entregó</th>
            <th className="px-1.5 py-2 sm:px-3 text-right font-medium">{cerrada ? "Volvió" : "Le queda"}</th>
            {cerrada && <th className="py-2 pl-1.5 sm:pl-3 text-right font-medium">Faltó</th>}
          </tr>
        </thead>
        <tbody>
          {carga.renglones.map((r) => (
            <tr key={r.articuloId} className="border-b border-slate-50 text-right tabular-nums text-slate-700">
              <td className="py-2 pr-1.5 text-left wrap-anywhere sm:pr-3 font-semibold text-slate-800">{r.descripcion}</td>
              <td className="px-1.5 py-2 sm:px-3">{textoCantidad(r.salio)}</td>
              <td className="px-1.5 py-2 sm:px-3">{textoCantidad(r.entregado)}</td>
              <td className="px-1.5 py-2 sm:px-3 font-bold">{textoCantidad(cerrada ? (r.vuelta ?? 0) : r.queda)}</td>
              {cerrada && (
                <td className={`py-2 pl-1.5 sm:pl-3 ${r.faltante > 0 ? "font-bold text-rose-600" : ""}`}>
                  {textoCantidad(r.faltante)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TarjetaCarga({
  carga,
  puedeEscribir,
  onSumar,
  onVuelta,
}: {
  carga: Carga;
  puedeEscribir: boolean;
  onSumar: () => void;
  onVuelta: () => void;
}) {
  const moneda = useCurrency();
  const [verEntregas, setVerEntregas] = useState(false);
  const abierta = carga.estado === "ABIERTA";
  return (
    <li className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 font-bold text-slate-800">
            {carga.preventista.nombre}
            <Chip size="sm" variant="flat" color={abierta ? "primary" : "default"}>
              {abierta ? "En la calle" : "Cerrada"}
            </Chip>
          </h2>
          <p className="text-xs text-slate-500">
            Carga N.º {carga.numero} · Salió el {formatearFechaHora(carga.fechaSalida)}
            {carga.fechaVuelta && ` · Volvió el ${formatearFechaHora(carga.fechaVuelta)}`}
          </p>
        </div>
        {abierta && puedeEscribir && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="flat" onPress={onSumar}>
              Sumar mercadería
            </Button>
            <Button size="sm" className={BOTON_PRINCIPAL} onPress={onVuelta}>
              Registrar la vuelta
            </Button>
          </div>
        )}
      </div>
      <Renglones carga={carga} />
      {carga.costoFaltantes > 0 && (
        <p className="mt-2 text-sm font-bold text-rose-600">
          Faltantes al costo: {formatCurrency(carga.costoFaltantes, moneda)}
        </p>
      )}
      {carga.observacion && <p className="mt-2 break-words text-sm text-slate-600">{carga.observacion}</p>}
      {carga.entregas > 0 ? (
        <Button
          size="sm"
          variant="light"
          className="mt-2 font-bold text-[#0066FF]"
          aria-expanded={verEntregas}
          onPress={() => setVerEntregas((v) => !v)}
        >
          {verEntregas ? "Ocultar" : "Ver"} {carga.entregas === 1 ? "la entrega" : `las ${carga.entregas} entregas`}
        </Button>
      ) : (
        <p className="mt-2 text-xs text-slate-500">Sin entregas.</p>
      )}
      {verEntregas && carga.entregas > 0 && <EntregasDeLaCarga id={carga.id} puedeEscribir={puedeEscribir} />}
    </li>
  );
}

export function CargasPreventistas() {
  const { puedeEscribir } = usePermisoPreventa();
  const { data: preventistas } = usePreventistas();
  const [filtro, setFiltro] = useState(FILTROS[0]);
  const [preventistaId, setPreventistaId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [salida, setSalida] = useState<{ preventista: Carga["preventista"] | null } | null>(null);
  const [vuelta, setVuelta] = useState<Carga | null>(null);
  const consulta = useCargas({ estado: filtro.estado, preventistaId, page });
  const cargas = consulta.data?.data ?? [];
  const paginas = consulta.data?.pagination.totalPages ?? 1;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Estado" className="flex flex-wrap gap-2">
          {FILTROS.map((f) => (
            <Button
              key={f.texto}
              size="sm"
              variant={filtro === f ? "solid" : "bordered"}
              color={filtro === f ? "primary" : "default"}
              aria-pressed={filtro === f}
              onPress={() => {
                setFiltro(f);
                setPage(1);
              }}
            >
              {f.texto}
            </Button>
          ))}
        </div>
        <SelectorOpcion
          size="sm"
          label="Quién la lleva"
          vacio="Todos"
          opciones={[...(preventistas?.data ?? []), ...(preventistas?.vendedores ?? [])]}
          valor={preventistaId}
          onChange={(id) => {
            setPreventistaId(id);
            setPage(1);
          }}
          className="w-full sm:w-56"
        />
        {puedeEscribir && (
          <Button
            className={`${BOTON_PRINCIPAL} sm:ml-auto`}
            startContent={<Plus size={16} aria-hidden />}
            onPress={() => setSalida({ preventista: null })}
          >
            Registrar una salida
          </Button>
        )}
      </div>
      <EstadoConsulta consulta={consulta}>
        {cargas.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            {filtro.vacio}
          </p>
        ) : (
          <ul className="grid items-start gap-3 xl:grid-cols-2">
            {cargas.map((c) => (
              <TarjetaCarga
                key={c.id}
                carga={c}
                puedeEscribir={puedeEscribir}
                onSumar={() => setSalida({ preventista: c.preventista })}
                onVuelta={() => setVuelta(c)}
              />
            ))}
          </ul>
        )}
        {paginas > 1 && (
          <Pagination
            className="self-center"
            total={paginas}
            page={page}
            onChange={setPage}
            showControls
            aria-label="Páginas de cargas"
          />
        )}
      </EstadoConsulta>
      {salida && <SalidaCargaModal preventista={salida.preventista} onClose={() => setSalida(null)} />}
      {vuelta && <VueltaCargaModal carga={vuelta} onClose={() => setVuelta(null)} />}
    </div>
  );
}
