"use client";

/** Registrar un gasto a rendir: nafta, peajes (SPEC-CALLE-003 D9, PQ4). */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Textarea, addToast } from "@heroui/react";
import { aNumero } from "@/components/portal-proveedor/entregas/tipos";
import { formatearPesos } from "@/lib/pedidos/numero";
import { conFoto, pedirCalle, useConceptosGasto, useMiRendicion } from "./api";
import { CampoFoto } from "./CampoFoto";
import { PieEnvio } from "./PieEnvio";
import { Encabezado, EstadoCalle, Opciones, TARJETA } from "./Piezas";
import { useEnvio } from "./useEnvio";
import { useFoto } from "./useFoto";

function Formulario({ conceptos, tiene }: { conceptos: { id: number; nombre: string }[]; tiene: number }) {
  const router = useRouter();
  const foto = useFoto();
  const [concepto, setConcepto] = useState<string | null>(null);
  const [monto, setMonto] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const envio = useEnvio(
    (datos: { conceptoId: number; monto: number; descripcion: string }, clave) =>
      pedirCalle("gastos", { metodo: "POST", cuerpo: conFoto({ ...datos, clave }, foto.foto) }),
    () => {
      addToast({ title: "Gasto guardado", color: "success" });
      router.push("/calle/rendicion");
    },
  );
  const guardar = () => {
    const numero = aNumero(monto);
    const falta =
      numero === null || numero <= 0
        ? "Escribí cuánto gastaste"
        : numero > tiene
          ? `Tenés ${formatearPesos(tiene)} en efectivo. Si pusiste plata tuya, pedí en la oficina que carguen el gasto`
          : null;
    setError(falta);
    if (falta || numero === null) return;
    envio.enviar({ conceptoId: Number(concepto), monto: Math.round(numero * 100) / 100, descripcion });
  };
  return (
    <section className={`${TARJETA} flex flex-col gap-5`} aria-label="Datos del gasto">
      <fieldset disabled={envio.fijo} className="contents">
        <Opciones
          titulo="¿En qué gastaste?"
          opciones={conceptos.map((c) => String(c.id))}
          textos={Object.fromEntries(conceptos.map((c) => [c.id, c.nombre]))}
          valor={concepto}
          onElegir={setConcepto}
        />
        <Input
          label="Monto"
          size="lg"
          inputMode="decimal"
          autoComplete="off"
          startContent={<span className="text-slate-500">$</span>}
          description={`Tenés ${formatearPesos(tiene)} en efectivo`}
          value={monto}
          onValueChange={setMonto}
        />
        <Textarea
          label="Descripción (opcional)"
          value={descripcion}
          onValueChange={setDescripcion}
          maxLength={300}
          minRows={2}
          classNames={{ input: "text-base" }}
        />
        <CampoFoto campo={foto} etiqueta="Foto del ticket (opcional)" />
      </fieldset>
      <PieEnvio
        envio={envio}
        texto="Guardar gasto"
        error={error}
        isDisabled={concepto === null || foto.preparando}
        onEnviar={guardar}
      />
    </section>
  );
}

export function Gasto() {
  const conceptos = useConceptosGasto();
  const rendicion = useMiRendicion();
  const lista = conceptos.data?.data ?? [];
  return (
    <>
      <Encabezado
        titulo="Registrar gasto"
        volver={{ href: "/calle/rendicion", etiqueta: "Volver a la rendición" }}
      />
      <EstadoCalle consulta={rendicion}>
        <EstadoCalle consulta={conceptos}>
          {lista.length === 0 ? (
            <p className={`${TARJETA} text-center text-slate-700`}>
              Todavía no hay conceptos de gasto. Pedile a la oficina que los cargue.
            </p>
          ) : (
            <Formulario
              conceptos={lista}
              tiene={Math.max(rendicion.data?.abierta?.esperado.efectivo ?? 0, 0)}
            />
          )}
        </EstadoCalle>
      </EstadoCalle>
    </>
  );
}
