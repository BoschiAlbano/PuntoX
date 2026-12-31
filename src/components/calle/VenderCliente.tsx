"use client";

/** Paso 1 de "Vender": a quién (SPEC-CALLE-004 D4). Busca en todos los clientes del comercio. */
import { useState } from "react";
import { Button, Input } from "@heroui/react";
import { ChevronRight, Search, UserPlus } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import type { ClienteParaVender } from "@/lib/calle/autoventa";
import { formatearPesos } from "@/lib/pedidos/numero";
import { BOTON, EstadoCalle, Marca, TARJETA, VerMas } from "./Piezas";
import { useClientesParaVender } from "./useVender";

export function MarcasCliente({ cliente: c }: { cliente: ClienteParaVender }) {
  const { contado, ctaCte } = c.condiciones;
  const pago = !contado && !ctaCte ? "No se le puede vender" : !ctaCte ? "Solo al contado" : null;
  if (!pago && c.vencido <= 0) return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {c.vencido > 0 && <Marca color="bg-rose-100 text-rose-800">Debe {formatearPesos(c.vencido)} vencidos</Marca>}
      {pago && <Marca color="bg-amber-100 text-amber-900">{pago}</Marca>}
    </span>
  );
}

export function VenderCliente({
  onElegir,
  onNuevo,
}: {
  onElegir: (c: ClienteParaVender) => void;
  onNuevo: () => void;
}) {
  const [texto, setTexto] = useState("");
  const q = useDebounce(texto.trim(), 350);
  const { consulta, filas, total } = useClientesParaVender(q);
  return (
    <>
      <Input
        size="lg"
        type="search"
        aria-label="Buscar cliente"
        placeholder="Nombre, CUIT o teléfono"
        value={texto}
        onValueChange={setTexto}
        isClearable
        maxLength={100}
        startContent={<Search size={18} className="text-slate-500" aria-hidden />}
      />
      <Button variant="flat" className={BOTON} startContent={<UserPlus size={18} aria-hidden />} onPress={onNuevo}>
        Cliente nuevo
      </Button>
      {q !== "" && (
        <EstadoCalle consulta={consulta}>
          {total === 0 ? (
            <p className="py-6 text-center text-slate-600">Ningún cliente coincide</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Clientes">
              {filas.map((c) => {
                const lugar = [c.direccion, c.localidad].filter(Boolean).join(", ");
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onElegir(c)}
                      className={`${TARJETA} flex w-full items-center gap-3 text-left active:bg-slate-50`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold wrap-anywhere text-slate-900">{c.nombre}</span>
                        {lugar && <span className="block text-sm wrap-anywhere text-slate-600">{lugar}</span>}
                        <MarcasCliente cliente={c} />
                      </span>
                      <ChevronRight size={20} className="shrink-0 text-slate-400" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <VerMas consulta={consulta} />
        </EstadoCalle>
      )}
    </>
  );
}
