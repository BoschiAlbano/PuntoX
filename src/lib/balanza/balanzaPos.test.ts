/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearBalanzaPos, type BalanzaPos } from "./balanzaPos";
import { perfilDe } from "./perfiles";
import { guardarPreferencias, huella } from "./preferencias";
import { activarSimulacion, serialSimulado } from "./simulador";

const datos = perfilDe("cuora").datos;
const habilitar = (puerto = "simulada") =>
  guardarPreferencias({ datos, puerto, prueba: huella(datos, puerto) });
const avanzar = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sim = serialSimulado();
let balanza: BalanzaPos;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  activarSimulacion(true);
  sim.poner({ gramos: 0, estable: true, tara: 0, enchufada: true, muda: false });
  balanza = crearBalanzaPos();
});
afterEach(async () => {
  const fin = balanza.detener();
  await avanzar(1000);
  await fin;
  vi.useRealTimers();
});

const pesar = async (cambios: Parameters<typeof sim.poner>[0]) => {
  sim.poner(cambios);
  await avanzar(400);
};

describe("balanza en la venta", () => {
  it("sin configurar o sin la prueba queda inactiva (B5, B6)", async () => {
    balanza.iniciar();
    expect(balanza.leer().activa).toBe(false);
    expect(balanza.tomarPeso()).toBeNull();
    guardarPreferencias({ datos, puerto: "simulada", prueba: null });
    balanza.iniciar();
    await avanzar(500);
    expect(balanza.tomarPeso()).toBeNull();
  });

  it("solo entrega un peso estable, mayor a cero y reciente (D10)", async () => {
    habilitar();
    balanza.iniciar();
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("sin conexión") });
    await avanzar(400);
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("vacía") });
    await pesar({ gramos: 355, estable: false });
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("moviendo") });
    await pesar({ estable: true });
    expect(balanza.tomarPeso()).toEqual({ gramos: 355 });
    await pesar({ tara: 100 });
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("tara") });
    await pesar({ tara: 0 });
    sim.poner({ muda: true });
    await avanzar(1100);
    expect(balanza.leer().estado).toBe("leyendo");
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("actualizado") });
  });

  it("no entrega dos veces el mismo peso hasta pasar por cero (D16)", async () => {
    habilitar();
    balanza.iniciar();
    await pesar({ gramos: 355 });
    balanza.marcarUsado();
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("ya se cargó") });
    await pesar({ gramos: 500 });
    expect(balanza.tomarPeso()).toEqual({ error: expect.stringContaining("ya se cargó") });
    // Desenchufar no alcanza: el producto puede seguir apoyado
    await pesar({ enchufada: false });
    sim.poner({ enchufada: true });
    await avanzar(5000);
    expect(balanza.leer().usado).toBe(true);
    await pesar({ gramos: -20 });
    await pesar({ gramos: 500 });
    expect(balanza.tomarPeso()).toEqual({ gramos: 500 });
  });

  it("al detenerse queda inactiva y no sigue pidiendo", async () => {
    habilitar();
    balanza.iniciar();
    await avanzar(500);
    void balanza.detener();
    await avanzar(1000);
    const antes = sim.enviados.length;
    await avanzar(3000);
    expect(sim.enviados.length).toBe(antes);
    expect(balanza.leer().activa).toBe(false);
  });

  it("conectar con un puerto distinto del probado avisa y no lo usa (PD16)", async () => {
    habilitar("0403:6001");
    balanza.iniciar();
    await avanzar(300);
    expect(balanza.leer().motivo).toBe("permiso");
    expect(await balanza.conectar()).toMatch(/repetí la prueba/);
    await avanzar(3000);
    expect(balanza.leer().estado).toBe("sin_conexion");
  });
});
