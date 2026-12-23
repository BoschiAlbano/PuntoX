"use client";

/**
 * "Cargas" (SPEC-PROV-008, D2, D3, §5.4): el listado de las hojas de carga por estado, con filtros por
 * fecha y zona. Cada carga lleva a su detalle.
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Chip, Input, Select, SelectItem } from "@heroui/react";
import { Eye } from "lucide-react";
import GenericCrud from "@/components/shared/GenericCrud";
import { formatearFechaHora } from "@/components/portal-proveedor/pedidos/tipos";
import { useZonasActivas } from "@/components/portal-proveedor/reparto/useReparto";
import {
  COLOR_ESTADO_CARGA,
  TEXTO_ESTADO_CARGA,
  formatearDia,
  type EstadoCarga,
  type FilaCarga,
  type FilaCargaRow,
} from "./tipos";
import { CARGAS_QUERY_KEY, URL_CARGAS } from "./useEntregas";

const aFilas = (data: unknown): FilaCargaRow[] =>
  Array.isArray(data) ? data.map((c: FilaCarga) => ({ ...c, Id: c.id })) : [];

const COLUMNAS = [
  { uid: "numero", name: "CARGA" },
  { uid: "fecha", name: "FECHA" },
  { uid: "estado", name: "ESTADO" },
  { uid: "zona", name: "ZONA" },
  { uid: "vehiculo", name: "VEHÍCULO Y CHOFER" },
  { uid: "paradas", name: "PARADAS" },
  { uid: "salida", name: "SALIÓ" },
  { uid: "acciones", name: "ACCIONES" },
];

/** Filtros por estado: "Todas" no manda nada; las abiertas son armadas y en curso. */
const FILTROS_ESTADO: { clave: string; texto: string; estados: EstadoCarga[] }[] = [
  { clave: "ABIERTAS", texto: "Abiertas", estados: ["ARMADO", "EN_CURSO"] },
  { clave: "ARMADO", texto: "Armadas", estados: ["ARMADO"] },
  { clave: "EN_CURSO", texto: "En curso", estados: ["EN_CURSO"] },
  { clave: "CERRADO", texto: "Cerradas", estados: ["CERRADO"] },
  { clave: "TODAS", texto: "Todas", estados: [] },
];

export function CargasLista() {
  const router = useRouter();
  const { data: zonas = [] } = useZonasActivas();
  const [estado, setEstado] = useState("ABIERTAS");
  const [fecha, setFecha] = useState("");
  const [zonaId, setZonaId] = useState<number | null>(null);
  const estados = FILTROS_ESTADO.find((f) => f.clave === estado)?.estados ?? [];

  return (
    <GenericCrud<FilaCargaRow>
      apiPath={URL_CARGAS}
      queryKey={CARGAS_QUERY_KEY}
      searchPlaceholder="Cargas"
      transformer={aFilas}
      columns={COLUMNAS}
      showNewButton={false}
      showEditInPreview={false}
      showBulkSoftDelete={false}
      getApiExtraParams={() => ({
        ...(estados.length > 0 ? { estado: estados.join(",") } : {}),
        ...(fecha ? { fecha } : {}),
        ...(zonaId !== null ? { zonaId } : {}),
      })}
      toolbarExtraContent={
        <div className="flex flex-wrap items-center gap-2">
          {FILTROS_ESTADO.map((f) => (
            <Button
              key={f.clave}
              size="sm"
              variant={estado === f.clave ? "solid" : "bordered"}
              color={estado === f.clave ? "primary" : "default"}
              aria-pressed={estado === f.clave}
              onPress={() => setEstado(f.clave)}
            >
              {f.texto}
            </Button>
          ))}
          <Input
            type="date"
            size="sm"
            variant="bordered"
            aria-label="Filtrar por fecha de la carga"
            className="w-44"
            value={fecha}
            onValueChange={setFecha}
          />
          {zonas.length > 0 && (
            <Select
              aria-label="Filtrar por zona"
              placeholder="Todas las zonas"
              size="sm"
              variant="bordered"
              className="w-48"
              selectedKeys={zonaId !== null ? [String(zonaId)] : []}
              onSelectionChange={(keys) => {
                const clave = [...keys][0];
                setZonaId(clave ? Number(clave) : null);
              }}
            >
              {zonas.map((z) => (
                <SelectItem key={String(z.id)}>{z.nombre}</SelectItem>
              ))}
            </Select>
          )}
        </div>
      }
      exportConfig={{
        filename: "cargas",
        columns: [
          { key: "Carga", header: "Carga" },
          { key: "Fecha", header: "Fecha" },
          { key: "Estado", header: "Estado" },
          { key: "Zona", header: "Zona" },
          { key: "Vehiculo", header: "Vehículo" },
          { key: "Chofer", header: "Chofer" },
          { key: "Paradas", header: "Paradas" },
        ],
        mapItem: (c) => ({
          Carga: c.numero,
          Fecha: formatearDia(c.fecha),
          Estado: TEXTO_ESTADO_CARGA[c.estado],
          Zona: c.zona?.nombre ?? "",
          Vehiculo: c.vehiculo ?? "",
          Chofer: c.chofer ?? "",
          Paradas: c.paradas,
        }),
      }}
      printConfig={{ title: "Cargas", orientation: "landscape" }}
      renderCell={(item, columnKey) => {
        switch (columnKey) {
          case "numero":
            return (
              <Link
                href={`/portal-proveedor/entregas/cargas/${item.id}`}
                className="font-bold text-[#0066FF] hover:underline"
              >
                N.º {item.numero}
              </Link>
            );
          case "fecha":
            return <span className="text-sm text-slate-600">{formatearDia(item.fecha)}</span>;
          case "estado":
            return (
              <Chip size="sm" variant="flat" color={COLOR_ESTADO_CARGA[item.estado]}>
                {TEXTO_ESTADO_CARGA[item.estado]}
              </Chip>
            );
          case "zona":
            return <span className="text-sm text-slate-600">{item.zona?.nombre ?? "—"}</span>;
          case "vehiculo":
            return (
              <div className="flex min-w-[140px] flex-col">
                <span className="text-sm text-slate-700">{item.vehiculo ?? "—"}</span>
                {item.chofer && <span className="text-[11px] text-slate-400">{item.chofer}</span>}
              </div>
            );
          case "paradas":
            return (
              <span className="text-sm text-slate-600">
                {item.paradas}
                {item.estado !== "CERRADO" && item.pendientes > 0 && (
                  <span className="text-[11px] text-slate-400"> ({item.pendientes} sin resultado)</span>
                )}
              </span>
            );
          case "salida":
            return <span className="text-sm text-slate-600">{formatearFechaHora(item.fechaSalida)}</span>;
          case "acciones":
            return (
              <div className="flex justify-center">
                <Button
                  size="sm"
                  variant="flat"
                  startContent={<Eye size={14} aria-hidden />}
                  onPress={() => router.push(`/portal-proveedor/entregas/cargas/${item.id}`)}
                  aria-label={`Ver la carga ${item.numero}`}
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
  );
}
