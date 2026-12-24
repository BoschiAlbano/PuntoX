/** La balanza en la venta (SPEC-VENT-002 §7.5): qué peso se puede cargar y cuál no. */
import { crearConexion, type Conexion, type EstadoConexion } from "./conexion";
import { estaHabilitada, leerPreferencias } from "./preferencias";
import { buscarPuerto, idPuerto, obtenerSerial, pedirPuerto } from "./puertos";

/** Un peso más viejo que esto no se carga (D10). */
const MS_VIGENCIA = 1000;

export interface EstadoBalanzaPos extends EstadoConexion {
  /** Habilitada en esta computadora. Si no, el POS queda con la carga manual (B6). */
  activa: boolean;
  /** Se cargó este peso y la balanza todavía no pasó por cero (D16). */
  usado: boolean;
}

const INACTIVA: EstadoBalanzaPos = {
  activa: false,
  usado: false,
  estado: "sin_conexion",
  motivo: null,
  lectura: null,
};

export type PesoTomado = { gramos: number } | { error: string };

export function crearBalanzaPos() {
  let estado = INACTIVA;
  let conexion: Conexion | null = null;
  let soltar = () => {};
  let elegido: PuertoSerie | null = null;
  const oyentes = new Set<() => void>();
  const cambiar = (nuevo: EstadoBalanzaPos) => {
    estado = nuevo;
    oyentes.forEach((avisar) => avisar());
  };

  const detener = async () => {
    const anterior = conexion;
    soltar();
    conexion = null;
    cambiar(INACTIVA);
    await anterior?.cerrar();
  };

  const iniciar = () => {
    void detener();
    const preferencias = leerPreferencias();
    const serial = obtenerSerial();
    if (!serial || !estaHabilitada(preferencias)) return;

    const nueva = crearConexion({
      datos: preferencias.datos,
      obtenerPuerto: () => buscarPuerto(serial, preferencias.puerto, elegido),
    });
    conexion = nueva;
    const copiar = () => {
      const actual = nueva.leer();
      const l = actual.lectura;
      const vacia = l?.tipo === "negativo" || (l?.tipo === "peso" && l.gramos === 0);
      cambiar({ ...actual, activa: true, usado: estado.usado && !vacia });
    };
    soltar = nueva.suscribir(copiar);
    copiar();
  };

  return {
    leer: () => estado,
    suscribir(oyente: () => void) {
      oyentes.add(oyente);
      return () => void oyentes.delete(oyente);
    },
    iniciar,
    detener,

    /** Desde un clic. Devuelve el aviso si el puerto elegido no sirve. */
    async conectar(): Promise<string | null> {
      const preferencias = leerPreferencias();
      const serial = obtenerSerial();
      if (!serial || !estaHabilitada(preferencias)) return null;
      const puerto = await pedirPuerto(serial);
      if (!puerto) return null;
      if (idPuerto(puerto) !== preferencias.puerto) {
        return "Ese puerto no es el de la balanza que se probó. Elegí otro o repetí la prueba en Configuración › Ventas.";
      }
      elegido = puerto;
      const { usado } = estado;
      iniciar();
      if (usado) cambiar({ ...estado, usado });
      return null;
    },

    /** El peso para cargar ahora, o por qué no (D10, D16, R21). `null`: sin balanza. */
    tomarPeso(): PesoTomado | null {
      if (!estado.activa) return null;
      const { lectura, usado } = estado;
      if (estado.estado !== "leyendo" || !lectura) {
        return { error: "Balanza sin conexión: escribí el peso." };
      }
      if (Date.now() - lectura.en >= MS_VIGENCIA) {
        return { error: "El peso de la balanza no está actualizado. Probá de nuevo o escribilo." };
      }
      if (lectura.tipo === "tara") {
        return { error: "La balanza tiene una tara cargada: escribí el peso." };
      }
      if (lectura.tipo === "negativo" || lectura.gramos === 0) {
        return { error: "La balanza está vacía: apoyá el producto o escribí el peso." };
      }
      if (usado) {
        return {
          error: "Ese peso ya se cargó. Vaciá la balanza y pesá de nuevo, o escribí el peso.",
        };
      }
      if (!lectura.estable || lectura.gramos === null) {
        return { error: "El peso todavía se está moviendo. Esperá a que diga “Estable”." };
      }
      return { gramos: lectura.gramos };
    },

    /** Se agregó un artículo con el peso de la balanza. */
    marcarUsado: () => cambiar({ ...estado, usado: true }),
  };
}

export type BalanzaPos = ReturnType<typeof crearBalanzaPos>;
