/**
 * Pantallas del repartidor y de los cobros a rendir (SPEC-CALLE-003 §5.4, D5 a D11, PD12).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dibujar, simularApi } from "@/components/portal-proveedor/preventa/pruebas";
import { Cargas } from "./Cargas";
import { CobrarDeuda } from "./CobrarDeuda";
import { Gasto } from "./Gasto";
import { Marco } from "./Marco";
import { Parada } from "./Parada";
import { Rendicion } from "./Rendicion";
import { SoloPreventista } from "./SoloPreventista";

const { sesion, push, replace } = vi.hoisted(() => ({
  sesion: { permisos: [] as string[], pathname: "/calle/cargas" }, push: vi.fn(), replace: vi.fn(),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Id: 1, Nombre: "Distribuidora Sur" }, user: { Id: 7 }, roles: [{ Tipo: "EMPLEADO" }], permissions: sesion.permisos }),
}));
vi.mock("next/navigation", () => {
  const router = { push, replace };
  return { usePathname: () => sesion.pathname, useRouter: () => router };
});
vi.mock("@/lib/utils/achicarImagen", () => ({ achicarImagen: async (f: File) => f }));

const REPARTIDOR = ["calle_reparto:page", "calle_reparto:get", "calle_reparto:set"];
const PREVENTISTA = ["calle_preventa:page", "calle_preventa:get", "calle_preventa:set"];

const medios = { "/api/medios-pago": { habilitados: [1, 3, 5], porDefecto: { venta: 1, compra: 1 }, tarjetas: [], plataformas: [] } };
const parada = {
  paradaId: 80, orden: 1, pedido: { id: 3, numero: "PED-000003", numeroPedido: 3 }, cliente: { id: 10, nombre: "Almacén Don Pepe" },
  direccion: "Alsina 150", localidad: "Bahía Blanca", telefono: "291 455-5555", linkMaps: "https://maps.example/x",
  comprobante: { id: 500, numero: "00000025", tipo: "Factura A" }, bultos: 5, condicionPago: "CONTRA_ENTREGA", montoACobrar: 124630.5,
  notas: null, resultado: "PENDIENTE", horarioAtencion: "8 a 13",
  renglones: [{ detalleId: 1, articuloId: 1, descripcion: "Yerba 1 kg", unidad: "Unidad", cantidadFacturada: 5 }],
  carga: { id: 5, numero: 12, estado: "EN_CURSO" }, pedirComprobante: false,
};
const respuesta = {
  paradaId: 80, pedidoId: 3, estadoPedido: "ENTREGADO", notaCredito: null, pendientes: [], bajas: 0, cargaCerrada: false,
  cobro: { aplicadoId: 801, aplicado: 124630.5, excedenteId: null, excedente: 0 },
};
const enlace = { "POST /api/calle/cobros/801/enlace": { ruta: "/c/abc" }, "POST /api/calle/cobros/802/enlace": { ruta: "/c/def" } };
const elegir = (nombre: string) => userEvent.click(screen.getByRole("radio", { name: nombre }));
const boton = (nombre: string | RegExp) => screen.getByRole("button", { name: nombre });

beforeEach(() => {
  sesion.permisos = [...REPARTIDOR];
  sesion.pathname = "/calle/cargas";
  push.mockReset();
  replace.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("secciones (PD12)", () => {
  const secciones = () => {
    dibujar(<Marco>hola</Marco>);
    return within(screen.getByRole("navigation")).getAllByRole("link").map((l) => l.textContent);
  };
  it("el repartidor ve Cargas, Rendición y Más", () => expect(secciones()).toEqual(["Cargas", "Rendición", "Más"]));
  it("el preventista suma Rendición", () => {
    sesion.permisos = PREVENTISTA;
    expect(secciones()).toEqual(["Ruta", "Clientes", "Rendición", "Más"]);
  });
  it("con los dos roles, todo; y la parada marca Cargas", () => {
    sesion.permisos = [...PREVENTISTA, ...REPARTIDOR];
    sesion.pathname = "/calle/paradas/80";
    expect(secciones()).toEqual(["Ruta", "Clientes", "Cargas", "Rendición", "Más"]);
    expect(screen.getByRole("link", { name: "Cargas" })).toHaveAttribute("aria-current", "page");
  });
  it("quien solo reparte va de la ruta a sus cargas", () => {
    dibujar(<SoloPreventista>ruta</SoloPreventista>);
    expect(replace).toHaveBeenCalledWith("/calle/cargas");
    expect(screen.queryByText("ruta")).toBeNull();
  });
});

describe("Cargas", () => {
  const fila = { id: 5, numero: 12, fecha: "2026-12-29", estado: "ARMADO", vehiculo: "Kangoo", zona: "Centro", paradas: 2, pendientes: 2 };
  const hoja = {
    carga: { id: 5, numero: 12, fecha: "2026-12-29", estado: "ARMADO", deposito: { id: 2, nombre: "Casa Central" }, zona: { id: 1, nombre: "Centro" }, vehiculo: "Kangoo", chofer: "Pedro", observaciones: null, fechaSalida: null, fechaCierre: null },
    totalPorArticulo: [{ articuloId: 1, codigo: 1, descripcion: "Yerba 1 kg", rubro: null, ubicacion: "Pasillo 2", unidad: "Unidad", cantidad: 8 }],
    paradas: [parada, { ...parada, paradaId: 81, orden: 2, cliente: { id: 11, nombre: "Kiosco Sur" }, resultado: "ENTREGADO" }],
  };

  it("muestra qué cargar y las paradas en orden, y marca la salida", async () => {
    const { enviados } = simularApi({ "/api/calle/cargas/5": hoja, "/api/calle/cargas": { data: [fila] }, "PATCH /api/calle/cargas/5": { id: 5 } });
    dibujar(<Cargas elegida={null} />);
    expect(await screen.findByText("8 unidad")).toBeInTheDocument();
    const filas = within(screen.getByRole("list", { name: "Paradas" })).getAllByRole("link");
    expect(filas[0]).toHaveAttribute("href", "/calle/paradas/80");
    expect(filas[0]).toHaveTextContent(/Almacén Don Pepe.*Pendiente.*Cobrar \$124\.630,50/);
    expect(filas[1]).toHaveTextContent(/Kiosco Sur.*Entregado/);
    await userEvent.click(boton("Salí"));
    await userEvent.click(await screen.findByRole("button", { name: "Sí, salí" }));
    await waitFor(() => expect(enviados).toEqual([{ url: "/api/calle/cargas/5", metodo: "PATCH", cuerpo: { accion: "SALIR" } }]));
  });

  it("con varias, abre la que está en curso y deja elegir", async () => {
    const { fetchMock } = simularApi({ "/api/calle/cargas/6": hoja, "/api/calle/cargas": { data: [fila, { ...fila, id: 6, numero: 13, estado: "EN_CURSO" }] } });
    dibujar(<Cargas elegida={null} />);
    await screen.findByText("8 unidad");
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain("/api/calle/cargas/6");
    expect(screen.getByRole("link", { name: /N\.º 12/ })).toHaveAttribute("href", "/calle/cargas?carga=5");
  });

  it("sin cargas lo explica", async () => {
    simularApi({ "/api/calle/cargas": { data: [] } });
    dibujar(<Cargas elegida={null} />);
    expect(await screen.findByText("No tenés cargas")).toBeInTheDocument();
  });
});

describe("Parada", () => {
  const abrir = async (cambios: object = {}, otras: Record<string, unknown> = {}) => {
    const api = simularApi({
      ...otras, "/api/calle/paradas/80": { ...parada, ...cambios }, "PATCH /api/calle/paradas/80": respuesta, ...enlace, ...medios,
      // El orden lo pone el primero y el valor el último
      ...otras,
    });
    dibujar(<Parada id={80} />);
    await screen.findByRole("heading", { name: "Almacén Don Pepe" });
    return api;
  };

  it("da Llamar, WhatsApp y Google Maps solo si hay datos", async () => {
    await abrir();
    expect(screen.getByRole("link", { name: "Llamar" })).toHaveAttribute("href", "tel:2914555555");
    expect(screen.getByRole("link", { name: "Google Maps" })).toBeInTheDocument();
  });
  it("sin teléfono ni ubicación no muestra botones que no sirven", async () => {
    await abrir({ telefono: null, linkMaps: null });
    expect(screen.queryByRole("link", { name: /Llamar|WhatsApp|Google Maps/ })).toBeNull();
  });

  it("entregado: el monto viene cargado, y después comparte el recibo", async () => {
    const { enviados } = await abrir();
    expect(boton("Confirmar entrega")).toBeDisabled();
    await elegir("Entregado completo");
    expect(screen.getByLabelText("Efectivo")).toHaveValue("124630,5");
    await userEvent.click(boton("Confirmar entrega"));
    expect(await screen.findByText("Parada marcada")).toBeInTheDocument();
    expect(enviados[0].cuerpo).toEqual({
      clave: expect.any(String), resultado: "ENTREGADO", cobro: { monto: 124630.5, formasPago: [{ tipoPago: 1, monto: 124630.5 }] },
    });
    const compartir = await screen.findByRole("link", { name: "Compartir recibo" });
    expect(decodeURIComponent(compartir.getAttribute("href")!)).toBe(
      `https://wa.me/5492914555555?text=Hola Almacén Don Pepe, te compartimos tu recibo de pago de Distribuidora Sur: ${window.location.origin}/c/abc`,
    );
  });

  it("si paga una parte por transferencia, el efectivo sugerido baja; y avisa si cobra de más", async () => {
    const { enviados } = await abrir({ montoACobrar: 1000 });
    await elegir("Entregado completo");
    await userEvent.type(screen.getByLabelText("Transferencia"), "400");
    expect(screen.getByLabelText("Efectivo")).toHaveValue("600");
    await userEvent.clear(screen.getByLabelText("Efectivo"));
    await userEvent.type(screen.getByLabelText("Efectivo"), "700");
    expect(screen.getByText(/los \$100 restantes van a cuenta/)).toBeInTheDocument();
    await userEvent.click(boton("Confirmar entrega"));
    await waitFor(() => expect(enviados[0].cuerpo).toMatchObject({
      cobro: { monto: 1100, formasPago: [{ tipoPago: 1, monto: 700 }, { tipoPago: 5, monto: 400 }] },
    }));
  });

  it("parcial: el servidor dice cuánto cobrar por lo que se entregó", async () => {
    const { enviados } = await abrir({ recepcionTienda: { fecha: null, renglones: [{ detalleId: 1, cantidadRecibida: 4, motivo: "FALTANTE" }] } }, {
      "PATCH /api/calle/paradas/80?validar=true": { debe: 124630.5, notaCredito: 24630.5, aCobrar: 100000 },
    });
    // La tienda contó menos: abre en parcial con sus cantidades, y ya no puede ser "No entregado"
    expect(screen.getByRole("radio", { name: "Entregado parcial" })).toBeChecked();
    expect(screen.queryByRole("radio", { name: "No entregado" })).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("Efectivo")).toHaveValue("100000"));
    await userEvent.click(boton("Confirmar entrega"));
    await screen.findByText("Parada marcada");
    const marcada = enviados.find((e) => e.url === "/api/calle/paradas/80")!;
    expect(marcada.cuerpo).toMatchObject({
      resultado: "ENTREGADO_PARCIAL", renglones: [{ detalleId: 1, cantidadEntregada: 4, motivo: "FALTANTE" }], cobro: { monto: 100000 },
    });
  });

  it("no entregado pide el motivo y no cobra", async () => {
    const { enviados } = await abrir({ pedirComprobante: true });
    await elegir("No entregado");
    await userEvent.click(boton("Marcar no entregado"));
    expect(screen.getByRole("alert")).toHaveTextContent("Indicá por qué no se entregó");
    await elegir("Estaba cerrado");
    await userEvent.click(boton("Marcar no entregado"));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({
      clave: expect.any(String), resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO",
    }));
  });

  it("si el comercio pide foto o firma, no confirma sin ella; la foto va con los datos", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    const { fetchMock } = await abrir({ pedirComprobante: true });
    await elegir("Entregado completo");
    await userEvent.click(boton("Confirmar entrega"));
    expect(screen.getByRole("alert")).toHaveTextContent("Sacá una foto del remito firmado o pedí la firma");
    expect(boton("Firmar en pantalla")).toBeInTheDocument();
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "r.jpg", { type: "image/jpeg" })] } });
    await screen.findByAltText("Lo que se va a guardar");
    fetchMock.mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => respuesta }) as never);
    await userEvent.click(boton("Confirmar entrega"));
    await screen.findByText("Parada marcada");
    const form = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")![1]!.body as FormData;
    expect((form.get("foto") as File).name).toBe("r.jpg");
    expect(JSON.parse(String(form.get("datos")))).toMatchObject({ resultado: "ENTREGADO" });
  });

  it("un corte no borra lo cargado: queda fijo y reintenta con la misma clave", async () => {
    const { fetchMock, enviados } = await abrir({ montoACobrar: 1000 });
    await elegir("Entregado completo");
    const claves: string[] = [];
    fetchMock.mockImplementationOnce(async (_url, init) => {
      claves.push(JSON.parse(String(init!.body)).clave);
      throw new TypeError("Failed to fetch");
    });
    await userEvent.click(boton("Confirmar entrega"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No hay conexión");
    expect(screen.getByLabelText("Efectivo")).toHaveValue("1000");
    expect(screen.getByLabelText("Efectivo")).toBeDisabled();
    await userEvent.click(boton("Reintentar"));
    await screen.findByText("Parada marcada");
    expect((enviados[0].cuerpo as { clave: string }).clave).toBe(claves[0]);
  });

  it("un rechazo del servidor deja corregir", async () => {
    await abrir({}, { "PATCH /api/calle/paradas/80": new Error("Ya la marcó la oficina") });
    await elegir("Entregado completo");
    await userEvent.click(boton("Confirmar entrega"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya la marcó la oficina");
    expect(screen.getByLabelText("Efectivo")).toBeEnabled();
  });

  it("pago anticipado no ofrece cobrar; antes de salir y ya marcada, no se marca", async () => {
    await abrir({ condicionPago: "ANTICIPADO", montoACobrar: 0 });
    await elegir("Entregado completo");
    expect(screen.queryByLabelText("Efectivo")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("con la carga sin salir manda a marcar la salida", async () => {
    await abrir({ carga: { ...parada.carga, estado: "ARMADO" } });
    expect(screen.getByRole("link", { name: /Marcá la salida/ })).toHaveAttribute("href", "/calle/cargas?carga=5");
    expect(screen.queryByRole("radio")).toBeNull();
  });
  it("ya marcada muestra el resultado y quién lo corrige", async () => {
    await abrir({ resultado: "NO_ENTREGADO" });
    expect(screen.getByText("Si hay un error, lo corrige la oficina.")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("Cobrar una deuda (D7)", () => {
  const cuenta = {
    cliente: { id: 10, nombre: "Almacén Don Pepe" }, saldo: 1500,
    facturas: [
      { id: 500, texto: "Factura A 00000025", fecha: "2026-12-01T12:00:00Z", vencimiento: "2026-12-16", vencida: true, pendiente: 1000 },
      { id: 501, texto: "Factura A 00000030", fecha: "2026-12-10T12:00:00Z", vencimiento: null, vencida: false, pendiente: 500 },
    ],
  };
  it("elige la factura, cobra y comparte los dos recibos si sobró", async () => {
    const { enviados } = simularApi({
      "/api/calle/cobros?clienteId=10": cuenta, ...enlace, ...medios,
      "POST /api/calle/cobros": { aplicadoId: 801, aplicado: 1000, excedenteId: 802, excedente: 200 },
    });
    dibujar(<CobrarDeuda clienteId={10} telefono={null} onClose={() => {}} />);
    expect(await screen.findByRole("radio", { name: "A lo más viejo" })).toBeChecked();
    expect(screen.getByLabelText("Efectivo")).toHaveValue("");
    await elegir("Factura A 00000025 · debe $1.000 · venció el 16/12/2026");
    expect(screen.getByLabelText("Efectivo")).toHaveValue("1000");
    await userEvent.clear(screen.getByLabelText("Efectivo"));
    await userEvent.type(screen.getByLabelText("Efectivo"), "1200");
    await userEvent.click(boton("Cobrar"));
    expect(await screen.findByText(/\$1\.000 aplicados a la factura y \$200 a cuenta/)).toBeInTheDocument();
    expect(enviados[0].cuerpo).toEqual({
      clave: expect.any(String), clienteId: 10, facturaId: 500, cobro: { monto: 1200, formasPago: [{ tipoPago: 1, monto: 1200 }] },
    });
    expect((await screen.findByRole("link", { name: "Compartir recibo" })).getAttribute("href")).toMatch(/abc.*def/);
  });
  it("sin monto no cobra", async () => {
    const { enviados } = simularApi({ "/api/calle/cobros?clienteId=10": cuenta, ...medios });
    dibujar(<CobrarDeuda clienteId={10} telefono={null} onClose={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Cobrar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Cargá cuánto se cobró");
    expect(enviados).toHaveLength(0);
  });
});

const rendicion = {
  deposito: "Casa Central", hayCajaAbierta: true, paradasSinMarcar: 0,
  abierta: {
    numero: 5, desde: "2026-12-29T11:00:00Z", cambio: 20000,
    cobros: [{ id: 801, numero: 100, fecha: "2026-12-29T12:00:00Z", clienteId: 10, cliente: "Almacén Don Pepe", monto: 150000, esperaFactura: false, lineas: [{ id: 1, tipoPago: 1, monto: 100000 }, { id: 2, tipoPago: 5, monto: 50000 }] }],
    gastos: [{ id: 1, concepto: "Nafta", descripcion: null, monto: 8000, fecha: "2026-12-29T13:00:00Z" }],
    esperado: { cobrado: { efectivo: 100000, cheque: 0, transferencia: 50000, total: 150000 }, gastado: 8000, efectivo: 112000 },
  },
  entregadas: [],
};

describe("Rendición (D11)", () => {
  const abrir = async (cambios: object = {}) => {
    const api = simularApi({ "/api/calle/rendicion": { ...rendicion, ...cambios }, "PATCH /api/calle/rendicion": { numero: 5 } });
    dibujar(<Rendicion />);
    await screen.findByText("Se rinde en Casa Central");
    return api;
  };
  it("muestra cambio, cobros por medio, gastos y lo que tiene que entregar", async () => {
    await abrir();
    const resumen = screen.getByRole("region", { name: "Tenés que entregar" });
    for (const texto of ["$112.000", "$20.000", "$100.000", "−$8.000", "$50.000"]) {
      expect(within(resumen).getByText(texto)).toBeInTheDocument();
    }
    expect(screen.getByText(/Efectivo y Transferencia · recibo 100/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Registrar gasto" })).toHaveAttribute("href", "/calle/gasto");
  });
  it("pide lo contado, avisa la diferencia y las paradas sin marcar, y deja rendir", async () => {
    const { enviados } = await abrir({ paradasSinMarcar: 2 });
    await userEvent.click(boton("Rendir"));
    expect(await screen.findByText(/Te quedan 2 paradas sin marcar/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Efectivo que contaste"), "111370");
    expect(screen.getByRole("alert")).toHaveTextContent("Faltan $630");
    await userEvent.click(boton("Rendir $111.370"));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ accion: "RENDIR", efectivoContado: 111370 }));
  });
  it("sin caja abierta explica que rinda cuando la abran", async () => {
    await abrir({ hayCajaAbierta: false });
    expect(screen.getByText("No hay caja abierta en Casa Central: rendí cuando la abran.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rendir" })).toBeNull();
  });
  it("sin nada para rendir, y con una entregada que la caja no recibió", async () => {
    await abrir({ abierta: null, entregadas: [{ numero: 4, fecha: null, efectivoDeclarado: 636630 }] });
    expect(screen.getByText("No tenés nada para rendir")).toBeInTheDocument();
    expect(screen.getByText(/rendición N\.º 4 con \$636\.630\. La caja todavía no la recibió/)).toBeInTheDocument();
  });
});

describe("Gasto (D9)", () => {
  const abrir = async () => {
    const api = simularApi({ "/api/calle/rendicion": rendicion, "/api/calle/gastos": { data: [{ id: 3, nombre: "Nafta" }] }, "POST /api/calle/gastos": { id: 1 } });
    dibujar(<Gasto />);
    await userEvent.click(await screen.findByRole("radio", { name: "Nafta" }));
    return api;
  };
  it("no deja gastar más del efectivo que tiene (PQ4)", async () => {
    const { enviados } = await abrir();
    await userEvent.type(screen.getByLabelText("Monto"), "112001");
    await userEvent.click(boton("Guardar gasto"));
    expect(screen.getByRole("alert")).toHaveTextContent("Tenés $112.000 en efectivo");
    expect(enviados).toHaveLength(0);
  });
  it("lo guarda y vuelve a la rendición", async () => {
    const { enviados } = await abrir();
    await userEvent.type(screen.getByLabelText("Monto"), "8000,50");
    await userEvent.click(boton("Guardar gasto"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/calle/rendicion"));
    expect(enviados[0].cuerpo).toEqual({ clave: expect.any(String), conceptoId: 3, monto: 8000.5, descripcion: "" });
  });
});
