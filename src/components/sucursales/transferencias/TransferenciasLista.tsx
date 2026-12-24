"use client";

/** Listado de transferencias de stock de la sucursal activa (SPEC-STOCK-001, D10, D15, §5.4). */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Chip, Select, SelectItem } from "@heroui/react";
import { ArrowRight, Eye, Info, Plus } from "lucide-react";
import GenericCrud from "@/components/shared/GenericCrud";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import {
  AVISO_UNA_SUCURSAL,
  COLOR_ESTADO,
  TEXTO_ESTADO,
  type EstadoTransferencia,
  type FilaTransferencia,
  type FilaTransferenciaRow,
} from "./tipos";
import {
  RUTA_TRANSFERENCIAS,
  TRANSFERENCIAS_QUERY_KEY,
  URL_TRANSFERENCIAS,
  useDestinos,
  useSesionTransferencias,
} from "./useTransferencias";

const aFilas = (data: unknown): FilaTransferenciaRow[] =>
  Array.isArray(data) ? data.map((t: FilaTransferencia) => ({ ...t, Id: t.id })) : [];

const COLUMNAS = [
  { uid: "numero", name: "NÚMERO" },
  { uid: "fecha", name: "FECHA" },
  { uid: "recorrido", name: "ORIGEN → DESTINO" },
  { uid: "articulos", name: "ARTÍCULOS" },
  { uid: "estado", name: "ESTADO" },
  { uid: "acciones", name: "ACCIONES" },
];

type Vista = "TODAS" | "ENVIADAS" | "RECIBIDAS" | "COMERCIO";
const VISTAS: { clave: Vista; texto: string; soloAdministrador?: boolean }[] = [
  { clave: "TODAS", texto: "Todas" },
  { clave: "ENVIADAS", texto: "Enviadas" },
  { clave: "RECIBIDAS", texto: "Recibidas" },
  { clave: "COMERCIO", texto: "Todas las sucursales", soloAdministrador: true },
];

const textoMarca = (t: FilaTransferencia) =>
  t.conDiferencias ? "Con diferencias" : t.diasPendiente !== null ? `Pendiente hace ${t.diasPendiente} días` : null;

export function TransferenciasLista() {
  const router = useRouter();
  const { sucursalId, esAdministrador, puedeEscribir } = useSesionTransferencias();
  const { data: destinos } = useDestinos();
  const [vista, setVista] = useState<Vista>("TODAS");
  const [estado, setEstado] = useState<EstadoTransferencia | null>(null);
  const [conDiferencias, setConDiferencias] = useState(false);
  const unaSola = destinos?.length === 0;

  if (sucursalId === null) return null;

  return (
    <div className="flex flex-col gap-3">
      {unaSola && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <Info size={16} aria-hidden /> {AVISO_UNA_SUCURSAL}
        </p>
      )}
      <GenericCrud<FilaTransferenciaRow>
        apiPath={URL_TRANSFERENCIAS}
        queryKey={TRANSFERENCIAS_QUERY_KEY}
        searchPlaceholder="Transferencias"
        transformer={aFilas}
        columns={COLUMNAS}
        // El botón propio va en la barra: el de GenericCrud, desactivado, habla del límite del plan
        showNewButton={false}
        showEditInPreview={false}
        showBulkSoftDelete={false}
        getApiExtraParams={() => ({
          // La API usa el header; acá separa la caché de cada sucursal
          sucursal: sucursalId,
          ...(vista === "ENVIADAS" || vista === "RECIBIDAS" ? { direccion: vista } : {}),
          ...(vista === "COMERCIO" ? { todas: true } : {}),
          ...(estado ? { estado } : {}),
          ...(conDiferencias ? { conDiferencias: true } : {}),
        })}
        toolbarExtraContent={
          <div className="flex flex-wrap items-center gap-2">
            {puedeEscribir && (
              <Button
                size="sm"
                className="bg-[#FF6100] font-bold text-white"
                startContent={<Plus size={14} aria-hidden />}
                isDisabled={!destinos?.length}
                onPress={() => router.push(`${RUTA_TRANSFERENCIAS}/nueva`)}
              >
                Nueva transferencia
              </Button>
            )}
            {VISTAS.filter((v) => esAdministrador || !v.soloAdministrador).map((v) => (
              <Button
                key={v.clave}
                size="sm"
                variant={vista === v.clave ? "solid" : "bordered"}
                color={vista === v.clave ? "primary" : "default"}
                aria-pressed={vista === v.clave}
                onPress={() => setVista(v.clave)}
              >
                {v.texto}
              </Button>
            ))}
            <Select
              aria-label="Filtrar por estado"
              placeholder="Todos los estados"
              size="sm"
              variant="bordered"
              className="w-44"
              selectedKeys={estado ? [estado] : []}
              onSelectionChange={(keys) => setEstado(([...keys][0] as EstadoTransferencia) ?? null)}
            >
              {(Object.keys(TEXTO_ESTADO) as EstadoTransferencia[]).map((e) => (
                <SelectItem key={e}>{TEXTO_ESTADO[e]}</SelectItem>
              ))}
            </Select>
            <Button
              size="sm"
              variant={conDiferencias ? "solid" : "bordered"}
              color={conDiferencias ? "warning" : "default"}
              aria-pressed={conDiferencias}
              onPress={() => setConDiferencias((v) => !v)}
            >
              Con diferencias
            </Button>
          </div>
        }
        exportConfig={{
          filename: "transferencias",
          columns: ["Número", "Fecha", "Origen", "Destino", "Artículos", "Estado", "Marca"].map((c) => ({
            key: c,
            header: c,
          })),
          mapItem: (t) => ({
            Número: t.numero,
            Fecha: formatearFechaHora(t.fechaEnvio ?? t.fechaCreacion),
            Origen: t.origen.nombre,
            Destino: t.destino.nombre,
            Artículos: t.articulos,
            Estado: TEXTO_ESTADO[t.estado],
            Marca: textoMarca(t) ?? "",
          }),
        }}
        printConfig={{ title: "Transferencias de stock", orientation: "landscape" }}
        renderCell={(t, columnKey) => {
          switch (columnKey) {
            case "numero":
              return (
                <Link href={`${RUTA_TRANSFERENCIAS}/${t.id}`} className="font-bold text-[#0066FF] hover:underline">
                  N.º {t.numero}
                </Link>
              );
            case "fecha":
              return (
                <span className="text-sm text-slate-600">{formatearFechaHora(t.fechaEnvio ?? t.fechaCreacion)}</span>
              );
            case "recorrido":
              return (
                <span className="flex min-w-[180px] flex-wrap items-center gap-1 text-sm text-slate-700">
                  {t.origen.nombre} <ArrowRight size={14} className="text-slate-400" aria-label="a" /> {t.destino.nombre}
                </span>
              );
            case "articulos":
              return <span className="text-sm text-slate-600">{t.articulos}</span>;
            case "estado": {
              const marca = textoMarca(t);
              return (
                <div className="flex flex-wrap items-center gap-1">
                  <Chip size="sm" variant="flat" color={COLOR_ESTADO[t.estado]}>
                    {TEXTO_ESTADO[t.estado]}
                  </Chip>
                  {marca && (
                    <Chip size="sm" variant="flat" color="warning">
                      {marca}
                    </Chip>
                  )}
                </div>
              );
            }
            case "acciones":
              return (
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="flat"
                    startContent={<Eye size={14} aria-hidden />}
                    onPress={() => router.push(`${RUTA_TRANSFERENCIAS}/${t.id}`)}
                    aria-label={`Ver la transferencia ${t.numero}`}
                  >
                    Ver
                  </Button>
                </div>
              );
            default:
              return null;
          }
        }}
      />
    </div>
  );
}
