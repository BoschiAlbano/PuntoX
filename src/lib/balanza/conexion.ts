/**
 * Conexión con la balanza (SPEC-VENT-002 §7.2): abre el puerto, pide el peso, se
 * reconecta y cierra. Solo envía pedidos de peso (PD12).
 */
import { crearEstabilizador, crearLector, type Lectura } from "./lectores";
import { DIRECCIONES_CUORA, pedidoDe, perfilDe, PERFILES, type DatosBalanza } from "./perfiles";

/** Un pedido por vez, cada 300 ms (PD11). */
const MS_ENTRE_PEDIDOS = 300;
const MS_RESPUESTA = 500;
/** Lo que se espera a una respuesta tardía, para descartarla. */
const MS_TARDIA = 200;
/** Balanzas que mandan solas: tiempo máximo sin noticias. */
const MS_SIN_PEDIDO = 1500;
const MS_SILENCIO = 100;
const MS_REINTENTO = 2000;
const FALLOS_MAXIMOS = 3;

export type Motivo = "permiso" | "ocupado" | "desconectada" | "sin_respuesta";

export const TEXTO_MOTIVO: Record<Motivo, string> = {
  permiso: "No se encontró la balanza. Revisá el cable y tocá “Conectar balanza”.",
  // El navegador no dice por qué falló (PD17)
  ocupado:
    "No se pudo abrir el puerto. Puede que lo esté usando otra pestaña de PuntoX, Qendra u otro programa: cerralo y probá de nuevo.",
  desconectada: "Se cortó la conexión con la balanza. Revisá el cable.",
  sin_respuesta:
    "La balanza no contesta. Revisá que esté encendida y que el modelo y la velocidad sean los correctos.",
};

export interface LecturaBalanza {
  tipo: Lectura["tipo"];
  /** Solo con `tipo: "peso"`. */
  gramos: number | null;
  estable: boolean;
  /** Cuándo llegó. */
  en: number;
}

export interface EstadoConexion {
  estado: "conectando" | "leyendo" | "sin_conexion";
  motivo: Motivo | null;
  lectura: LecturaBalanza | null;
}

const esperar = (ms: number) => new Promise<void>((listo) => setTimeout(listo, ms));

/**
 * Un puerto se abre una sola vez por página: cada uso espera a que el anterior
 * termine de cerrar (al pasar de la venta a la configuración, por ejemplo).
 */
let turno: Promise<unknown> = Promise.resolve();
function enTurno<T>(tarea: () => Promise<T>): Promise<T> {
  const resultado = turno.then(tarea);
  turno = resultado.catch(() => undefined);
  return resultado;
}

interface Canal {
  enviar(bytes: number[]): Promise<void>;
  cerrar(): Promise<void>;
}

async function abrirCanal(
  puerto: PuertoSerie,
  { baudRate, dataBits, parity, stopBits }: DatosBalanza,
  alRecibir: (bytes: Uint8Array) => void,
  alCaer: () => void,
): Promise<Canal> {
  await puerto.open({ baudRate, dataBits, parity, stopBits });
  let cerrando = false;
  let lector: ReadableStreamDefaultReader<Uint8Array> | null = null;

  const lectura = (async () => {
    // Un error de paridad o de trama entrega un `readable` nuevo; perder el equipo, no
    while (puerto.readable && !cerrando) {
      lector = puerto.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await lector.read();
          if (done) return;
          if (value?.length) alRecibir(value);
        }
      } catch {
        await esperar(20);
      } finally {
        lector.releaseLock();
      }
    }
  })().finally(() => {
    if (!cerrando) alCaer();
  });

  return {
    async enviar(bytes) {
      const escritor = puerto.writable?.getWriter();
      if (!escritor) return;
      try {
        const envio = escritor.write(new Uint8Array(bytes)).catch(() => undefined);
        await Promise.race([envio, esperar(MS_RESPUESTA)]);
      } finally {
        escritor.releaseLock();
      }
    },
    async cerrar() {
      cerrando = true;
      await lector?.cancel().catch(() => undefined);
      await lectura;
      await puerto.writable?.abort().catch(() => undefined);
      await puerto.close().catch(() => undefined);
    },
  };
}

/** Lector con el corte por silencio incorporado. */
function crearEscucha(datos: DatosBalanza, alLeer: (l: Lectura) => void) {
  const lector = crearLector(perfilDe(datos.perfil).protocolo, datos);
  let reloj: ReturnType<typeof setTimeout> | undefined;
  return {
    recibir(bytes: Uint8Array) {
      clearTimeout(reloj);
      lector.recibir(bytes).forEach(alLeer);
      reloj = setTimeout(() => lector.silencio().forEach(alLeer), MS_SILENCIO);
    },
    reiniciar() {
      clearTimeout(reloj);
      lector.reiniciar();
    },
  };
}

export interface OpcionesConexion {
  datos: DatosBalanza;
  /** Se vuelve a pedir en cada intento: al enchufar de nuevo, el puerto es otro. */
  obtenerPuerto: () => Promise<PuertoSerie | null>;
  /** Bytes tal como llegan, para "Ver lo que manda la balanza". */
  alRecibir?: (bytes: Uint8Array) => void;
}

export function crearConexion({ datos, obtenerPuerto, alRecibir }: OpcionesConexion) {
  let estado: EstadoConexion = { estado: "conectando", motivo: null, lectura: null };
  const oyentes = new Set<() => void>();
  const cambiar = (nuevo: EstadoConexion) => {
    estado = nuevo;
    oyentes.forEach((avisar) => avisar());
  };
  const sinConexion = (motivo: Motivo) => {
    if (activa && (estado.estado !== "sin_conexion" || estado.motivo !== motivo)) {
      cambiar({ estado: "sin_conexion", motivo, lectura: null });
    }
  };

  let activa = true;
  let despertar = () => {};
  /** Espera que se corta al cerrar, al caer el puerto o al llegar lo esperado. */
  const pausa = (ms: number) =>
    new Promise<void>((listo) => {
      const reloj = setTimeout(listo, ms);
      despertar = () => {
        clearTimeout(reloj);
        listo();
      };
    });

  const usarPuerto = async (puerto: PuertoSerie) => {
    const pedido = pedidoDe(datos);
    const mandaSola = pedido.length === 0;
    const estabilizar = crearEstabilizador();
    let caido = false;
    let esperando = mandaSola;
    let respondio = false;

    const escucha = crearEscucha(datos, (l) => {
      // Fuera de turno es la respuesta tardía a un pedido anterior
      if (!esperando || !activa) return;
      if (!mandaSola) esperando = false;
      const en = Date.now();
      cambiar({
        estado: "leyendo",
        motivo: null,
        lectura: {
          tipo: l.tipo,
          gramos: l.tipo === "peso" ? l.gramos : null,
          estable: l.tipo === "peso" && (l.estable ?? estabilizar(l.gramos, en)),
          en,
        },
      });
      respondio = true;
      despertar();
    });

    let canal: Canal;
    try {
      canal = await abrirCanal(
        puerto,
        datos,
        (bytes) => {
          alRecibir?.(bytes);
          escucha.recibir(bytes);
        },
        () => {
          caido = true;
          despertar();
        },
      );
    } catch {
      sinConexion("ocupado");
      return;
    }

    let fallos = 0;
    while (activa && !caido) {
      const inicio = Date.now();
      respondio = false;
      if (!mandaSola) {
        escucha.reiniciar();
        esperando = true;
        await canal.enviar(pedido);
      }
      if (!respondio && activa && !caido) await pausa(mandaSola ? MS_SIN_PEDIDO : MS_RESPUESTA);
      if (!activa || caido) break;

      if (respondio) {
        fallos = 0;
        if (!mandaSola) await pausa(Math.max(0, MS_ENTRE_PEDIDOS - (Date.now() - inicio)));
      } else {
        if (!mandaSola) esperando = false;
        fallos += 1;
        if (fallos >= FALLOS_MAXIMOS) sinConexion("sin_respuesta");
        if (!mandaSola) await pausa(MS_TARDIA);
      }
    }
    escucha.reiniciar();
    await canal.cerrar();
    if (caido) sinConexion("desconectada");
  };

  const final = enTurno(async () => {
    while (activa) {
      const puerto = await obtenerPuerto().catch(() => null);
      if (!activa) break;
      if (puerto) await usarPuerto(puerto);
      else sinConexion("permiso");
      if (activa) await pausa(MS_REINTENTO);
    }
  });

  return {
    leer: () => estado,
    suscribir(oyente: () => void) {
      oyentes.add(oyente);
      return () => void oyentes.delete(oyente);
    },
    /** Termina cuando el puerto quedó libre. */
    cerrar(): Promise<void> {
      activa = false;
      despertar();
      return final;
    },
  };
}

export type Conexion = ReturnType<typeof crearConexion>;

export type ResultadoDeteccion =
  | { tipo: "encontrada"; datos: DatosBalanza }
  | { tipo: "ninguna" }
  | { tipo: "ocupado" };

/** Prueba los perfiles en orden y para en el primero que contesta un peso (§7.3). */
export function detectarBalanza(
  puerto: PuertoSerie,
  alProbar: (nombre: string) => void = () => {},
): Promise<ResultadoDeteccion> {
  const candidatos = PERFILES.filter((p) => p.id !== "texto").flatMap((p) =>
    p.id === "cuora"
      ? DIRECCIONES_CUORA.map((direccion) => ({ nombre: p.nombre, datos: { ...p.datos, direccion } }))
      : [{ nombre: p.nombre, datos: p.datos }],
  );

  return enTurno(async () => {
    for (const { nombre, datos } of candidatos) {
      alProbar(nombre);
      let encontrada = false;
      let despertar = () => {};
      const escucha = crearEscucha(datos, (l) => {
        // "Inestable" es un solo byte en el protocolo A: no alcanza como prueba
        if (l.tipo === "inestable") return;
        encontrada = true;
        despertar();
      });
      let canal: Canal;
      try {
        canal = await abrirCanal(puerto, datos, escucha.recibir, () => despertar());
      } catch {
        return { tipo: "ocupado" };
      }
      for (let intento = 0; intento < 2 && !encontrada; intento++) {
        escucha.reiniciar();
        const respuesta = new Promise<void>((listo) => (despertar = listo));
        await canal.enviar(pedidoDe(datos));
        await Promise.race([respuesta, esperar(MS_RESPUESTA)]);
      }
      escucha.reiniciar();
      await canal.cerrar();
      if (encontrada) return { tipo: "encontrada", datos };
    }
    return { tipo: "ninguna" };
  });
}
