"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { esCodigoDeBarras, leerCantidad } from "@/lib/ventas/cantidadPos";
import type { Producto } from "@/lib/validations/producto.schema";
import type { OrigenPrecio } from "@/store/ventaStore";
import type { BalanzaPos } from "@/lib/balanza/balanzaPos";

export interface ArticuloEnEspera {
  producto: Producto;
  precioOverride?: number;
  origenPrecio?: OrigenPrecio;
}

export type FaseEspera = "vacio" | "buscando" | "en_espera";

/** Cómo terminó una búsqueda que no dejó un artículo en espera. */
export type ResultadoBusqueda = "directo" | "varios" | "ninguno" | "error";

export interface OpcionesEspera {
  /** Devuelve `false` si no pasó stock, límite u horario (R5). */
  onAgregar: (
    producto: Producto,
    cantidad: number,
    precioOverride?: number,
    origenPrecio?: OrigenPrecio,
    ingresadoPorBalanza?: boolean,
  ) => boolean;
  onBuscarCodigo: (codigo: string) => void;
  onAviso: (mensaje: string) => void;
  onVolverAlBuscador: () => void;
  /** Balanza de esta computadora; sin ella, el peso se escribe. */
  balanza?: Pick<BalanzaPos, "tomarPeso" | "marcarUsado">;
}

interface Estado {
  /** El que espera; durante una búsqueda lanzada desde el buscador, el anterior. */
  articulo: ArticuloEnEspera | null;
  buscando: boolean;
  /** Hay una búsqueda pendiente de respuesta. */
  enVuelo: boolean;
  /** Se descartó con la búsqueda en curso: la respuesta se ignora. */
  cancelada: boolean;
  texto: string;
  /** El cajero escribió: manda lo escrito y no la balanza (D9). */
  manual: boolean;
  /** Cantidad del que ya esperaba, para recuperarla si la búsqueda no trae otro. */
  textoPrevio: string;
  /** Lo confirmado con Enter mientras se buscaba: cantidades o códigos, en orden (PD4). */
  cola: string[];
  /** Cada cambio de `n` le pide el foco al campo. */
  foco: { n: number; seleccionar: boolean };
}

const INICIAL: Estado = {
  articulo: null,
  buscando: false,
  enVuelo: false,
  cancelada: false,
  texto: "",
  manual: false,
  textoPrevio: "",
  cola: [],
  foco: { n: 0, seleccionar: false },
};

const esPeso = (a: ArticuloEnEspera) => a.producto.TipoVenta === "PESO";
const valorInicial = (a: ArticuloEnEspera) => (esPeso(a) ? "" : "1");
const nombre = (a: ArticuloEnEspera) => a.producto.Descripcion || "el artículo";
/** Dígitos sueltos en el campo: un código que el lector todavía está escribiendo. */
const aMedioLeer = (texto: string) => (/^\d+$/.test(texto) ? texto : "");

/**
 * Estado del flujo fuera de React: cada acción lee el valor vigente, así no hay
 * closures viejas ni dos Enter seguidos que agreguen dos veces.
 */
function crearEspera(iniciales: OpcionesEspera) {
  let estado = INICIAL;
  let opciones = iniciales;
  /** Sube al descartar: anula lo que haya quedado diferido. */
  let generacion = 0;
  const oyentes = new Set<() => void>();

  const aplicar = (cambios: Partial<Estado>) => {
    estado = { ...estado, ...cambios };
    oyentes.forEach((avisar) => avisar());
  };

  const pedirFoco = (seleccionar: boolean) => ({ n: estado.foco.n + 1, seleccionar });

  /**
   * Corre después de que el buscador terminó con lo suyo: mientras está
   * buscando no acepta otro código.
   */
  const diferir = (tarea: () => void) => {
    const actual = generacion;
    queueMicrotask(() => {
      if (actual === generacion) tarea();
    });
  };

  const avisarNoCargados = (codigos: string[], motivo = "") => {
    const lista = codigos.filter(esCodigoDeBarras);
    const detalle = lista.length ? `No se cargaron los códigos: ${lista.join(", ")}.` : "";
    const mensaje = [motivo, detalle].filter(Boolean).join(" ");
    if (mensaje) opciones.onAviso(mensaje);
  };

  const lanzarBusqueda = (codigo: string, parcial: string) => {
    aplicar({
      articulo: null,
      buscando: true,
      enVuelo: true,
      texto: parcial,
      textoPrevio: "",
      foco: pedirFoco(false),
    });
    diferir(() => opciones.onBuscarCodigo(codigo));
  };

  /** No queda artículo: sigue con la cola de códigos o vuelve al buscador. */
  const quedarSinArticulo = (parcial: string) => {
    const cola = estado.cola.filter(esCodigoDeBarras);
    const [codigo, ...resto] = cola;
    if (codigo) {
      aplicar({ cola: resto });
      lanzarBusqueda(codigo, parcial);
    } else if (parcial) {
      // El lector está a mitad de un código: el campo sigue abierto hasta su Enter.
      aplicar({
        articulo: null,
        buscando: true,
        enVuelo: false,
        texto: parcial,
        textoPrevio: "",
        cola: [],
        foco: pedirFoco(false),
      });
    } else {
      aplicar({ ...INICIAL, foco: estado.foco });
      opciones.onVolverAlBuscador();
    }
  };

  const agregar = (a: ArticuloEnEspera, cantidad: number) =>
    opciones.onAgregar(a.producto, cantidad, a.precioOverride, a.origenPrecio);

  /** Enter siguiendo a la balanza. Devuelve `false` si no hay: se escribe a mano. */
  const cargarDesdeBalanza = (a: ArticuloEnEspera, anticipado: boolean): boolean => {
    const peso = opciones.balanza?.tomarPeso();
    if (!peso) return false;
    const seguirPesando = (motivo: string) => {
      const codigos = estado.cola;
      aplicar({ texto: "", manual: false, cola: [], foco: pedirFoco(true) });
      avisarNoCargados(codigos, motivo);
    };

    if (anticipado) {
      // El cajero todavía no vio el peso (R19)
      seguirPesando("Revisá el peso y presioná Enter.");
    } else if ("error" in peso) {
      seguirPesando(peso.error);
    } else if (
      opciones.onAgregar(a.producto, peso.gramos / 1000, a.precioOverride, a.origenPrecio, true)
    ) {
      opciones.balanza?.marcarUsado();
      quedarSinArticulo("");
    } else {
      seguirPesando("");
    }
    return true;
  };

  /**
   * Aplica un Enter sobre el artículo en espera. `parcial` es lo que queda en el
   * campo; `anticipado`, si se presionó antes de que apareciera el artículo.
   */
  const ejecutar = (entrada: string, parcial: string, anticipado = false) => {
    const a = estado.articulo;
    if (!a) return;
    if (esPeso(a) && !entrada && !estado.manual && cargarDesdeBalanza(a, anticipado)) return;

    /** El artículo sigue en espera y la cola se descarta. */
    const seguirEsperando = (texto: string, codigos: string[], motivo?: string) => {
      // Vacío después de un código: vuelve a seguir a la balanza (R20)
      aplicar({ texto, manual: !!texto, cola: [], foco: pedirFoco(true) });
      avisarNoCargados(codigos, motivo);
    };

    if (esCodigoDeBarras(entrada)) {
      const codigos = [entrada, ...estado.cola];
      if (esPeso(a)) {
        seguirEsperando("", codigos, `Falta el peso de "${nombre(a)}".`);
      } else if (agregar(a, 1)) {
        lanzarBusqueda(entrada, parcial);
      } else {
        seguirEsperando(valorInicial(a), codigos);
      }
      return;
    }

    const lectura = leerCantidad(entrada, a.producto.TipoVenta);
    if (lectura.tipo !== "cantidad") {
      seguirEsperando(entrada, estado.cola, lectura.tipo === "error" ? lectura.mensaje : "");
    } else if (agregar(a, lectura.valor)) {
      quedarSinArticulo(parcial);
    } else {
      seguirEsperando(entrada, estado.cola);
    }
  };

  /** `parcial`: lo que el lector dejó a medio escribir, nunca el valor inicial. */
  const procesarCola = (parcial: string) => {
    const { articulo, buscando, cola } = estado;
    if (!articulo || buscando || cola.length === 0) return;
    const [entrada, ...resto] = cola;
    aplicar({ cola: resto });
    // Un Enter con el campo vacío acepta el valor inicial.
    ejecutar(entrada || valorInicial(articulo), parcial, true);
  };

  const acciones = {
    setTexto: (texto: string) => aplicar({ texto, manual: true }),

    /** Botón "Usar la balanza" (D9). */
    usarBalanza: () => aplicar({ texto: "", manual: false, foco: pedirFoco(true) }),

    empezarBusqueda: () => {
      if (estado.buscando && estado.enVuelo) return;
      const nueva = !estado.buscando;
      aplicar({
        buscando: true,
        enVuelo: true,
        cancelada: false,
        foco: pedirFoco(false),
        ...(nueva && {
          texto: "",
          textoPrevio: estado.articulo ? estado.texto : "",
          cola: [],
        }),
      });
    },

    recibirArticulo: (nuevo: ArticuloEnEspera) => {
      if (estado.cancelada) return;
      const anterior = estado.articulo;
      const escrito = estado.buscando ? estado.texto : "";
      aplicar({
        articulo: nuevo,
        buscando: false,
        enVuelo: false,
        texto: escrito || valorInicial(nuevo),
        manual: !!escrito,
        textoPrevio: "",
        // Si ya venía escribiendo no se selecciona: se pisaría lo escrito.
        foco: pedirFoco(!escrito),
      });
      if (anterior) opciones.onAviso(`Se descartó "${nombre(anterior)}".`);
      if (estado.cola.length) diferir(() => procesarCola(aMedioLeer(escrito)));
    },

    terminarBusqueda: (resultado: ResultadoBusqueda) => {
      if (estado.cancelada) return aplicar({ cancelada: false });
      if (!estado.buscando || !estado.enVuelo) return;

      if (resultado === "directo") {
        const parcial = aMedioLeer(estado.texto);
        const cola = estado.cola.filter(esCodigoDeBarras);
        if (!estado.articulo) {
          aplicar({ cola });
          quedarSinArticulo(parcial);
          return;
        }
        aplicar({
          buscando: false,
          enVuelo: false,
          texto: parcial || estado.textoPrevio,
          manual: !!(parcial || estado.textoPrevio),
          textoPrevio: "",
          cola,
          foco: pedirFoco(!parcial),
        });
        if (cola.length) diferir(() => procesarCola(parcial));
        return;
      }

      const codigos = estado.cola;
      aplicar({
        buscando: false,
        enVuelo: false,
        texto: estado.articulo ? estado.textoPrevio : "",
        manual: !!estado.articulo && !!estado.textoPrevio,
        textoPrevio: "",
        cola: [],
      });
      avisarNoCargados(codigos);
      opciones.onVolverAlBuscador();
    },

    confirmar: () => {
      const entrada = estado.texto.trim();
      if (estado.buscando) {
        if (estado.enVuelo) {
          aplicar({ cola: [...estado.cola, entrada], texto: "" });
        } else if (esCodigoDeBarras(entrada)) {
          lanzarBusqueda(entrada, "");
        } else {
          aplicar({ texto: "" });
          quedarSinArticulo("");
        }
      } else if (estado.articulo) {
        ejecutar(entrada, "");
      } else {
        opciones.onVolverAlBuscador();
      }
    },

    descartar: () => {
      generacion += 1;
      const codigos = estado.cola;
      aplicar({
        ...INICIAL,
        cancelada: estado.cancelada || (estado.buscando && estado.enVuelo),
        foco: estado.foco,
      });
      avisarNoCargados(codigos);
      opciones.onVolverAlBuscador();
    },

    /** Hay algo sin confirmar: un artículo en espera o una búsqueda en curso. */
    hayPendiente: () => !!estado.articulo || estado.buscando,

    /** Se descartó con la búsqueda en curso: lo que devuelva no se usa. */
    busquedaCancelada: () => estado.cancelada,

    /** F10 con un artículo sin confirmar (§6.2). */
    avisarPendiente: () => {
      if (estado.articulo || estado.buscando) {
        opciones.onAviso("Confirmá o descartá el artículo en espera antes de cobrar.");
      }
    },
  };

  return {
    acciones,
    leer: () => estado,
    suscribir: (oyente: () => void) => {
      oyentes.add(oyente);
      return () => {
        oyentes.delete(oyente);
      };
    },
    actualizarOpciones: (nuevas: OpcionesEspera) => {
      opciones = nuevas;
    },
  };
}

/**
 * Artículo en espera del POS (SPEC-VENT-002, D4 a D6). No va al store porque no
 * tiene que sobrevivir a una recarga (PD1). Las acciones son estables.
 */
export function useArticuloEnEspera(opciones: OpcionesEspera) {
  const [espera] = useState(() => crearEspera(opciones));
  useLayoutEffect(() => {
    espera.actualizarOpciones(opciones);
  });
  const estado = useSyncExternalStore(espera.suscribir, espera.leer, espera.leer);

  const fase: FaseEspera = estado.buscando
    ? "buscando"
    : estado.articulo
      ? "en_espera"
      : "vacio";

  return {
    fase,
    articulo: estado.articulo,
    texto: estado.texto,
    manual: estado.manual,
    foco: estado.foco,
    ...espera.acciones,
  };
}

export type EsperaPos = ReturnType<typeof useArticuloEnEspera>;
