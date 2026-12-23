import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearConexion, detectarBalanza, type Conexion } from "./conexion";
import { PERFILES, pedidoDe, perfilDe, type DatosBalanza } from "./perfiles";
import { crearSerialSimulado, simulacionActiva, simulacionDisponible } from "./simulador";
import { buscarPuerto, idPuerto, obtenerSerial, pedirPuerto } from "./puertos";

const avanzar = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const abiertas: Conexion[] = [];
function conectar(sim: ReturnType<typeof crearSerialSimulado>, datos: DatosBalanza = sim.leer().datos) {
  sim.permitir();
  const c = crearConexion({ datos, obtenerPuerto: () => buscarPuerto(sim.serial, "simulada") });
  abiertas.push(c);
  return c;
}

beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  const cierres = Promise.all(abiertas.splice(0).map((c) => c.cerrar()));
  await avanzar(1000);
  await cierres;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("conexión", () => {
  it.each(PERFILES.map((p) => [p.nombre, p] as const))("lee el peso: %s", async (_n, perfil) => {
    const datos = perfil.id === "texto" ? { ...perfil.datos, pedidoPropio: "05" } : perfil.datos;
    const sim = crearSerialSimulado({ datos, gramos: 355 });
    const c = conectar(sim);
    await avanzar(2000);
    expect(c.leer()).toMatchObject({
      estado: "leyendo",
      lectura: { tipo: "peso", gramos: 355, estable: true },
    });
    sim.poner({ gramos: 1200 });
    await avanzar(500);
    expect(c.leer().lectura?.gramos).toBe(1200);
    expect(new Set(sim.enviados.map(String))).toEqual(new Set([String(pedidoDe(datos))]));
  });

  it("se desconecta el cable y vuelve sola (B4)", async () => {
    const sim = crearSerialSimulado({ gramos: 100 });
    const c = conectar(sim);
    await avanzar(500);
    sim.poner({ enchufada: false });
    await avanzar(200);
    expect(c.leer()).toEqual({ estado: "sin_conexion", motivo: "desconectada", lectura: null });
    sim.poner({ enchufada: true });
    await avanzar(5000);
    expect(c.leer()).toMatchObject({ estado: "leyendo", lectura: { gramos: 100 } });
  });

  it("puerto ocupado: lo dice y se conecta cuando se libera (B9)", async () => {
    const sim = crearSerialSimulado({ ocupada: true });
    const c = conectar(sim);
    await avanzar(100);
    expect(c.leer()).toMatchObject({ estado: "sin_conexion", motivo: "ocupado" });
    sim.poner({ ocupada: false });
    await avanzar(2500);
    expect(c.leer().estado).toBe("leyendo");
  });

  it("si deja de contestar avisa, y se recupera", async () => {
    const sim = crearSerialSimulado({ gramos: 100 });
    const c = conectar(sim);
    await avanzar(500);
    sim.poner({ muda: true });
    await avanzar(3000);
    expect(c.leer()).toMatchObject({ estado: "sin_conexion", motivo: "sin_respuesta" });
    sim.poner({ muda: false });
    await avanzar(1000);
    expect(c.leer().estado).toBe("leyendo");
  });

  it("una respuesta tardía no se toma como la del pedido siguiente", async () => {
    const sim = crearSerialSimulado({ gramos: 100, demoraMs: 600 });
    const c = conectar(sim);
    await avanzar(5000);
    expect(sim.enviados.length).toBeGreaterThan(3);
    expect(c.leer().lectura).toBeNull();
  });

  it("cerrar y volver a abrir enseguida espera a que el puerto quede libre", async () => {
    const sim = crearSerialSimulado({ gramos: 100 });
    const primera = conectar(sim);
    await avanzar(400);
    void primera.cerrar();
    const segunda = conectar(sim);
    await avanzar(1000);
    expect(segunda.leer()).toMatchObject({ estado: "leyendo", motivo: null });
    const enviados = sim.enviados.length;
    void segunda.cerrar();
    await avanzar(3000);
    expect(sim.enviados.length).toBeLessThanOrEqual(enviados + 1);
    expect(sim.puerto.readable).toBeNull();
  });
});

describe("Detectar (B12)", () => {
  const detectar = async (sim: ReturnType<typeof crearSerialSimulado>) => {
    const resultado = detectarBalanza(sim.puerto);
    await avanzar(30_000);
    return resultado;
  };

  it.each([0, 1, 2, 3])("Cuora en la dirección %i: solo pedidos de peso de la Cuora", async (direccion) => {
    const datos = { ...perfilDe("cuora").datos, direccion };
    const sim = crearSerialSimulado({ datos, gramos: 0 });
    expect(await detectar(sim)).toEqual({ tipo: "encontrada", datos });
    for (const e of sim.enviados) expect(e).toEqual([e[0], 1, e[0] ^ 1]);
    expect(sim.puerto.readable).toBeNull();
  });

  it.each(PERFILES.filter((p) => p.protocolo !== "texto" && p.id !== "cuora"))(
    "encuentra $nombre",
    async ({ datos }) => {
      const sim = crearSerialSimulado({ datos, gramos: 355 });
      expect(await detectar(sim)).toEqual({ tipo: "encontrada", datos });
    },
  );

  it("nadie contesta, o el puerto está ocupado", async () => {
    const sim = crearSerialSimulado({ muda: true });
    expect(await detectar(sim)).toEqual({ tipo: "ninguna" });
    const pedidos = ["0,1,1", "1,1,0", "2,1,3", "3,1,2", "7", "7,7", "5", "87", "80"];
    expect([...new Set(sim.enviados.map(String))]).toEqual(pedidos);
    expect(await detectar(crearSerialSimulado({ ocupada: true }))).toEqual({ tipo: "ocupado" });
  });
});

describe("puertos", () => {
  const usb = (usbVendorId?: number, usbProductId?: number) =>
    ({ getInfo: () => ({ usbVendorId, usbProductId }) }) as unknown as PuertoSerie;

  it("identifica el puerto y no adivina entre dos iguales", async () => {
    const [a, b, com] = [usb(0x0403, 0x6001), usb(0x0403, 0x6001), usb()];
    expect([idPuerto(a), idPuerto(com)]).toEqual(["0403:6001", "com"]);
    const serial = (...p: PuertoSerie[]) => ({ getPorts: async () => p }) as unknown as Serial;
    expect(await buscarPuerto(serial(a, com), "0403:6001")).toBe(a);
    expect(await buscarPuerto(serial(a, b), "0403:6001")).toBeNull();
    expect(await buscarPuerto(serial(a, b), "0403:6001", b)).toBe(b);
    expect(await buscarPuerto(serial(com), "0403:6001")).toBeNull();
  });

  it("cerrar la ventana del navegador no es un error", async () => {
    const requestPort = async () => {
      throw new DOMException("No port selected", "NotFoundError");
    };
    expect(await pedirPuerto({ requestPort } as unknown as Serial)).toBeNull();
  });

  it("sin Web Serial devuelve null", () => {
    vi.stubGlobal("navigator", {});
    expect(obtenerSerial()).toBeNull();
  });

  it("la simulada no se puede activar en producción (PD19)", () => {
    vi.stubGlobal("localStorage", { getItem: () => "1" });
    vi.stubGlobal("navigator", {});
    expect(simulacionActiva()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(simulacionDisponible()).toBe(false);
    expect(simulacionActiva()).toBe(false);
    expect(obtenerSerial()).toBeNull();
  });
});
