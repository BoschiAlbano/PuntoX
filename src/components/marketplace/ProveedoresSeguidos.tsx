"use client";

/**
 * "Proveedores que sigo" (SPEC-PROV-012, D12): con "Siguiendo" se silencia, se eligen los tipos o se
 * deja de seguir. Uno que ya no aparece en el Marketplace se lista igual, para poder dejarlo.
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, Input, Pagination, Skeleton } from "@heroui/react";
import { BellOff, Heart, MapPin, Search, Store } from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { BotonSeguir } from "./BotonSeguir";
import { AvisoError, EstadoVacio } from "./estados";
import { InsigniaVerificado } from "./InsigniaVerificado";
import { LogoProveedor } from "./PerfilProveedorCard";
import { formatearFecha } from "./presentacion";
import { textoSilencio } from "./tiposComunicado";
import { useSeguidos, type ProveedorSeguidoDto } from "./useSeguimiento";

const POR_PAGINA = 24;

function TarjetaSeguido({ seguido }: { seguido: ProveedorSeguidoDto }) {
  const { proveedor, silenciado, tiposSilenciados } = seguido;
  const silencio = textoSilencio(seguido);
  return (
    <article
      data-testid={`seguido-${proveedor.id}`}
      className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex min-w-0 items-center gap-3">
        <LogoProveedor logo={proveedor.logo} nombre={proveedor.nombre} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-extrabold text-slate-800">{proveedor.nombre}</h3>
          {proveedor.localidad && (
            <p className="flex items-center gap-1 text-xs font-medium text-slate-500">
              <MapPin size={12} className="shrink-0" aria-hidden />
              {proveedor.localidad}
            </p>
          )}
          <p className="text-xs text-slate-500">Lo seguís desde el {formatearFecha(seguido.fechaSeguimiento)}</p>
        </div>
      </div>

      {(proveedor.verificado || seguido.esCliente) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {proveedor.verificado && <InsigniaVerificado />}
          {seguido.esCliente && (
            <Chip size="sm" variant="flat" color="success">
              Sos cliente
            </Chip>
          )}
        </div>
      )}

      {silencio && (
        <p className="flex items-start gap-1.5 text-xs font-medium text-slate-600">
          <BellOff size={14} className="shrink-0" aria-hidden />
          {silencio}
        </p>
      )}
      {!seguido.disponible && (
        <p className="text-xs text-amber-800">Por ahora no aparece en el Marketplace.</p>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-end gap-2">
        <BotonSeguir proveedor={proveedor} seguimiento={{ silenciado, tiposSilenciados }} />
        {seguido.disponible && (
          <Button
            as={Link}
            href={`/compras/marketplace/proveedores/${proveedor.id}`}
            size="sm"
            variant="flat"
            startContent={<Store size={14} aria-hidden />}
            aria-label={`Ver a ${proveedor.nombre}`}
          >
            Ver proveedor
          </Button>
        )}
      </div>
    </article>
  );
}

export default function ProveedoresSeguidos() {
  const [texto, setTexto] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounce(texto.trim(), 350);
  const { data, isLoading, isError, error, refetch } = useSeguidos({ q: q || undefined, page, limit: POR_PAGINA });

  const seguidos = (data?.data ?? []).filter((s) => !s.quitado);
  const totalPages = data?.pagination.totalPages ?? 0;
  // Al dejar de seguir al último de la página se vuelve a la anterior
  if (totalPages > 0 && page > totalPages) setPage(totalPages);

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <Input
        aria-label="Buscar proveedor"
        placeholder="Buscar por nombre o razón social..."
        size="sm"
        maxLength={100}
        startContent={<Search size={16} className="text-slate-400" aria-hidden />}
        value={texto}
        onValueChange={(valor) => {
          setTexto(valor);
          setPage(1);
        }}
        classNames={{ inputWrapper: "bg-white border border-slate-200 shadow-none h-10" }}
        className="sm:max-w-sm"
      />

      {isError && <AvisoError onReintentar={() => void refetch()}>{error.message}</AvisoError>}

      {isLoading && (
        <div data-testid="seguidos-cargando" aria-busy="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 rounded-2xl" />
          ))}
        </div>
      )}

      {data && seguidos.length === 0 && (
        <EstadoVacio
          icono={Heart}
          accion={
            q ? undefined : (
              <Button as={Link} href="/compras/marketplace/proveedores?tab=explorar" color="primary">
                Explorar proveedores
              </Button>
            )
          }
        >
          {q ? "No seguís a ningún proveedor con ese nombre." : "Todavía no seguís a ningún proveedor."}
        </EstadoVacio>
      )}

      {seguidos.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {seguidos.map((s) => (
            <TarjetaSeguido key={s.proveedor.id} seguido={s} />
          ))}
        </div>
      )}
      {totalPages > 1 && (
        <div className="flex justify-center">
          <Pagination
            showControls
            page={page}
            total={totalPages}
            onChange={setPage}
            aria-label="Páginas de proveedores que seguís"
          />
        </div>
      )}
    </div>
  );
}
