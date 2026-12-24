"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input, Select, SelectItem, addToast } from "@heroui/react";
import { CheckCircle2, Copy, Info, Plug, Radar, Scale, Trash2 } from "lucide-react";
import { PanelBalanzaSimulada } from "@/components/balanza/PanelBalanzaSimulada";
import {
  crearConexion,
  detectarBalanza,
  TEXTO_MOTIVO,
  type Conexion,
  type EstadoConexion,
} from "@/lib/balanza/conexion";
import { textoKilos } from "@/lib/balanza/lectores";
import { errorEnDatos, perfilDe, PERFILES, type DatosBalanza, type IdPerfil } from "@/lib/balanza/perfiles";
import {
  borrarPreferencias,
  estaHabilitada,
  guardarPreferencias,
  huella,
  leerPreferencias,
} from "@/lib/balanza/preferencias";
import { buscarPuerto, idPuerto, obtenerSerial, pedirPuerto } from "@/lib/balanza/puertos";
import { activarSimulacion, simulacionActiva, simulacionDisponible } from "@/lib/balanza/simulador";
import { PruebaDePeso } from "./PruebaDePeso";
import { ToggleRow, VentasSection } from "./VentasPrimitives";

const MAXIMO_MENSAJES = 12;
const VELOCIDADES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

const enHex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
const enTexto = (bytes: number[]) =>
  bytes.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : "·")).join("");

function textoLectura(c: EstadoConexion): string {
  if (c.estado === "conectando") return "Conectando…";
  if (c.estado === "sin_conexion") return c.motivo ? TEXTO_MOTIVO[c.motivo] : "Sin conexión.";
  const l = c.lectura;
  if (l?.tipo === "negativo") return "Menos de cero";
  if (l?.tipo === "tara") return "Tiene una tara cargada";
  if (!l || l.gramos === null) return "Pesando…";
  return `${textoKilos(l.gramos)} kg · ${l.estable ? "estable" : "pesando…"}`;
}

/** Select chico con opciones fijas. */
function Opcion<T extends string | number>({
  label,
  valor,
  opciones,
  onCambio,
}: {
  label: string;
  valor: T;
  opciones: readonly (readonly [T, string])[];
  onCambio: (v: T) => void;
}) {
  return (
    <Select
      label={label}
      size="sm"
      variant="bordered"
      disallowEmptySelection
      selectedKeys={[String(valor)]}
      onSelectionChange={(claves) => {
        const elegida = opciones.find(([v]) => String(v) === String([...claves][0]));
        if (elegida) onCambio(elegida[0]);
      }}
    >
      {opciones.map(([v, texto]) => (
        <SelectItem key={String(v)}>{texto}</SelectItem>
      ))}
    </Select>
  );
}

function Numero({
  label,
  valor,
  onCambio,
}: {
  label: string;
  valor: number;
  onCambio: (n: number) => void;
}) {
  return (
    <Input
      label={label}
      size="sm"
      variant="bordered"
      type="number"
      value={Number.isNaN(valor) ? "" : String(valor)}
      onValueChange={(v) => onCambio(v === "" ? NaN : Number(v))}
    />
  );
}

/** "Balanza de esta computadora" (SPEC-VENT-002, D11 a D14 y PD18). */
export function BalanzaComputadora() {
  // El servidor no sabe qué tiene este navegador: se decide después de montar
  const [listo, setListo] = useState(false);
  const [simulada, setSimulada] = useState(false);
  const [datos, setDatos] = useState<DatosBalanza>(PERFILES[0].datos);
  const [puerto, setPuerto] = useState<PuertoSerie | null>(null);
  const [idGuardado, setIdGuardado] = useState<string | null>(null);
  const [habilitada, setHabilitada] = useState(false);
  const [estado, setEstado] = useState<EstadoConexion | null>(null);
  const [mensajes, setMensajes] = useState<number[][]>([]);
  const [detectando, setDetectando] = useState<string | null>(null);
  const conexionRef = useRef<Conexion | null>(null);

  const cargar = () => {
    const guardadas = leerPreferencias();
    setSimulada(simulacionActiva());
    setDatos(guardadas?.datos ?? PERFILES[0].datos);
    setIdGuardado(guardadas?.puerto ?? null);
    setHabilitada(estaHabilitada(guardadas));
    setPuerto(null);
    setListo(true);
    const serial = obtenerSerial();
    if (serial && guardadas) {
      buscarPuerto(serial, guardadas.puerto)
        .then((p) => montado.current && setPuerto(p))
        .catch(() => undefined);
    }
  };
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    cargar();
    return () => {
      montado.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const errorDatos = errorEnDatos(datos);
  const clave = JSON.stringify(datos);
  const ocupadaDetectando = detectando !== null;

  // La conexión sigue a los datos: cada cambio cierra y vuelve a abrir el puerto
  useEffect(() => {
    if (!puerto || errorDatos || ocupadaDetectando) return;
    const serial = obtenerSerial();
    if (!serial) return;
    let grupo: number[] = [];
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const conexion = crearConexion({
      datos: JSON.parse(clave) as DatosBalanza,
      obtenerPuerto: () => buscarPuerto(serial, idPuerto(puerto), puerto),
      alRecibir: (bytes) => {
        grupo.push(...bytes);
        clearTimeout(reloj);
        reloj = setTimeout(() => {
          const mensaje = grupo.slice(0, 64);
          grupo = [];
          setMensajes((previos) => [...previos, mensaje].slice(-MAXIMO_MENSAJES));
        }, 50);
      },
    });
    conexionRef.current = conexion;
    setMensajes([]);
    setEstado(conexion.leer());
    const soltar = conexion.suscribir(() => setEstado(conexion.leer()));
    return () => {
      soltar();
      clearTimeout(reloj);
      conexionRef.current = null;
      setEstado(null);
      void conexion.cerrar();
    };
  }, [puerto, clave, errorDatos, ocupadaDetectando]);

  /** Guarda sin la prueba: cualquier cambio obliga a repetirla (B5). */
  const cambiarDatos = (nuevos: DatosBalanza) => {
    setDatos(nuevos);
    setHabilitada(false);
    if (idGuardado && !errorEnDatos(nuevos)) {
      guardarPreferencias({ datos: nuevos, puerto: idGuardado, prueba: null });
    }
  };
  const cambiar = (parte: Partial<DatosBalanza>) => cambiarDatos({ ...datos, ...parte });

  const elegirPuerto = async () => {
    const serial = obtenerSerial();
    if (!serial) return;
    try {
      const elegido = await pedirPuerto(serial);
      if (!elegido) return;
      const id = idPuerto(elegido);
      setPuerto(elegido);
      // Los puertos que no son USB tienen todos la misma identificación
      if (id !== idGuardado || (puerto && elegido !== puerto)) {
        setIdGuardado(id);
        setHabilitada(false);
        if (!errorDatos) guardarPreferencias({ datos, puerto: id, prueba: null });
      }
    } catch {
      addToast({
        title: "Error",
        description: "El navegador no dejó elegir el puerto.",
        color: "danger",
      });
    }
  };

  const detectar = async () => {
    if (!puerto) return;
    setDetectando("");
    const resultado = await detectarBalanza(puerto, (nombre) => {
      if (montado.current) setDetectando(nombre);
    });
    if (!montado.current) return;
    setDetectando(null);
    if (resultado.tipo === "encontrada") {
      cambiarDatos(resultado.datos);
      addToast({
        title: "Balanza encontrada",
        description: `Contesta como ${perfilDe(resultado.datos.perfil).nombre}. Falta la prueba de peso.`,
        color: "success",
      });
    } else {
      addToast({
        title: "No se detectó la balanza",
        description:
          resultado.tipo === "ocupado"
            ? TEXTO_MOTIVO.ocupado
            : "Ningún modelo conocido contestó. Revisá el cable y que esté encendida, o cargá los datos del manual en “Otra, por texto”.",
        color: "warning",
      });
    }
  };

  const aprobar = () => {
    if (!idGuardado) return;
    const guardado = guardarPreferencias({
      datos,
      puerto: idGuardado,
      prueba: huella(datos, idGuardado),
    });
    setHabilitada(guardado);
    addToast(
      guardado
        ? { title: "Balanza habilitada", description: "Ya se puede usar en las ventas de esta computadora.", color: "success" }
        : { title: "Error", description: "El navegador no dejó guardar la configuración.", color: "danger" },
    );
  };

  const quitar = () => {
    borrarPreferencias();
    cargar();
  };

  const copiar = async () => {
    const texto = mensajes.map((m) => `${enHex(m)} | ${enTexto(m)}`).join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      addToast({ title: "Copiado", description: "Se copiaron los mensajes.", color: "success" });
    } catch {
      addToast({ title: "Error", description: "No se pudo copiar.", color: "danger" });
    }
  };

  if (!listo) return null;

  const perfil = perfilDe(datos.perfil);
  const hayWebSerial = obtenerSerial() !== null;

  return (
    <VentasSection title="Balanza de esta computadora" icon={Scale}>
      <p className="px-1 pb-1 text-xs text-slate-500 leading-relaxed">
        Lee el peso directo de una balanza conectada por cable. Se guarda solo en este navegador. Es
        aparte de las etiquetas con código de barras.
      </p>

      {simulacionDisponible() && (
        <ToggleRow
          icon={Scale}
          title="Usar una balanza simulada"
          description="Solo aparece en desarrollo"
          isSelected={simulada}
          isDisabled={ocupadaDetectando}
          onValueChange={(activa) => {
            activarSimulacion(activa);
            borrarPreferencias();
            cargar();
          }}
        />
      )}
      {simulada && <PanelBalanzaSimulada />}

      {!hayWebSerial ? (
        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <Info size={14} className="shrink-0 mt-0.5" />
          Este navegador no puede leer una balanza. Usá Chrome o Edge en una computadora. Mientras
          tanto, en las ventas el peso se escribe a mano.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p
                data-testid="balanza-habilitada"
                className={`flex items-center gap-1.5 text-sm font-bold ${habilitada ? "text-emerald-700" : "text-slate-700"}`}
              >
                {habilitada && <CheckCircle2 size={15} />}
                {habilitada
                  ? "Habilitada para las ventas"
                  : idGuardado
                    ? "Falta la prueba de peso"
                    : "Sin configurar"}
              </p>
              <p data-testid="balanza-lectura" className="text-xs text-slate-500">
                {ocupadaDetectando
                  ? `Probando ${detectando}…`
                  : estado
                    ? textoLectura(estado)
                    : idGuardado && !puerto
                      ? TEXTO_MOTIVO.permiso
                      : "Conectá la balanza y elegí su puerto."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className="bg-[#0066ff] text-white font-semibold"
                startContent={<Plug size={14} />}
                isDisabled={ocupadaDetectando}
                onPress={elegirPuerto}
              >
                {puerto ? "Cambiar puerto" : "Conectar balanza"}
              </Button>
              {puerto && (
                <Button
                  size="sm"
                  variant="bordered"
                  startContent={!ocupadaDetectando && <Radar size={14} />}
                  isLoading={ocupadaDetectando}
                  onPress={detectar}
                >
                  Detectar
                </Button>
              )}
              {idGuardado && (
                <Button
                  size="sm"
                  variant="light"
                  color="danger"
                  startContent={<Trash2 size={14} />}
                  isDisabled={ocupadaDetectando}
                  onPress={quitar}
                >
                  Quitar
                </Button>
              )}
            </div>
          </div>

          {puerto && !ocupadaDetectando && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                <Opcion<IdPerfil>
                  label="Modelo"
                  valor={datos.perfil}
                  opciones={PERFILES.map((p) => [p.id, p.sinConfirmar ? `${p.nombre} (sin confirmar)` : p.nombre])}
                  onCambio={(id) => cambiarDatos(perfilDe(id).datos)}
                />
                <Opcion
                  label="Velocidad"
                  valor={datos.baudRate}
                  opciones={VELOCIDADES.map((v) => [v, String(v)])}
                  onCambio={(baudRate) => cambiar({ baudRate })}
                />
                {datos.perfil === "cuora" && (
                  <Opcion
                    label="Dirección"
                    valor={datos.direccion ?? 0}
                    opciones={[0, 1, 2, 3].map((d) => [d, String(d)])}
                    onCambio={(direccion) => cambiar({ direccion })}
                  />
                )}
              </div>

              {perfil.sinConfirmar && (
                <p className="text-xs text-amber-800">
                  Este modelo está <strong>sin confirmar</strong>: todavía no se probó con una
                  balanza real. Controlá bien los pesos.
                </p>
              )}

              <details className="rounded-2xl border border-slate-100 px-4 py-3" open={datos.perfil === "texto"}>
                <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                  Datos avanzados
                </summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-3">
                  <Opcion
                    label="Bits de datos"
                    valor={datos.dataBits}
                    opciones={[[8, "8"], [7, "7"]]}
                    onCambio={(dataBits) => cambiar({ dataBits })}
                  />
                  <Opcion
                    label="Paridad"
                    valor={datos.parity}
                    opciones={[["none", "Ninguna"], ["even", "Par"], ["odd", "Impar"]]}
                    onCambio={(parity) => cambiar({ parity })}
                  />
                  <Opcion
                    label="Bits de parada"
                    valor={datos.stopBits}
                    opciones={[[1, "1"], [2, "2"]]}
                    onCambio={(stopBits) => cambiar({ stopBits })}
                  />
                  <Opcion
                    label="Unidad"
                    valor={datos.unidad}
                    opciones={[["kg", "Kilos"], ["g", "Gramos"]]}
                    onCambio={(unidad) => cambiar({ unidad })}
                  />
                  <Numero
                    label="Decimales sin coma"
                    valor={datos.decimales}
                    onCambio={(decimales) => cambiar({ decimales })}
                  />
                  {datos.perfil === "texto" && (
                    <>
                      <Numero
                        label="El peso empieza en"
                        valor={datos.desde ?? NaN}
                        onCambio={(desde) => cambiar({ desde })}
                      />
                      <Numero
                        label="Largo del peso"
                        valor={datos.largo ?? NaN}
                        onCambio={(largo) => cambiar({ largo })}
                      />
                      <Input
                        label="Pedido (hexadecimal)"
                        size="sm"
                        variant="bordered"
                        placeholder="Vacío si manda sola"
                        value={datos.pedidoPropio ?? ""}
                        onValueChange={(pedidoPropio) => cambiar({ pedidoPropio })}
                      />
                    </>
                  )}
                </div>
                {errorDatos && (
                  <p role="alert" className="pt-2 text-xs font-semibold text-red-600">
                    {errorDatos}
                  </p>
                )}
              </details>

              <details className="rounded-2xl border border-slate-100 px-4 py-3">
                <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                  Ver lo que manda la balanza
                </summary>
                <div className="pt-3 space-y-2">
                  <pre
                    data-testid="balanza-mensajes"
                    className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100"
                  >
                    {mensajes.length
                      ? mensajes.map((m) => `${enHex(m)}  |  ${enTexto(m)}`).join("\n")
                      : "Todavía no llegó nada."}
                  </pre>
                  <Button
                    size="sm"
                    variant="bordered"
                    startContent={<Copy size={14} />}
                    isDisabled={!mensajes.length}
                    onPress={copiar}
                  >
                    Copiar
                  </Button>
                </div>
              </details>

              {!habilitada && !errorDatos && (
                <PruebaDePeso
                  // Otro dato u otro puerto: la prueba empieza de nuevo
                  key={`${clave}|${idGuardado}`}
                  leer={() => conexionRef.current?.leer() ?? null}
                  onAprobada={aprobar}
                />
              )}
            </>
          )}
        </div>
      )}
    </VentasSection>
  );
}
