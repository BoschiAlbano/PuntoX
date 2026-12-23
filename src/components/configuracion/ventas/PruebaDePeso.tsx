"use client";

import { useState } from "react";
import { Button, Input } from "@heroui/react";
import { CheckCircle2, FlaskConical } from "lucide-react";
import type { EstadoConexion } from "@/lib/balanza/conexion";
import { textoKilos } from "@/lib/balanza/lectores";
import { leerCantidad } from "@/lib/ventas/cantidadPos";

interface PruebaDePesoProps {
  /** La lectura del momento en que se presiona el botón. */
  leer: () => EstadoConexion | null;
  onAprobada: () => void;
}

const PASOS = [
  "Vaciá la balanza y presioná “Comprobar vacía”.",
  "Apoyá un producto, escribí el peso que muestra la balanza y compará.",
  "Apoyá otro producto, de distinto peso, y repetí.",
];
const kilos = (gramos: number) => `${textoKilos(gramos)} kg`;

/** Prueba de peso obligatoria (SPEC-VENT-002 §7.4). Cambiar un dato la vuelve a empezar. */
export function PruebaDePeso({ leer, onAprobada }: PruebaDePesoProps) {
  const [paso, setPaso] = useState(0);
  const [escrito, setEscrito] = useState("");
  const [primero, setPrimero] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** El peso estable y reciente, o por qué no hay. */
  const pesoActual = (): number | string => {
    const actual = leer();
    const l = actual?.lectura;
    if (actual?.estado !== "leyendo" || !l || Date.now() - l.en >= 1000) {
      return "La balanza no está mandando el peso.";
    }
    if (l.tipo === "tara") return "Quitá la tara de la balanza para hacer la prueba.";
    if (l.tipo === "negativo") return "La balanza marca menos de cero: ponela en cero.";
    if (l.gramos === null || !l.estable) return "Esperá a que el peso quede quieto.";
    return l.gramos;
  };

  const comprobar = () => {
    const leido = pesoActual();
    if (typeof leido === "string") return setError(leido);

    if (paso === 0) {
      if (leido !== 0) {
        return setError(`Con la balanza vacía se leyó ${kilos(leido)} y tiene que ser 0.`);
      }
    } else {
      const cantidad = leerCantidad(escrito, "PESO");
      if (cantidad.tipo !== "cantidad") {
        return setError(cantidad.tipo === "error" ? cantidad.mensaje : "Escribí el peso en kilos.");
      }
      const esperado = Math.round(cantidad.valor * 1000);
      if (esperado !== leido) {
        return setError(
          `No coincide: escribiste ${kilos(esperado)} y se leyó ${kilos(leido)}. Revisá los datos de la balanza.`,
        );
      }
      if (paso === 1) setPrimero(leido);
      else if (leido === primero) {
        return setError("Es el mismo peso que el anterior: apoyá otro producto.");
      } else {
        setError(null);
        onAprobada();
        return;
      }
    }
    setError(null);
    setEscrito("");
    setPaso(paso + 1);
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4 space-y-3">
      <p className="flex items-center gap-2 text-sm font-bold text-slate-700">
        <FlaskConical size={15} className="text-[#0050cb]" />
        Prueba de peso
      </p>
      <p className="text-xs text-slate-500">
        Hace falta para usar la balanza en las ventas: un decimal mal leído cobraría 10 veces más o
        menos.
      </p>
      <ol className="space-y-1.5 text-xs">
        {PASOS.map((texto, i) => (
          <li
            key={texto}
            aria-current={i === paso ? "step" : undefined}
            className={`flex items-center gap-2 ${i === paso ? "font-semibold text-slate-700" : "text-slate-400"}`}
          >
            {i < paso ? (
              <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
            ) : (
              <span className="w-3.5 shrink-0 text-center">{i + 1}</span>
            )}
            {texto}
          </li>
        ))}
      </ol>
      <form
        className="flex flex-col sm:flex-row sm:items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          comprobar();
        }}
      >
        {paso > 0 && (
          <Input
            aria-label="Peso que muestra la balanza (kg)"
            placeholder="0,355"
            variant="bordered"
            size="sm"
            inputMode="decimal"
            autoComplete="off"
            className="sm:max-w-[180px]"
            value={escrito}
            onValueChange={setEscrito}
            endContent={<span className="text-xs text-slate-400">kg</span>}
          />
        )}
        <Button type="submit" size="sm" className="bg-[#0066ff] text-white font-semibold">
          {paso === 0 ? "Comprobar vacía" : "Comparar"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-xs font-semibold text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
