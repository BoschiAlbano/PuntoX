"use client";

/** Preventistas y vendedores del comercio, y su acceso al depósito de pedidos (SPEC-CALLE-001 D4, D13; SPEC-CALLE-004). */
import Link from "next/link";
import { Button, Chip, addToast } from "@heroui/react";
import { Warehouse } from "lucide-react";
import { EstadoConsulta, mensajeDe } from "./Campos";
import { cantidadDeClientes } from "./tipos";
import { useDarAccesoDeposito, usePermisoPreventa, usePreventistas } from "./usePreventa";

export function PreventistasLista() {
  const { puedeEscribir } = usePermisoPreventa();
  const consulta = usePreventistas();
  const darAcceso = useDarAccesoDeposito();
  const deposito = consulta.data?.deposito.nombre ?? "";
  const preventistas = consulta.data?.data ?? [];
  const vendedores = consulta.data?.vendedores ?? [];

  const dar = async (id: number, nombre: string) => {
    try {
      await darAcceso.mutateAsync(id);
      addToast({
        title: "Acceso al depósito listo",
        description: `${nombre} ya puede trabajar en ${deposito}. Puede tardar hasta 30 segundos en notarse.`,
        color: "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo dar acceso",
        description: mensajeDe(e, "Error inesperado"),
        color: "danger",
      });
    }
  };

  const tarjeta = (p: { id: number; nombre: string; tieneAccesoDeposito: boolean; clientes?: number }) => (
    <li
      key={p.id}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 max-w-full">
          <p className="truncate font-bold text-slate-800">{p.nombre}</p>
          {p.clientes !== undefined && (
            <p className="text-sm text-slate-500">{cantidadDeClientes(p.clientes)}</p>
          )}
        </div>
        <Chip size="sm" variant="flat" color={p.tieneAccesoDeposito ? "success" : "warning"}>
          {p.tieneAccesoDeposito ? "Con acceso al depósito" : "Sin acceso al depósito"}
        </Chip>
      </div>
      {!p.tieneAccesoDeposito && puedeEscribir && (
        <Button
          size="sm"
          color="primary"
          variant="flat"
          startContent={<Warehouse size={15} aria-hidden />}
          aria-label={`Dar acceso al depósito a ${p.nombre}`}
          isLoading={darAcceso.isPending && darAcceso.variables === p.id}
          onPress={() => dar(p.id, p.nombre)}
        >
          Dar acceso al depósito
        </Button>
      )}
    </li>
  );

  return (
    <EstadoConsulta consulta={consulta}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-600">
          Son los empleados con el rol Preventista. El rol se asigna en{" "}
          <Link href="/empleados" className="font-semibold text-[#0066FF] hover:underline">
            Empleados
          </Link>
          . Para trabajar en la calle necesitan acceso al depósito de pedidos, {deposito}.
        </p>
        {preventistas.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Todavía no hay preventistas. Asignale el rol Preventista a un empleado y va a aparecer acá.
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{preventistas.map(tarjeta)}</ul>
        )}
        {vendedores.length > 0 && (
          <section className="flex flex-col gap-3" aria-label="Vendedores">
            <div>
              <h2 className="font-bold text-slate-800">Vendedores</h2>
              <p className="text-sm text-slate-600">Venden lo que llevan en el vehículo y no tienen cartera.</p>
            </div>
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{vendedores.map(tarjeta)}</ul>
          </section>
        )}
      </div>
    </EstadoConsulta>
  );
}
