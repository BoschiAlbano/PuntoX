"use client";

/**
 * Página de un proveedor para la tienda (SPEC-PROV-004, §5.4, D10, Q4, Q6): perfil,
 * estado del vínculo y su catálogo. Si el proveedor no está disponible, solo el aviso.
 * SPEC-PROV-007 (D14): "Reparte en tu zona: martes y viernes · Corte 18 h" junto a sus datos.
 * SPEC-PROV-012: "Seguir", y `?solicitar=1` (el link de la invitación) abre la solicitud.
 */
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Chip, Skeleton } from "@heroui/react";
import { AlertTriangle, ArrowLeft, MapPin, Truck } from "lucide-react";
import {
  usePerfilProveedorMarketplace,
  usePuedeEscribirMarketplace,
  type EstadoVinculo,
  type PerfilProveedorDto,
  type PerfilProveedorMarketplaceDto,
} from "@/hooks/useMarketplace";
import { textoEntregaFueraZona } from "@/lib/reparto/fechaEntrega";
import { BotonSeguir } from "./BotonSeguir";
import Catalogo from "./Catalogo";
import { InsigniaVerificado } from "./InsigniaVerificado";
import { LogoProveedor } from "./PerfilProveedorCard";
import { ProductosPublicosProveedor } from "./ProductosPublicosProveedor";
import { colorEstado, formatoPesos, sePuedeSolicitar, textoEstado } from "./presentacion";
import { SolicitarSerClienteModal } from "./SolicitarSerClienteModal";
import type { CondicionesProveedorDto, DatosDirectorioProveedor } from "./useExplorarProveedores";

const URL_MIS_PROVEEDORES = "/compras/marketplace/proveedores";
const URL_EXPLORAR = `${URL_MIS_PROVEEDORES}?tab=explorar`;
const URL_CATALOGO = "/compras/marketplace/productos";

function VolverAExplorar() {
  return (
    <Button
      as={Link}
      href={URL_EXPLORAR}
      variant="light"
      size="sm"
      className="self-start"
      startContent={<ArrowLeft size={14} aria-hidden />}
    >
      Volver a Explorar proveedores
    </Button>
  );
}

/** Condiciones de D11 de quien todavía no es cliente: lista cerrada que arma el servidor. */
function CondicionesProveedor({ condiciones }: { condiciones: CondicionesProveedorDto }) {
  // Solo lo que el proveedor tiene habilitado en su perfil (src/lib/pedidos/carrito.ts:659-662).
  // La cuenta corriente depende de la ficha del cliente (carrito.ts:649, 827): no se lista.
  const pagos: string[] = [];
  if (condiciones.aceptaContraEntrega) pagos.push("Contra entrega");
  if (condiciones.aceptaAnticipado) pagos.push("Pago anticipado");
  return (
    <section
      data-testid="condiciones-proveedor"
      className="rounded-2xl border border-slate-200 bg-white p-4"
    >
      <h3 className="mb-2 text-sm font-extrabold text-slate-800">Condiciones para comprarle</h3>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-slate-500">Pedido mínimo</dt>
          <dd className="text-slate-800">
            {condiciones.montoMinimo > 0 ? formatoPesos(condiciones.montoMinimo) : "Sin mínimo"}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Formas de pago</dt>
          <dd data-testid="condicion-pagos" className="text-slate-800">
            {pagos.length > 0 ? pagos.join(", ") : "Forma de pago a convenir con el proveedor"}
          </dd>
          <dd className="text-xs text-slate-500">
            La cuenta corriente la define el proveedor cuando te acepta como cliente.
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Entrega en tu zona</dt>
          <dd data-testid="condicion-zona" className="text-slate-800">
            {!condiciones.zonaDisponible
              ? "Cargá la localidad de tu comercio para ver si reparte en tu zona"
              : condiciones.repartoEnTuZona
                ? `Reparte en tu zona${condiciones.diasReparto ? `: ${condiciones.diasReparto}` : ""}`
                : "No reparte en tu zona"}
          </dd>
        </div>
        {condiciones.diasEntregaFueraZona !== null && (
          <div>
            <dt className="text-xs font-medium text-slate-500">Entrega fuera de zona</dt>
            <dd className="text-slate-800">{textoEntregaFueraZona(condiciones.diasEntregaFueraZona)}</dd>
          </div>
        )}
        <div className="sm:col-span-2">
          <dt className="text-xs font-medium text-slate-500">Precios</dt>
          <dd className="text-slate-800">
            {condiciones.preciosPublicos === "LISTA_POR_DEFECTO"
              ? "Muestra precios de referencia a quienes no son clientes. El precio final lo ves cuando seas cliente."
              : "Los precios los ves cuando seas cliente."}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * Lo que ve quien no es cliente además del perfil (D11): condiciones, "Solicitar ser cliente" (flujo
 * de solicitud existente, o el estado si ya hay un vínculo) y los productos públicos.
 */
function SeccionNoCliente({
  estadoVinculo,
  condiciones,
  proveedor,
}: {
  estadoVinculo: EstadoVinculo | null;
  condiciones: CondicionesProveedorDto | null | undefined;
  proveedor: PerfilProveedorDto;
}) {
  const puedeEscribir = usePuedeEscribirMarketplace();
  const invitado = useSearchParams()?.get("solicitar") === "1";
  const puedeSolicitar = sePuedeSolicitar(estadoVinculo);
  // Hasta que la tienda la abra o la cierre, manda el link de la invitación
  const [elegido, setAbierto] = useState<boolean | null>(null);
  const abierto = elegido ?? (invitado && puedeEscribir);
  return (
    <>
      {condiciones && <CondicionesProveedor condiciones={condiciones} />}
      {puedeSolicitar ? (
        <div className="flex justify-end">
          <Button color="primary" onPress={() => setAbierto(true)}>
            Solicitar ser cliente
          </Button>
          <SolicitarSerClienteModal isOpen={abierto} onOpenChange={setAbierto} proveedor={proveedor} />
        </div>
      ) : (
        <p role="status" className="text-sm text-slate-600">
          {estadoVinculo === "PENDIENTE"
            ? "Tu solicitud está pendiente: el proveedor todavía no respondió."
            : "Ya tenés un vínculo con este proveedor: lo ves en Mis proveedores."}
        </p>
      )}
      <ProductosPublicosProveedor
        proveedorId={proveedor.tenantId}
        onSolicitar={puedeSolicitar ? () => setAbierto(true) : null}
      />
    </>
  );
}

function VolverAlCatalogo() {
  return (
    <Button
      as={Link}
      href={URL_CATALOGO}
      variant="light"
      size="sm"
      className="self-start"
      startContent={<ArrowLeft size={14} aria-hidden />}
    >
      Volver a Todos los productos
    </Button>
  );
}

function VolverAMisProveedores() {
  return (
    <Button
      as={Link}
      href={URL_MIS_PROVEEDORES}
      variant="light"
      size="sm"
      className="self-start"
      startContent={<ArrowLeft size={14} aria-hidden />}
    >
      Volver a Mis proveedores
    </Button>
  );
}

export default function PaginaProveedor({
  id,
  desdeCatalogo = false,
}: {
  id: number;
  /** Se llegó desde una tarjeta del catálogo general: el regreso vuelve ahí. */
  desdeCatalogo?: boolean;
}) {
  const { data, isLoading, isError, error } = usePerfilProveedorMarketplace(id);

  if (isLoading) {
    return (
      <div data-testid="proveedor-cargando" aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const noEncontrado =
    !Number.isInteger(id) || (isError && (error as { status?: number })?.status === 404);
  if (noEncontrado) {
    return (
      <div className="flex flex-col items-start gap-3">
        <VolverAMisProveedores />
        <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          No encontramos a este proveedor.{" "}
          <Link href={URL_MIS_PROVEEDORES} className="font-bold text-[#0066FF] underline">
            Mis proveedores
          </Link>
        </p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex flex-col items-start gap-3">
        <VolverAMisProveedores />
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error instanceof Error ? error.message : "No se pudo cargar el proveedor"}</span>
        </div>
      </div>
    );
  }

  // SPEC-PROV-011: `relacion` y `condiciones` los suma la API; una respuesta vieja es de un cliente
  const extra = data as PerfilProveedorMarketplaceDto & DatosDirectorioProveedor;
  const noCliente = extra.relacion === "NO_CLIENTE";
  const estadoVinculo = (data.estadoVinculo ?? null) as EstadoVinculo | null;
  const suspendido = estadoVinculo === "SUSPENDIDO";
  const perfil = data.perfil;

  return (
    <div className="flex flex-col gap-4">
      {desdeCatalogo ? <VolverAlCatalogo /> : noCliente ? <VolverAExplorar /> : <VolverAMisProveedores />}

      <section className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4">
        <LogoProveedor logo={perfil?.logo} nombre={data.nombre} className="h-16 w-16" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-lg font-extrabold text-slate-800">{data.nombre}</h2>
            {data.verificado && <InsigniaVerificado />}
            {estadoVinculo && (
              <Chip size="sm" variant="flat" color={colorEstado(estadoVinculo)}>
                {textoEstado(estadoVinculo, suspendido ? data.motivoEstado : null)}
              </Chip>
            )}
            <div className="sm:ml-auto">
              <BotonSeguir proveedor={{ id: data.id, nombre: data.nombre }} seguimiento={extra.seguimiento} />
            </div>
          </div>
          {perfil?.localidad && (
            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-slate-500">
              <MapPin size={12} aria-hidden />
              {perfil.localidad}
            </p>
          )}
          {data.repartoEnTuZona && (
            <p
              data-testid="reparto-en-tu-zona"
              className="mt-1 flex items-center gap-1 text-xs font-medium text-slate-600"
            >
              <Truck size={12} aria-hidden />
              {data.repartoEnTuZona}
            </p>
          )}
          {perfil?.descripcion && (
            <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-600">
              {perfil.descripcion}
            </p>
          )}
        </div>
      </section>

      {suspendido && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
        >
          Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar.
        </p>
      )}

      {noCliente && (
        <SeccionNoCliente
          estadoVinculo={estadoVinculo}
          condiciones={extra.condiciones}
          proveedor={{
            tenantId: data.id,
            razonSocial: perfil?.razonSocial ?? data.nombre,
            nombreFantasia: perfil?.nombreFantasia ?? null,
            logo: perfil?.logo ?? null,
            localidad: perfil?.localidad ?? null,
            descripcion: perfil?.descripcion ?? null,
          }}
        />
      )}

      {noCliente ? null : data.disponible ? (
        <Catalogo proveedorFijo={id} />
      ) : (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-600">
          El proveedor no está disponible por ahora
        </p>
      )}
    </div>
  );
}
