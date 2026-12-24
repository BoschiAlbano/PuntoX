"use client";

import { useEffect, useState } from "react";
import { Button, Select, SelectItem, addToast } from "@heroui/react";
import { Save, ShieldCheck, Store } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import type { PoliticaGuardada } from "@/lib/facturacion/politicaAutorizacion";
import { VentasSection } from "./ventas/VentasPrimitives";
import { useReportDirty } from "./OnboardingDirtyContext";

interface Politica {
  comercio: PoliticaGuardada;
  sucursales: { sucursalId: number; nombre: string; propia: PoliticaGuardada | null }[];
}

const RUTA = "/api/configuracion/fiscal/politica";
const CLAVE = ["politica-autorizacion-config"];

/** Las tres opciones que se ven son modalidad y preferencia juntas. */
const OPCIONES: { clave: string; texto: string; valor: PoliticaGuardada }[] = [
  {
    clave: "automatica",
    texto: "Automática al confirmar",
    valor: { modalidad: "AUTOMATICA", solicitarAlConfirmar: true },
  },
  {
    clave: "elegir-ahora",
    texto: "Se puede elegir (marcada para autorizar)",
    valor: { modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: true },
  },
  {
    clave: "elegir-despues",
    texto: "Se puede elegir (marcada para después)",
    valor: { modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: false },
  },
];
const HEREDAR = "heredar";

const claveDe = (p: PoliticaGuardada) =>
  p.modalidad === "AUTOMATICA"
    ? "automatica"
    : p.solicitarAlConfirmar
      ? "elegir-ahora"
      : "elegir-despues";
const valorDe = (clave: string) => OPCIONES.find((o) => o.clave === clave)?.valor ?? null;

async function pedir(init?: RequestInit): Promise<Politica> {
  const res = await fetch(RUTA, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(extractErrorMessage(data, "No se pudo completar la operación"));
  return data.politica;
}

/** Cuándo se autorizan en ARCA las notas de crédito y débito (SPEC-FISC-005). */
export function PoliticaAutorizacionSettings() {
  const queryClient = useQueryClient();
  const [local, setLocal] = useState<Politica | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: CLAVE, queryFn: () => pedir() });

  useEffect(() => {
    if (data) setLocal(data);
  }, [data]);

  const guardar = useMutation({
    mutationFn: (p: Politica) =>
      pedir({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          comercio: p.comercio,
          sucursales: p.sucursales.map(({ sucursalId, propia }) => ({ sucursalId, propia })),
        }),
      }),
    onSuccess: (p) => {
      queryClient.setQueryData(CLAVE, p);
      addToast({ title: "Guardado", description: "Autorización en ARCA actualizada", color: "success" });
    },
    onError: (e: Error) => addToast({ title: "Error", description: e.message, color: "danger" }),
  });

  const hayCambios = !!data && !!local && JSON.stringify(data) !== JSON.stringify(local);
  useReportDirty("fiscal-politica-autorizacion", hayCambios);

  const algunaElige =
    !!local &&
    [local.comercio, ...local.sucursales.map((s) => s.propia)].some(
      (p) => p?.modalidad === "DELEGADA_CONTROLADA",
    );
  const opcionesSucursal = [{ clave: HEREDAR, texto: "Usar la del comercio" }, ...OPCIONES];

  return (
    <VentasSection title="Autorización de notas en ARCA" icon={ShieldCheck}>
      <div className="space-y-4 px-1">
        <p className="text-sm text-slate-600">
          Las ventas y los cobros se autorizan siempre al confirmar. En las notas de crédito y
          débito podés permitir que se autoricen después, desde Ventas › Comprobantes.
        </p>
        {isLoading ? (
          <p className="text-sm text-slate-500">Cargando…</p>
        ) : isError || !local ? (
          <div role="alert" className="flex items-center gap-3 text-sm text-red-700">
            No se pudo cargar la configuración.
            <Button size="sm" variant="flat" onPress={() => refetch()}>
              Reintentar
            </Button>
          </div>
        ) : (
          <>
            <Select
              label="Todo el comercio"
              labelPlacement="outside"
              variant="bordered"
              className="max-w-md pt-2"
              selectedKeys={[claveDe(local.comercio)]}
              disallowEmptySelection
              onChange={(e) => {
                const valor = valorDe(e.target.value);
                if (valor) setLocal({ ...local, comercio: valor });
              }}
            >
              {OPCIONES.map((o) => (
                <SelectItem key={o.clave}>{o.texto}</SelectItem>
              ))}
            </Select>

            {local.sucursales.map((s) => (
              <div
                key={s.sucursalId}
                className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4 sm:flex-row sm:items-center"
              >
                <h4 className="flex flex-1 items-center gap-2 text-sm font-bold text-slate-700">
                  <Store size={14} className="text-slate-400" />
                  {s.nombre}
                </h4>
                <Select
                  aria-label={`Autorización de notas en ${s.nombre}`}
                  variant="bordered"
                  size="sm"
                  className="w-full sm:w-80"
                  selectedKeys={[s.propia ? claveDe(s.propia) : HEREDAR]}
                  disallowEmptySelection
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const propia = valorDe(e.target.value);
                    setLocal({
                      ...local,
                      sucursales: local.sucursales.map((x) =>
                        x.sucursalId === s.sucursalId ? { ...x, propia } : x,
                      ),
                    });
                  }}
                >
                  {opcionesSucursal.map((o) => (
                    <SelectItem key={o.clave}>{o.texto}</SelectItem>
                  ))}
                </Select>
              </div>
            ))}

            {algunaElige && (
              <div role="note" className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p>
                  <strong>Consultalo antes con tu contador:</strong> el plazo para autorizar notas
                  después de emitirlas está pendiente de validación.
                </p>
                <p>
                  Autorizá las notas pendientes en el día. ARCA exige fechas en orden: si se
                  autoriza una nota posterior del mismo tipo, a la anterior hay que cambiarle la
                  fecha.
                </p>
                <p>
                  Solo eligen quienes tienen permiso para modificar Facturación. Al resto se le
                  autorizan al confirmar.
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button
                size="sm"
                color="primary"
                className="font-semibold"
                startContent={<Save size={14} />}
                isDisabled={!hayCambios}
                isLoading={guardar.isPending}
                onPress={() => guardar.mutate(local)}
              >
                Guardar autorización
              </Button>
            </div>
          </>
        )}
      </div>
    </VentasSection>
  );
}
