"use client";

/**
 * Pestaña "Seguidores" (SPEC-PROV-012, D14): cuántas tiendas siguen al proveedor, quiénes son
 * (nombre y localidad, sin contacto) e "Invitar a ser cliente". Usa `GenericTable` directo porque
 * la ruta acepta hasta 100 por página y `GenericCrud` ofrece siempre "Todas".
 */
import { useState } from "react";
import { Button, Chip, addToast } from "@heroui/react";
import { UserPlus } from "lucide-react";
import GenericTable from "@/components/shared/GenericTable";
import { formatearFecha } from "@/components/portal-proveedor/vinculos/formato";
import { useDebounce } from "@/hooks/useDebounce";
import { plural, type SeguidorFila } from "./tipos";
import { useInvitarSeguidor, usePermisoComunicados, useSeguidores } from "./useComunicados";

const COLUMNAS = [
  { uid: "nombre", name: "TIENDA" },
  { uid: "localidad", name: "LOCALIDAD" },
  { uid: "desde", name: "TE SIGUE DESDE" },
  { uid: "acciones", name: "CLIENTE" },
];

const SIN_PAGINAS = { page: 1, limit: 10, total: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false };

export function SeguidoresTab() {
  const { puedeEscribir } = usePermisoComunicados();
  const invitar = useInvitarSeguidor();
  const [busqueda, setBusqueda] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const q = useDebounce(busqueda.trim(), 300);
  const { data, isLoading, isFetching, isError, refetch } = useSeguidores({ q, page, limit });
  const resumen = data?.resumen;

  const mandarInvitacion = async (s: SeguidorFila) => {
    try {
      await invitar.mutateAsync(s.id);
      addToast({
        title: "Invitación enviada",
        description: `${s.nombre} recibe un aviso para pedirte ser cliente.`,
        color: "success",
      });
    } catch (e) {
      addToast({
        title: "No se pudo invitar",
        description: e instanceof Error ? e.message : undefined,
        color: "danger",
      });
    }
  };

  const celdaCliente = (s: SeguidorFila) => {
    if (s.esCliente) {
      return (
        <Chip size="sm" variant="flat" color="success">
          Ya es cliente
        </Chip>
      );
    }
    if (s.puedeInvitar) {
      return puedeEscribir ? (
        <Button
          size="sm"
          variant="flat"
          color="primary"
          startContent={<UserPlus size={14} aria-hidden />}
          isLoading={invitar.isPending && invitar.variables === s.id}
          isDisabled={invitar.isPending}
          onPress={() => mandarInvitacion(s)}
          aria-label={`Invitar a ${s.nombre} a ser cliente`}
        >
          Invitar a ser cliente
        </Button>
      ) : (
        <span className="text-sm text-slate-500">Todavía no</span>
      );
    }
    return (
      <span className="text-sm text-slate-500">
        {s.invitadoEl ? `Invitado el ${formatearFecha(s.invitadoEl)}` : "Todavía no"}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {resumen && (
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">
            {plural(resumen.total, "tienda te sigue", "tiendas te siguen")}
          </strong>
          {resumen.total > 0 && ` · ${plural(resumen.clientes, "ya es cliente", "ya son clientes")}`}
        </p>
      )}
      <GenericTable<SeguidorFila>
        data={data?.data ?? []}
        columns={COLUMNAS}
        isLoading={isLoading}
        isError={isError}
        emptyText={q ? "No encontramos tiendas con ese nombre" : "Todavía no te sigue ninguna tienda"}
        search={busqueda}
        onSearchChange={(v) => {
          setBusqueda(v);
          setPage(1);
        }}
        searchPlaceholder="Buscar tienda"
        page={page}
        onPageChange={setPage}
        paginationMeta={data?.pagination ?? SIN_PAGINAS}
        limit={limit}
        onLimitChange={(n) => {
          setLimit(n);
          setPage(1);
        }}
        showAllOption={false}
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        defaultVisibleUidsMobile={["nombre", "acciones"]}
        renderCell={(s, columna) => {
          switch (columna) {
            case "nombre":
              return <span className="font-semibold text-slate-800">{s.nombre}</span>;
            case "localidad":
              return <span className="text-sm text-slate-600">{s.localidad ?? "—"}</span>;
            case "desde":
              return <span className="text-sm text-slate-600">{formatearFecha(s.fechaSeguimiento)}</span>;
            case "acciones":
              return celdaCliente(s);
            default:
              return null;
          }
        }}
      />
    </div>
  );
}
