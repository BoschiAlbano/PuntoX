"use client";

/**
 * "Para entregar" y "Para retirar" (SPEC-PROV-008, D1, D18, §5.4): los pedidos facturados (o no
 * entregados) que esperan salir.
 *
 * - `REPARTO` ("Para entregar"): filtros por fecha estimada, zona, localidad y cliente, y selección
 *   masiva para "Armar carga".
 * - `RETIRO` ("Para retirar"): los que el cliente pasa a buscar, con "Entregar en el local".
 *
 * La lista y el monto a cobrar salen del servidor (`GET /api/portal-proveedor/entregas`).
 */
import { useState } from "react";
import Link from "next/link";
import { Button, Chip, Input, Select, SelectItem } from "@heroui/react";
import { PackageCheck } from "lucide-react";
import GenericCrud from "@/components/shared/GenericCrud";
import { formatearPesos } from "@/lib/pedidos/numero";
import type { LocalidadOpcion } from "@/hooks/useMarketplace";
import { BuscadorAsync } from "@/components/portal-proveedor/pedidos/BuscadorAsync";
import { BuscadorCliente, type ClienteElegido } from "@/components/portal-proveedor/pedidos/BuscadorCliente";
import { EstadoPedidoChip } from "@/components/portal-proveedor/pedidos/EstadoPedidoChip";
import { formatearCantidad } from "@/components/portal-proveedor/pedidos/tipos";
import { useZonasActivas } from "@/components/portal-proveedor/reparto/useReparto";
import { ArmarCargaModal } from "./ArmarCargaModal";
import { EntregarEnLocalModal } from "./EntregarEnLocalModal";
import {
  TEXTO_CONDICION_PAGO,
  formatearDia,
  type FilaParaEntregar,
  type FilaParaEntregarRow,
} from "./tipos";
import { PARA_ENTREGAR_QUERY_KEY, PARA_RETIRAR_QUERY_KEY, URL_ENTREGAS, usePermisoEntregas } from "./useEntregas";

const aFilas = (data: unknown): FilaParaEntregarRow[] =>
  Array.isArray(data) ? data.map((p: FilaParaEntregar) => ({ ...p, Id: p.pedidoId })) : [];

const COLUMNAS_REPARTO = [
  { uid: "pedido", name: "PEDIDO" },
  { uid: "cliente", name: "CLIENTE" },
  { uid: "direccion", name: "DIRECCIÓN" },
  { uid: "fecha", name: "FECHA ESTIMADA" },
  { uid: "zona", name: "ZONA" },
  { uid: "bultos", name: "BULTOS" },
  { uid: "pago", name: "PAGO" },
  { uid: "cobrar", name: "A COBRAR" },
];

const COLUMNAS_RETIRO = [
  { uid: "pedido", name: "PEDIDO" },
  { uid: "cliente", name: "CLIENTE" },
  { uid: "fecha", name: "RETIRA DESDE" },
  { uid: "bultos", name: "BULTOS" },
  { uid: "pago", name: "PAGO" },
  { uid: "cobrar", name: "A COBRAR" },
  { uid: "acciones", name: "ACCIONES" },
];

interface Filtros {
  fecha: string;
  zonaId: number | null;
  localidad: { id: number; nombre: string } | null;
  cliente: ClienteElegido | null;
}

const SIN_FILTROS: Filtros = { fecha: "", zonaId: null, localidad: null, cliente: null };

async function buscarLocalidades(q: string): Promise<LocalidadOpcion[]> {
  if (q.length < 2) return [];
  const res = await fetch(`/api/localidades?q=${encodeURIComponent(q)}`, { credentials: "include" });
  if (!res.ok) throw new Error("No se pudieron cargar las localidades");
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/** Filtros de "Para entregar": fecha estimada, zona, localidad y cliente (D1). */
function FiltrosReparto({ filtros, onChange }: { filtros: Filtros; onChange: (f: Filtros) => void }) {
  const { data: zonas = [] } = useZonasActivas();
  const hayFiltros = filtros.fecha || filtros.zonaId !== null || filtros.localidad || filtros.cliente;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="date"
        size="sm"
        variant="bordered"
        aria-label="Filtrar por fecha estimada"
        className="w-44"
        value={filtros.fecha}
        onValueChange={(fecha) => onChange({ ...filtros, fecha })}
      />
      {zonas.length > 0 && (
        <Select
          aria-label="Filtrar por zona"
          placeholder="Todas las zonas"
          size="sm"
          variant="bordered"
          className="w-48"
          selectedKeys={filtros.zonaId !== null ? [String(filtros.zonaId)] : []}
          onSelectionChange={(keys) => {
            const clave = [...keys][0];
            onChange({ ...filtros, zonaId: clave ? Number(clave) : null });
          }}
        >
          {zonas.map((z) => (
            <SelectItem key={String(z.id)}>{z.nombre}</SelectItem>
          ))}
        </Select>
      )}
      <div className="w-56">
        {filtros.localidad ? (
          <Chip
            variant="flat"
            color="primary"
            onClose={() => onChange({ ...filtros, localidad: null })}
            classNames={{ base: "h-9", content: "font-semibold" }}
          >
            Localidad: {filtros.localidad.nombre}
          </Chip>
        ) : (
          <BuscadorAsync<LocalidadOpcion>
            etiqueta="Filtrar por localidad"
            placeholder="Localidad (dos letras)"
            queryKey="entregas-buscar-localidades"
            buscar={buscarLocalidades}
            idDe={(l) => Number(l.Id)}
            renderOpcion={(l) => (
              <span className="flex flex-col">
                <span className="font-semibold text-slate-800">{l.Descripcion}</span>
                <span className="text-[11px] text-slate-400">
                  {[l.Departamento?.Descripcion, l.Departamento?.Provincia?.Descripcion].filter(Boolean).join(", ")}
                </span>
              </span>
            )}
            onElegir={(l) => onChange({ ...filtros, localidad: { id: Number(l.Id), nombre: l.Descripcion } })}
          />
        )}
      </div>
      <div className="w-64">
        <BuscadorCliente
          value={filtros.cliente}
          onChange={(cliente) => onChange({ ...filtros, cliente })}
          etiqueta="Filtrar por cliente"
        />
      </div>
      {hayFiltros && (
        <Button size="sm" variant="light" onPress={() => onChange(SIN_FILTROS)}>
          Limpiar filtros
        </Button>
      )}
    </div>
  );
}

interface Props {
  modo: "REPARTO" | "RETIRO";
}

export function ParaEntregarTabla({ modo }: Props) {
  const esRetiro = modo === "RETIRO";
  const { puedeEscribir } = usePermisoEntregas();
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [paraArmar, setParaArmar] = useState<FilaParaEntregar[]>([]);
  const [paraLocal, setParaLocal] = useState<FilaParaEntregar | null>(null);

  return (
    <>
      <GenericCrud<FilaParaEntregarRow>
        apiPath={URL_ENTREGAS}
        queryKey={esRetiro ? PARA_RETIRAR_QUERY_KEY : PARA_ENTREGAR_QUERY_KEY}
        searchPlaceholder={esRetiro ? "Pedidos para retirar" : "Pedidos para entregar"}
        transformer={aFilas}
        columns={esRetiro ? COLUMNAS_RETIRO : COLUMNAS_REPARTO}
        showNewButton={false}
        showEditInPreview={false}
        showBulkSoftDelete={false}
        enableBulkActions={!esRetiro && puedeEscribir}
        bulkActionsDropdown={
          esRetiro
            ? undefined
            : [
                {
                  key: "armar-carga",
                  label: "Armar carga",
                  onAction: (ctx) => setParaArmar(ctx.items),
                },
              ]
        }
        getApiExtraParams={() => ({
          formaEntrega: modo,
          ...(!esRetiro && filtros.fecha ? { fecha: filtros.fecha } : {}),
          ...(!esRetiro && filtros.zonaId !== null ? { zonaId: filtros.zonaId } : {}),
          ...(!esRetiro && filtros.localidad ? { localidadId: filtros.localidad.id } : {}),
          ...(filtros.cliente ? { clienteId: filtros.cliente.id } : {}),
        })}
        toolbarExtraContent={
          esRetiro ? (
            <div className="w-64">
              <BuscadorCliente
                value={filtros.cliente}
                onChange={(cliente) => setFiltros({ ...filtros, cliente })}
                etiqueta="Filtrar por cliente"
              />
            </div>
          ) : (
            <FiltrosReparto filtros={filtros} onChange={setFiltros} />
          )
        }
        exportConfig={{
          filename: esRetiro ? "pedidos-para-retirar" : "pedidos-para-entregar",
          columns: [
            { key: "Pedido", header: "Pedido" },
            { key: "Cliente", header: "Cliente" },
            { key: "Direccion", header: "Dirección" },
            { key: "Fecha", header: "Fecha estimada" },
            { key: "Zona", header: "Zona" },
            { key: "Bultos", header: "Bultos" },
            { key: "Pago", header: "Pago" },
            { key: "ACobrar", header: "A cobrar" },
          ],
          mapItem: (p) => ({
            Pedido: p.numero,
            Cliente: p.cliente.nombre,
            Direccion: [p.direccion, p.localidad?.nombre].filter(Boolean).join(", "),
            Fecha: formatearDia(p.fechaEstimada),
            Zona: p.zona?.nombre ?? "",
            Bultos: p.bultos,
            Pago: TEXTO_CONDICION_PAGO[p.condicionPago],
            ACobrar: p.montoACobrar,
          }),
        }}
        printConfig={{ title: esRetiro ? "Para retirar" : "Para entregar", orientation: "landscape" }}
        renderCell={(item, columnKey) => {
          switch (columnKey) {
            case "pedido":
              return (
                <div className="flex flex-col items-start gap-1">
                  <Link
                    href={`/portal-proveedor/pedidos/${item.pedidoId}`}
                    className="font-bold text-[#0066FF] hover:underline"
                  >
                    {item.numero}
                  </Link>
                  {item.estado === "NO_ENTREGADO" && <EstadoPedidoChip estado="NO_ENTREGADO" />}
                </div>
              );
            case "cliente":
              return <span className="font-semibold text-slate-800">{item.cliente.nombre}</span>;
            case "direccion":
              return (
                <div className="flex min-w-[140px] flex-col">
                  <span className="text-sm text-slate-700">{item.direccion ?? "—"}</span>
                  {item.localidad && <span className="text-[11px] text-slate-400">{item.localidad.nombre}</span>}
                </div>
              );
            case "fecha":
              return <span className="text-sm text-slate-600">{formatearDia(item.fechaEstimada)}</span>;
            case "zona":
              return <span className="text-sm text-slate-600">{item.zona?.nombre ?? "—"}</span>;
            case "bultos":
              return <span className="text-sm text-slate-600">{formatearCantidad(item.bultos)}</span>;
            case "pago":
              return <span className="text-sm text-slate-600">{TEXTO_CONDICION_PAGO[item.condicionPago]}</span>;
            case "cobrar":
              return (
                <span
                  className={`text-sm font-semibold ${item.montoACobrar > 0 ? "text-slate-800" : "text-slate-400"}`}
                >
                  {item.condicionPago === "ANTICIPADO"
                    ? "Anticipado"
                    : item.montoACobrar > 0
                      ? formatearPesos(item.montoACobrar)
                      : "—"}
                </span>
              );
            case "acciones":
              return (
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="flat"
                    color="primary"
                    startContent={<PackageCheck size={14} aria-hidden />}
                    isDisabled={!puedeEscribir}
                    onPress={() => setParaLocal(item)}
                    aria-label={`Entregar en el local ${item.numero}`}
                  >
                    Entregar en el local
                  </Button>
                </div>
              );
            default:
              return null;
          }
        }}
      />
      {!esRetiro && (
        <ArmarCargaModal pedidos={paraArmar} onClose={() => setParaArmar([])} />
      )}
      {esRetiro && <EntregarEnLocalModal pedido={paraLocal} onClose={() => setParaLocal(null)} />}
    </>
  );
}
