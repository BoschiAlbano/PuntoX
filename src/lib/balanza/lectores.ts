/**
 * Lectores de balanza (SPEC-VENT-002 §7.3): de bytes a gramos, sin saber de qué
 * puerto vienen. Ante cualquier duda no devuelven un peso: nunca se adivina.
 */
export type Lectura =
  /** `estable: null`: el mensaje no lo dice; se decide por repetición. */
  | { tipo: "peso"; gramos: number; estable: boolean | null }
  /** La balanza avisa que se está moviendo, sin decir el peso. */
  | { tipo: "inestable" }
  /** Peso por debajo de cero: se levantó algo. */
  | { tipo: "negativo" }
  /** Tiene una tara cargada y no se sabe si el peso es neto o bruto (R21). */
  | { tipo: "tara" };

export type Protocolo = "systel-a" | "systel-b" | "systel-c" | "systel-d" | "cuora" | "texto";

export interface FormatoPeso {
  unidad: "kg" | "g";
  /** Decimales que tiene el número cuando no trae coma ni punto. */
  decimales: number;
  /** Solo "texto": dónde empieza el peso (desde 0) y cuántos caracteres ocupa. */
  desde?: number;
  largo?: number;
}

export interface Lector {
  /** Los bytes llegan en pedazos de cualquier tamaño. */
  recibir(bytes: Iterable<number>): Lectura[];
  /** Dejó de llegar: cierra los mensajes sin marca de final. */
  silencio(): Lectura[];
  reiniciar(): void;
}

const STX = 0x02;
const ETX = 0x03;
const CR = 0x0d;
const LF = 0x0a;
const INESTABLE_A = 0x11;
/** Más que cualquier mensaje conocido. */
const MAXIMO_PENDIENTE = 128;

const xor = (bytes: number[]) => bytes.reduce((a, b) => a ^ b, 0);
const aTexto = (bytes: number[]) => String.fromCharCode(...bytes);

/** Texto a gramos enteros (R16); `null` si no es un número. */
export function textoAGramos(texto: string, { unidad, decimales }: FormatoPeso): number | null {
  const partes = /^(-?)\s*(\d+)(?:[.,](\d+))?$/.exec(texto.trim());
  if (!partes) return null;
  const [, signo, entero, fraccion] = partes;
  const digitos = Number(entero + (fraccion ?? ""));
  const posiciones = fraccion?.length ?? decimales;
  const gramos = Math.round((digitos * (unidad === "kg" ? 1000 : 1)) / 10 ** posiciones);
  return signo && gramos > 0 ? -gramos : gramos;
}

function aLectura(texto: string, formato: FormatoPeso, estable: boolean | null): Lectura | null {
  const gramos = textoAGramos(texto, formato);
  if (gramos === null) return null;
  return gramos < 0 ? { tipo: "negativo" } : { tipo: "peso", gramos, estable };
}

/** Resultado de buscar un mensaje: cuánto se consumió y qué decía. `null`: falta más. */
type Paso = { usados: number; lectura: Lectura | null } | null;
type Buscar = (b: number[], formato: FormatoPeso, callo: boolean) => Paso;

/** `02` + peso + `03` + XOR. Se corta por las marcas: el largo varía (PD10). */
const systelA: Buscar = (b, formato) => {
  const inicio = b.findIndex((x) => x === STX || x === INESTABLE_A);
  if (inicio < 0) return b.length ? { usados: b.length, lectura: null } : null;
  if (b[inicio] === INESTABLE_A) return { usados: inicio + 1, lectura: { tipo: "inestable" } };

  const descartar = { usados: inicio + 1, lectura: null };
  const fin = b.indexOf(ETX, inicio + 1);
  if (fin < 0) return b.length - inicio > 12 ? descartar : null;
  if (fin + 1 >= b.length) return null;
  if (xor(b.slice(inicio, fin + 1)) !== b[fin + 1]) return descartar;
  return {
    usados: fin + 2,
    lectura: aLectura(aTexto(b.slice(inicio + 1, fin)), formato, true),
  };
};

/** Peso (5 a 7 caracteres) + `e`/`i` + XOR. */
const systelB: Buscar = (b, formato) => {
  for (let i = 0; i + 1 < b.length; i++) {
    const letra = String.fromCharCode(b[i]);
    if (letra !== "e" && letra !== "i") continue;
    for (let largo = Math.min(8, i); largo >= 5; largo--) {
      const cuerpo = b.slice(i - largo, i + 1);
      if (xor(cuerpo) !== b[i + 1]) continue;
      const lectura = aLectura(aTexto(cuerpo.slice(0, -1)), formato, letra === "e");
      if (lectura) return { usados: i + 2, lectura };
    }
  }
  return null;
};

/** `CR` + peso, sin marca de final: termina con otro `CR` o cuando deja de llegar. */
const systelC: Buscar = (b, formato, callo) => {
  const inicio = b.indexOf(CR);
  if (inicio < 0) return b.length ? { usados: b.length, lectura: null } : null;
  const siguiente = b.indexOf(CR, inicio + 1);
  if (siguiente < 0 && !callo) return null;
  const fin = siguiente < 0 ? b.length : siguiente;
  return {
    usados: fin,
    lectura: aLectura(aTexto(b.slice(inicio + 1, fin)), formato, null),
  };
};

/** `02` + 5 dígitos + `CR`; admite signo y separador. */
const systelD: Buscar = (b, formato) => {
  const inicio = b.indexOf(STX);
  if (inicio < 0) return b.length ? { usados: b.length, lectura: null } : null;
  const fin = b.indexOf(CR, inicio + 1);
  if (fin < 0) return b.length - inicio > 9 ? { usados: inicio + 1, lectura: null } : null;
  const texto = aTexto(b.slice(inicio + 1, fin));
  const completo = texto.replace(/\D/g, "").length >= 5;
  return { usados: fin + 1, lectura: completo ? aLectura(texto, formato, null) : null };
};

/** Dirección, función 1, peso (6), `e`/`i`, tara (6) y XOR. */
const LARGO_CUORA = 16;
const cuora: Buscar = (b, formato) => {
  for (let i = 0; i + LARGO_CUORA <= b.length; i++) {
    const trama = b.slice(i, i + LARGO_CUORA);
    const cuerpo = aTexto(trama.slice(2, -1));
    // La balanza contesta con su propia dirección: no se compara con la del pedido
    if (trama[1] !== 0x01 || !/^[-\d]\d{5}[ei]\d{6}$/.test(cuerpo)) continue;
    if (xor(trama.slice(0, -1)) !== trama[LARGO_CUORA - 1]) continue;
    const lectura: Lectura | null =
      Number(cuerpo.slice(7)) > 0
        ? { tipo: "tara" }
        : aLectura(cuerpo.slice(0, 6), formato, cuerpo[6] === "e");
    return { usados: i + LARGO_CUORA, lectura };
  }
  return null;
};

/** Un renglón de texto con el peso en una posición fija. */
const texto: Buscar = (b, formato, callo) => {
  let fin = b.findIndex((x) => x === CR || x === LF || x === ETX);
  if (fin < 0) {
    if (!callo || !b.length) return null;
    fin = b.length;
  }
  const renglon = aTexto(b.slice(0, fin).filter((x) => x !== STX));
  const desde = formato.desde ?? 0;
  const largo = formato.largo ?? 0;
  // Más corto de lo esperado: llegó cortado
  const completo = largo > 0 && renglon.length >= desde + largo;
  return {
    usados: Math.min(fin + 1, b.length),
    lectura: completo ? aLectura(renglon.slice(desde, desde + largo), formato, null) : null,
  };
};

const BUSCADORES: Record<Protocolo, Buscar> = {
  "systel-a": systelA,
  "systel-b": systelB,
  "systel-c": systelC,
  "systel-d": systelD,
  cuora,
  texto,
};

export function crearLector(protocolo: Protocolo, formato: FormatoPeso): Lector {
  const buscar = BUSCADORES[protocolo];
  let pendiente: number[] = [];

  const extraer = (callo: boolean) => {
    const lecturas: Lectura[] = [];
    for (let paso = buscar(pendiente, formato, callo); paso; ) {
      if (paso.lectura) lecturas.push(paso.lectura);
      pendiente = pendiente.slice(paso.usados);
      paso = pendiente.length ? buscar(pendiente, formato, callo) : null;
    }
    return lecturas;
  };

  return {
    recibir(bytes) {
      pendiente.push(...bytes);
      const lecturas = extraer(false);
      pendiente = pendiente.slice(-MAXIMO_PENDIENTE);
      return lecturas;
    },
    silencio() {
      const lecturas = extraer(true);
      pendiente = [];
      return lecturas;
    },
    reiniciar() {
      pendiente = [];
    },
  };
}

/** Como en el visor: 1200 g es "1,200". */
export const textoKilos = (gramos: number) => (gramos / 1000).toFixed(3).replace(".", ",");

/** Tiempo que un peso tiene que repetirse para darlo por estable. */
export const MS_ESTABLE = 500;

/** Decide la estabilidad cuando el mensaje no la informa. */
export function crearEstabilizador() {
  let gramos: number | null = null;
  let desde = 0;
  let ultima = 0;
  return (nuevo: number, ahora: number): boolean => {
    // Un hueco sin lecturas no cuenta como peso quieto
    if (nuevo !== gramos || ahora - ultima > 2 * MS_ESTABLE) {
      gramos = nuevo;
      desde = ahora;
    }
    ultima = ahora;
    return ahora - desde >= MS_ESTABLE;
  };
}
