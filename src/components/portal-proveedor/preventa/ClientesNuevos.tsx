"use client";

/** Revisar los clientes cargados en la calle: completar datos, asignar la cartera y aprobarlos (SPEC-CALLE-004 D5). */
import { useState } from "react";
import Link from "next/link";
import { addToast, Button, Pagination } from "@heroui/react";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { AsignarModal } from "./AsignarModal";
import { BOTON_PRINCIPAL, EstadoConsulta, mensajeDe } from "./Campos";
import { useClientesNuevos, useMarcarRevisado, usePermisoPreventa } from "./usePreventa";

export function ClientesNuevos() {
  const { puedeEscribir } = usePermisoPreventa();
  const [page, setPage] = useState(1);
  const [porAsignar, setPorAsignar] = useState<number | null>(null);
  const consulta = useClientesNuevos(page);
  const revisar = useMarcarRevisado();
  const clientes = consulta.data?.data ?? [];
  const paginas = consulta.data?.pagination.totalPages ?? 1;
  // Al revisar el último de una página, esa página deja de existir
  if (consulta.data && page > Math.max(paginas, 1)) setPage(Math.max(paginas, 1));

  const marcar = async (id: number, nombre: string) => {
    try {
      await revisar.mutateAsync(id);
      addToast({ title: "Cliente revisado", description: nombre, color: "success" });
    } catch (e) {
      addToast({ title: "No se pudo guardar", description: mensajeDe(e, "Error inesperado"), color: "danger" });
    }
  };

  return (
    <EstadoConsulta consulta={consulta}>
      {clientes.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No hay clientes nuevos para revisar.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="grid items-start gap-3 xl:grid-cols-2">
            {clientes.map((c) => (
              <li key={c.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <h2 className="break-words font-bold text-slate-800">{c.nombre}</h2>
                <p className="text-xs text-slate-500">
                  Lo cargó {c.cargadoPor ?? "un vendedor"}
                  {c.fecha && ` el ${formatearFechaHora(c.fecha)}`}
                </p>
                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                  {(
                    [
                      ["Dirección", `${c.direccion}, ${c.localidad}`],
                      ["Teléfono", c.telefono || "Sin teléfono"],
                      ["CUIT o DNI", c.documento || "Sin cargar"],
                      ["Condición de IVA", c.condicionIva],
                      ["Preventista", c.preventista ?? "Sin preventista"],
                    ] as const
                  ).map(([nombre, valor]) => (
                    <div key={nombre} className="min-w-0">
                      <dt className="text-xs text-slate-500">{nombre}</dt>
                      <dd className="break-words font-semibold text-slate-700">{valor}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button as={Link} href={`/clientes/${c.id}`} size="sm" variant="flat">
                    Completar datos
                  </Button>
                  {puedeEscribir && (
                    <>
                      <Button size="sm" variant="flat" onPress={() => setPorAsignar(c.id)}>
                        Asignar cartera
                      </Button>
                      <Button
                        size="sm"
                        className={BOTON_PRINCIPAL}
                        aria-label={`Marcar revisado a ${c.nombre}`}
                        isLoading={revisar.isPending && revisar.variables === c.id}
                        onPress={() => void marcar(c.id, c.nombre)}
                      >
                        Marcar revisado
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {paginas > 1 && (
            <Pagination
              className="self-center"
              total={paginas}
              page={page}
              onChange={setPage}
              showControls
              aria-label="Páginas de clientes nuevos"
            />
          )}
        </div>
      )}
      <AsignarModal
        ids={porAsignar === null ? null : [porAsignar]}
        onClose={() => setPorAsignar(null)}
        onListo={() => setPorAsignar(null)}
      />
    </EstadoConsulta>
  );
}
