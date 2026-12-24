/**
 * Balanza simulada (SPEC-VENT-002, D13 y PD19): un puerto serie falso que contesta
 * byte por byte como cada perfil. Solo en desarrollo y en los tests: en producción
 * podría cargar pesos inventados en una venta.
 */
import { pedidoDe, perfilDe, type DatosBalanza } from "./perfiles";

const CLAVE_SIMULADA = "puntox_balanza_simulada";

/** Se resuelve al compilar: en producción siempre es `false`. */
export const simulacionDisponible = () => process.env.NODE_ENV !== "production";

export function simulacionActiva(): boolean {
  if (!simulacionDisponible()) return false;
  try {
    return localStorage.getItem(CLAVE_SIMULADA) === "1";
  } catch {
    return false;
  }
}

export function activarSimulacion(activa: boolean): void {
  if (!simulacionDisponible()) return;
  if (activa) localStorage.setItem(CLAVE_SIMULADA, "1");
  else localStorage.removeItem(CLAVE_SIMULADA);
}

const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
const conXor = (b: number[]) => [...b, b.reduce((a, x) => a ^ x, 0)];
const numero = (gramos: number, largo: number) =>
  gramos < 0
    ? `-${String(-gramos).padStart(largo - 1, "0")}`
    : String(gramos).padStart(largo, "0");

export interface EstadoSimulado {
  datos: DatosBalanza;
  gramos: number;
  estable: boolean;
  tara: number;
  /** Cable enchufado. */
  enchufada: boolean;
  /** Otro programa está usando el puerto. */
  ocupada: boolean;
  /** No contesta, aunque el puerto abra. */
  muda: boolean;
  demoraMs: number;
}

function responder(s: EstadoSimulado): number[] {
  const { gramos, estable } = s;
  switch (perfilDe(s.datos.perfil).protocolo) {
    case "cuora":
      return conXor([
        0x14,
        0x01,
        ...ascii(numero(gramos, 6) + (estable ? "e" : "i") + numero(s.tara, 6)),
      ]);
    case "systel-a":
      return estable ? conXor([0x02, ...ascii(numero(gramos, 6)), 0x03]) : [0x11];
    case "systel-b":
      return conXor(ascii(numero(gramos, 5) + (estable ? "e" : "i")));
    case "systel-c":
      return ascii(`\r${numero(gramos, 6)}`);
    case "systel-d":
      return [0x02, ...ascii(numero(gramos, 5)), 0x0d];
    case "texto":
      return ascii(`${" ".repeat(s.datos.desde ?? 0)}${numero(gramos, s.datos.largo ?? 6)}\r\n`);
  }
}

export function crearSerialSimulado(inicial: Partial<EstadoSimulado> = {}) {
  let estado: EstadoSimulado = {
    datos: perfilDe("cuora").datos,
    gramos: 0,
    estable: true,
    tara: 0,
    enchufada: true,
    ocupada: false,
    muda: false,
    demoraMs: 5,
    ...inicial,
  };
  /** Todo lo que la aplicación le envió, para comprobar que solo pide el peso. */
  const enviados: number[][] = [];
  const oyentes = new Set<() => void>();
  let permitido = false;

  let salida: ReadableStreamDefaultController<Uint8Array> | null = null;
  let readable: ReadableStream<Uint8Array> | null = null;
  let writable: WritableStream<Uint8Array> | null = null;
  let velocidad = 0;

  const contestar = () => {
    const destino = salida;
    if (estado.muda || velocidad !== estado.datos.baudRate) return;
    const bytes = responder(estado);
    // En dos pedazos, como puede llegar por un puerto real
    const corte = Math.ceil(bytes.length / 2);
    setTimeout(() => {
      if (!destino || destino !== salida) return;
      for (const p of [bytes.slice(0, corte), bytes.slice(corte)]) {
        if (p.length) destino.enqueue(new Uint8Array(p));
      }
    }, estado.demoraMs);
  };

  const cortar = () => {
    salida?.error(new DOMException("The device has been lost.", "NetworkError"));
    salida = null;
    readable = null;
    writable = null;
  };

  const puerto: PuertoSerie & { simulado: true } = {
    simulado: true,
    get readable() {
      return readable;
    },
    get writable() {
      return writable;
    },
    getInfo: () => ({}),
    async open({ baudRate }) {
      if (readable) throw new DOMException("The port is already open.", "InvalidStateError");
      if (!estado.enchufada || estado.ocupada) {
        throw new DOMException("Failed to open serial port.", "NetworkError");
      }
      velocidad = baudRate;
      readable = new ReadableStream({ start: (c) => void (salida = c) });
      writable = new WritableStream({
        write(bytes) {
          const pedido = [...bytes];
          enviados.push(pedido);
          if (pedido.join() === pedidoDe(estado.datos).join()) contestar();
        },
      });
    },
    async close() {
      salida = null;
      readable = null;
      writable = null;
    },
  };

  const serial: Serial = {
    requestPort: async () => {
      permitido = true;
      return puerto;
    },
    getPorts: async () => (permitido && estado.enchufada ? [puerto] : []),
  };

  return {
    serial,
    puerto,
    enviados,
    leer: () => estado,
    /** Cambia el peso, la estabilidad o el cable, como si se tocara la balanza. */
    poner(cambios: Partial<EstadoSimulado>) {
      estado = { ...estado, ...cambios };
      if (cambios.enchufada === false) cortar();
      oyentes.forEach((avisar) => avisar());
    },
    permitir: () => void (permitido = true),
    suscribir(oyente: () => void) {
      oyentes.add(oyente);
      return () => void oyentes.delete(oyente);
    },
  };
}

export type SerialSimulado = ReturnType<typeof crearSerialSimulado>;

let unico: SerialSimulado | null = null;
/** La de esta pestaña; sigue viva al pasar de la configuración a la venta. */
export function serialSimulado(): SerialSimulado {
  if (!unico) {
    unico = crearSerialSimulado();
    // El navegador recuerda el permiso; la simulada, también
    unico.permitir();
  }
  return unico;
}
