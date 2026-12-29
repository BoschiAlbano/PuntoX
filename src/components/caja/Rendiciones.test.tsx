/**
 * Rendiciones en la caja: listado, recibir, anular un cobro, dar cambio y el aviso al cerrar
 * (SPEC-CALLE-003 D10, D12, D15, D16, PQ2, PQ3, PQ5).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { dibujar, simularApi } from "@/components/portal-proveedor/preventa/pruebas";
import { useUserStore } from "@/store/useUserStore";
import { AvisoRendiciones } from "./AvisoRendiciones";
import { BotonDarCambio } from "./DarCambio";
import { Rendiciones } from "./Rendiciones";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  const Pasa = ({ children }: any) => <div>{children}</div>;
  return {
    ...actual,
    addToast: vi.fn(),
    Modal: ({ children, isOpen }: any) => (isOpen ? <div role="dialog">{children}</div> : null),
    ModalContent: Pasa,
    ModalHeader: Pasa,
    ModalBody: Pasa,
    ModalFooter: Pasa,
  };
});

const entregada = {
  id: 1, numero: 7, estado: "ENTREGADA", persona: "Pedro", desde: "2026-12-29T11:00:00.000Z",
  fechaEntrega: "2026-12-29T20:00:00.000Z", fechaRecepcion: null, recibio: null,
  efectivoDeclarado: 11500, efectivoRecibido: null, diferencia: null, observacion: null, motivoSinRendir: null,
  cambio: 2000,
  cobros: [
    { id: 50, numero: 101, fecha: "2026-12-29T12:00:00.000Z", clienteId: 9, cliente: "Don Pepe", monto: 15000, esperaFactura: false,
      lineas: [{ id: 500, tipoPago: 1, monto: 10000 }, { id: 501, tipoPago: 3, monto: 5000 }] },
    { id: 51, numero: 102, fecha: "2026-12-29T13:00:00.000Z", clienteId: 10, cliente: "Kiosco", monto: 3000, esperaFactura: false,
      lineas: [{ id: 502, tipoPago: 5, monto: 3000 }] },
  ],
  gastos: [{ id: 80, concepto: "Nafta", descripcion: null, monto: 500, fecha: "2026-12-29T14:00:00.000Z", ticket: "https://fotos.example/t" }],
  esperado: { cobrado: { efectivo: 10000, cheque: 5000, transferencia: 3000, total: 18000 }, gastado: 500, efectivo: 11500 },
};
const abierta = {
  ...entregada, id: 2, numero: 8, estado: "ABIERTA", persona: "Ana", fechaEntrega: null, efectivoDeclarado: null,
  cobros: [], gastos: [], cambio: 1000,
  esperado: { cobrado: { efectivo: 0, cheque: 0, transferencia: 0, total: 0 }, gastado: 0, efectivo: 1000 },
};
const lista = (caja: object = {}, data: unknown[] = [abierta, entregada]) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 20, totalPages: 1 },
  caja: { abierta: true, puedeRecibir: true, responsable: null, ...caja },
});
const boton = (name: string | RegExp) => screen.getByRole("button", { name });
const escribir = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  useUserStore.setState({
    tenant: { Tipo: "PROVEEDOR", PerfilProveedor: { ModuloPreventaActivo: true } } as never,
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("Rendiciones", () => {
  it("muestra primero las entregadas y también quién tiene plata en la calle", async () => {
    simularApi({ "/api/rendiciones": lista() });
    dibujar(<Rendiciones />);
    await screen.findByText("Pedro");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Pedro", "Ana"]);
    expect(screen.getByText("Entregada")).toBeInTheDocument();
    expect(screen.getByText("En la calle")).toBeInTheDocument();
  });

  it("recibe confirmando cada medio, y la diferencia se ve antes", async () => {
    const { enviados } = simularApi({
      "PATCH /api/rendiciones": { numero: 7, diferencia: -5500 },
      "/api/rendiciones": lista(),
    });
    dibujar(<Rendiciones />);
    fireEvent.click(await screen.findByRole("button", { name: "Recibir la rendición de Pedro" }));
    expect(screen.getByRole("link", { name: "Ver ticket" })).toHaveAttribute("href", "https://fotos.example/t");

    escribir("Efectivo que contaste", "11.000");
    // Falta decir si llegaron el cheque y la transferencia
    expect(boton("Recibir en mi caja")).toBeDisabled();
    fireEvent.click(boton("No lo entregó"));
    expect(boton("Recibir en mi caja")).toBeDisabled();
    fireEvent.click(boton("Se acreditó"));
    // $500 de efectivo y el cheque de $5.000
    expect(screen.getByRole("status")).toHaveTextContent(/Faltan \$\s?5\.500.*a nombre de Pedro/);
    expect(enviados).toHaveLength(0);

    fireEvent.click(boton("Recibir en mi caja"));
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0].cuerpo).toEqual({
      accion: "RECIBIR", id: 1, efectivoRecibido: 11000, efectivoEsperado: 11500,
      medios: [{ formaPagoId: 501, confirmado: false }, { formaPagoId: 502, confirmado: true }],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("una abierta se recibe solo con un motivo (PQ3)", async () => {
    const { enviados } = simularApi({
      "PATCH /api/rendiciones": { numero: 8, diferencia: 0 },
      "/api/rendiciones": lista(),
    });
    dibujar(<Rendiciones />);
    fireEvent.click(await screen.findByRole("button", { name: "Recibir la rendición de Ana" }));
    escribir("Efectivo que contaste", "1.000");
    expect(screen.getByRole("status")).toHaveTextContent("Está justo");
    expect(boton("Recibir en mi caja")).toBeDisabled();
    escribir(/Por qué la recibís/, "Se quedó sin batería");
    fireEvent.click(boton("Recibir en mi caja"));
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toMatchObject({ id: 2, motivoSinRendir: "Se quedó sin batería" }),
    );
  });

  it("si cambió mientras la miraba, lo dice y vuelve a pedir los datos sin cerrar", async () => {
    const { fetchMock } = simularApi({
      "PATCH /api/rendiciones": new Error("La rendición cambió mientras la mirabas: revisala de nuevo"),
      "/api/rendiciones": lista({}, [{ ...abierta, estado: "ENTREGADA", efectivoDeclarado: 1000 }]),
    });
    dibujar(<Rendiciones />);
    fireEvent.click(await screen.findByRole("button", { name: /Recibir la rendición/ }));
    escribir("Efectivo que contaste", "1.000");
    const antes = fetchMock.mock.calls.length;
    fireEvent.click(boton("Recibir en mi caja"));
    expect(await screen.findByRole("alert")).toHaveTextContent("cambió mientras la mirabas");
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(antes + 1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("anula un cobro con su motivo (D16)", async () => {
    const { enviados } = simularApi({ "PATCH /cobros/50": { id: 50 }, "/api/rendiciones": lista() });
    dibujar(<Rendiciones />);
    fireEvent.click(await screen.findByRole("button", { name: "Recibir la rendición de Pedro" }));
    fireEvent.click(boton("Anular el recibo 101"));
    expect(boton("Anular el cobro")).toBeDisabled();
    escribir("¿Por qué lo anulás?", "Era de otro cliente");
    fireEvent.click(boton("Anular el cobro"));
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({
      url: "/api/rendiciones/cobros/50",
      cuerpo: { accion: "ANULAR", motivo: "Era de otro cliente" },
    });
  });

  it("quien no puede recibir no ve el botón y sabe quién puede", async () => {
    simularApi({ "/api/rendiciones": lista({ puedeRecibir: false, responsable: "Laura" }) });
    dibujar(<Rendiciones />);
    expect(await screen.findByText("Las recibe Laura, que tiene la caja abierta.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Recibir la/ })).toBeNull();
    fireEvent.click(boton("Ver la rendición de Pedro"));
    const modal = within(screen.getByRole("dialog"));
    expect(modal.getByText("Don Pepe")).toBeInTheDocument();
    expect(modal.queryByRole("button", { name: /Anular/ })).toBeNull();
    expect(modal.queryByLabelText("Efectivo que contaste")).toBeNull();
  });

  it("sin caja abierta pide abrirla", async () => {
    simularApi({ "/api/rendiciones": lista({ abierta: false, puedeRecibir: false }) });
    dibujar(<Rendiciones />);
    expect(await screen.findByText(/Abrí la caja para recibir/)).toBeInTheDocument();
  });
});

describe("Dar cambio", () => {
  const sesion = (extra: object = {}) =>
    ({ esResponsable: true, capacidades: { operar: true }, ...extra }) as never;

  it("elige a la persona y el monto", async () => {
    const { enviados } = simularApi({
      "POST /api/rendiciones/cambio": { persona: "Pedro", monto: 5000 },
      "/api/rendiciones/cambio": { data: [{ id: 5, nombre: "Pedro" }] },
    });
    dibujar(<BotonDarCambio sesion={sesion()} />);
    fireEvent.click(boton("Dar cambio"));
    const dialogo = within(screen.getByRole("dialog"));
    escribir("Monto", "5.000");
    expect(dialogo.getByRole("button", { name: /^Dar \$/ })).toBeDisabled();
    // El desplegable de HeroUI lleva un <select> nativo oculto con las mismas opciones
    await waitFor(() => expect(document.querySelector('select option[value="5"]')).not.toBeNull());
    fireEvent.change(document.querySelector("select")!, { target: { value: "5" } });
    await waitFor(() => expect(dialogo.getByRole("button", { name: /^Dar \$/ })).toBeEnabled());
    fireEvent.click(dialogo.getByRole("button", { name: /^Dar \$/ }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ usuarioId: 5, monto: 5000 }));
  });

  it("no aparece sin la preventa ni para quien no abrió la caja", () => {
    simularApi({});
    const { container, unmount } = dibujar(<BotonDarCambio sesion={sesion({ esResponsable: false })} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } as never });
    expect(dibujar(<BotonDarCambio sesion={sesion()} />).container).toBeEmptyDOMElement();
  });
});

describe("Aviso al cerrar la caja (PQ5)", () => {
  it("dice quién entregó y cuánto", async () => {
    simularApi({ "/api/rendiciones": lista({}, [entregada]) });
    dibujar(<AvisoRendiciones />);
    expect(await screen.findByText(/Pedro entregó \$\s?11\.500.* y falta recibirla/)).toBeInTheDocument();
    expect(screen.getByText(/Podés cerrar igual/)).toBeInTheDocument();
  });

  it("una tienda no consulta nada", () => {
    useUserStore.setState({ tenant: { Tipo: "TIENDA" } as never });
    const { fetchMock } = simularApi({});
    expect(dibujar(<AvisoRendiciones />).container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
