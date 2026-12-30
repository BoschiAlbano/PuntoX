/**
 * Entregar en el momento, "Mi carga" y los papeles desde el teléfono (SPEC-CALLE-002 D9, D14 a D18, PQ1, PQ2).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dibujar, simularApi } from "@/components/portal-proveedor/preventa/pruebas";
import { Mas } from "./Mas";
import { MiCarga } from "./MiCarga";
import { PedidoTomado } from "./PedidoTomado";

const { sesion } = vi.hoisted(() => ({ sesion: { permisos: [] as string[] } }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Id: 1, Nombre: "Norte" }, user: { Id: 7 }, roles: [], permissions: sesion.permisos }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: () => ({ habilitados: [1, 3, 5] }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/calle" }));
vi.mock("@/components/auth/useCerrarSesion", () => ({ useCerrarSesion: () => ({ cerrarSesion: vi.fn(), cerrando: false }) }));
vi.setConfig({ testTimeout: 20_000 });

const renglon = { id: 1, articuloId: 70, descripcion: "Yerba 1 kg", unidad: "Unidad", cantidad: 12, entregada: null, precioUnitario: 2000, subtotal: 24000 };
const entregar = { puedeCobrar: true, cobroObligatorio: false, cobrado: 0, enTuCarga: [{ articuloId: 70, queda: 20 }] };
const pedido = {
  id: 5, numeroTexto: "PED-000005", cliente: "Kiosco Sur", estado: "PENDIENTE", estadoTexto: "Pendiente", motivo: null,
  total: 24000, fecha: "2026-12-28T15:00:00.000Z", clienteId: 11, telefono: "291 4555555", condicionPago: "CONTRA_ENTREGA",
  formaEntrega: "REPARTO", notas: null, admiteAgregar: true, entregar, entrega: null, renglones: [renglon],
};
const hecha = { total: 24000, remitoNumero: 45, cobro: { aplicadoId: 90, excedenteId: null, aplicado: 24000, excedente: 0 }, repetida: false };

const abrir = async (cambios: object = {}, respuesta: unknown = hecha) => {
  const api = simularApi({
    "POST /enlace": { ruta: "/c/token" },
    "PATCH /api/calle/pedidos/5": respuesta,
    "/api/calle/pedidos/5": { ...pedido, ...cambios },
  });
  dibujar(<PedidoTomado id={5} />);
  await screen.findByRole("heading", { name: "Pedido PED-000005" });
  await screen.findAllByText(/× Yerba/);
  return { ...api, user: userEvent.setup() };
};
const entregas = (enviados: { metodo: string; cuerpo: unknown }[]) =>
  enviados.filter((e) => e.metodo === "PATCH").map((e) => e.cuerpo as Record<string, unknown>);
const sinEspacios = (t: string | null) => t?.replace(/\s/g, "");

beforeEach(() => {
  sesion.permisos = ["calle_preventa:get", "calle_preventa:set"];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("entregar en el momento", () => {
  it("viene cargado con lo pedido y lo que queda; el cobro acompaña a las cantidades", async () => {
    const { user } = await abrir();
    expect(screen.getByText(/en tu carga: 20/)).toBeInTheDocument();
    expect(screen.getByLabelText("Efectivo")).toHaveValue("24000");
    await user.click(screen.getByRole("button", { name: "Restar Yerba 1 kg" }));
    expect(sinEspacios(screen.getByTestId("total-entrega").textContent)).toContain("22.000");
    expect(screen.getByLabelText("Efectivo")).toHaveValue("22000");
  });

  it("no deja entregar más que lo pedido", async () => {
    await abrir();
    expect(screen.getByRole("button", { name: "Sumar Yerba 1 kg" })).toBeDisabled();
  });

  it("manda lo entregado y lo cobrado, y después ofrece compartir el remito y el recibo", async () => {
    const { user, enviados } = await abrir();
    await user.click(screen.getByRole("checkbox", { name: "El cliente quiere los papeles impresos" }));
    await user.click(screen.getByRole("button", { name: "Confirmar entrega" }));
    expect(await screen.findByText("Pedido entregado")).toBeInTheDocument();
    expect(entregas(enviados)).toEqual([
      {
        accion: "ENTREGAR", clave: expect.any(String), renglones: [{ detalleId: 1, cantidad: 12 }],
        cobro: { monto: 24000, formasPago: [{ tipoPago: 1, monto: 24000 }] }, quierePapeles: true,
      },
    ]);
    const remito = await screen.findByRole("link", { name: "Compartir remito" });
    expect(remito.getAttribute("href")).toContain("wa.me/5492914555555");
    expect(decodeURIComponent(remito.getAttribute("href")!)).toContain("remito de entrega de Norte");
    expect(await screen.findByRole("link", { name: "Compartir recibo" })).toBeInTheDocument();
  });

  it("sin cobrar, no manda cobro", async () => {
    const { user, enviados } = await abrir({}, { ...hecha, cobro: null });
    await user.click(screen.getByRole("checkbox", { name: "Cobré" }));
    await user.click(screen.getByRole("button", { name: "Confirmar entrega" }));
    await screen.findByText("Pedido entregado");
    expect(entregas(enviados)[0]).not.toHaveProperty("cobro");
    expect(screen.queryByText(/Compartir recibo/)).not.toBeInTheDocument();
  });

  it("si en la carga hay menos, propone eso; subirlo avisa cuánto queda y no deja confirmar", async () => {
    const { user } = await abrir({ entregar: { ...entregar, enTuCarga: [{ articuloId: 70, queda: 3 }] } });
    expect(screen.getByLabelText("Cantidad de Yerba 1 kg")).toHaveValue("3");
    await user.click(screen.getByRole("button", { name: "Sumar Yerba 1 kg" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Te quedan 3 en la carga");
    expect(screen.getByRole("button", { name: "Confirmar entrega" })).toBeDisabled();
  });

  it("dos renglones del mismo artículo se reparten lo que queda", async () => {
    await abrir({
      entregar: { ...entregar, enTuCarga: [{ articuloId: 70, queda: 15 }] },
      renglones: [renglon, { ...renglon, id: 2, descripcion: "Yerba en promo" }],
    });
    expect(screen.getByLabelText("Cantidad de Yerba 1 kg")).toHaveValue("12");
    expect(screen.getByLabelText("Cantidad de Yerba en promo")).toHaveValue("3");
    expect(screen.getByRole("button", { name: "Confirmar entrega" })).toBeEnabled();
  });

  it("un anticipado exige cobrar todo (PQ2)", async () => {
    const { user, enviados } = await abrir({ condicionPago: "ANTICIPADO", entregar: { ...entregar, cobroObligatorio: true } });
    expect(screen.queryByRole("checkbox", { name: "Cobré" })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Efectivo"));
    await user.type(screen.getByLabelText("Efectivo"), "1000");
    await user.click(screen.getByRole("button", { name: "Confirmar entrega" }));
    expect(await screen.findByText(/se paga antes de recibirlo/)).toBeInTheDocument();
    expect(entregas(enviados)).toEqual([]);
  });

  it("descuenta lo que ya cobró de este pedido", async () => {
    await abrir({ entregar: { ...entregar, cobrado: 4000 } });
    expect(screen.getByText("Ya cobrado de este pedido")).toBeInTheDocument();
    expect(screen.getByLabelText("Efectivo")).toHaveValue("20000");
  });

  it("si se corta, lo cargado queda y reintentar manda la misma clave", async () => {
    const { user, fetchMock } = await abrir();
    const claves: string[] = [];
    const normal = fetchMock.getMockImplementation()!;
    let cortado = true;
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === "PATCH") {
        claves.push(JSON.parse(String(init.body)).clave);
        if (cortado) {
          cortado = false;
          throw new TypeError("Failed to fetch");
        }
      }
      return normal(url, init);
    });
    await user.click(screen.getByRole("button", { name: "Restar Yerba 1 kg" }));
    await user.click(screen.getByRole("button", { name: "Confirmar entrega" }));
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));
    await screen.findByText("Pedido entregado");
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
  });

  it("sin carga o sin permiso no se ofrece", async () => {
    await abrir({ entregar: null });
    expect(screen.queryByRole("button", { name: "Confirmar entrega" })).not.toBeInTheDocument();
    cleanup();
    sesion.permisos = ["calle_preventa:get"];
    await abrir();
    expect(screen.queryByRole("button", { name: "Confirmar entrega" })).not.toBeInTheDocument();
  });
});

describe("un pedido ya entregado", () => {
  const entregado = (facturaLista: boolean) => ({
    entregar: null, admiteAgregar: false, estadoTexto: "Entregado, sin facturar",
    renglones: [{ ...renglon, entregada: 10 }],
    entrega: { fecha: "2026-12-28T16:00:00.000Z", remitoNumero: 45, total: 20000, facturaLista, papelesPendientes: true },
  });

  it("comparte el remito, y la factura recién cuando está lista", async () => {
    await abrir(entregado(false));
    expect(await screen.findByRole("link", { name: "Compartir remito" })).toBeInTheDocument();
    expect(screen.getByText("Entregaste 10")).toBeInTheDocument();
    expect(screen.getByText(/todavía no lo facturó/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Compartir factura" })).not.toBeInTheDocument();
    cleanup();
    await abrir(entregado(true));
    expect(await screen.findByRole("link", { name: "Compartir factura" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Ver factura para imprimir" })).toHaveAttribute("href", expect.stringContaining("/c/token"));
  });

  it("marca los papeles entregados", async () => {
    const { user, enviados } = await abrir(entregado(true));
    await user.click(screen.getByRole("button", { name: "Papeles entregados" }));
    await waitFor(() => expect(entregas(enviados)).toEqual([{ accion: "PAPELES_ENTREGADOS" }]));
  });
});

describe("Mi carga", () => {
  const carga = {
    entregaEnCalle: true,
    carga: { id: 1, numero: 4, fechaSalida: "2026-12-28T12:00:00.000Z", renglones: [
      { articuloId: 70, codigo: 1, descripcion: "Yerba 1 kg", foto: null, salio: 20, entregado: 12, queda: 8 },
    ] },
  };

  it("muestra lo que salió, lo entregado y lo que queda", async () => {
    simularApi({ "/api/calle/carga": carga });
    dibujar(<MiCarga />);
    const fila = within(await screen.findByRole("list", { name: "Lo que llevás" })).getByRole("listitem");
    expect(fila).toHaveTextContent("Salieron 20 · entregaste 12");
    expect(fila).toHaveTextContent("Te quedan8");
  });

  it("sin carga lo explica", async () => {
    simularApi({ "/api/calle/carga": { entregaEnCalle: true, carga: null } });
    dibujar(<MiCarga />);
    expect(await screen.findByText("No tenés mercadería cargada")).toBeInTheDocument();
  });

  it("está en Más solo si el comercio entrega en el momento", async () => {
    const listado = { data: [], pagination: { total: 0, page: 1, totalPages: 1 } };
    simularApi({ "/api/calle/carga": carga, "/api/calle/pedidos?": listado });
    dibujar(<Mas />);
    expect(await screen.findByRole("link", { name: /Mi carga/ })).toHaveTextContent("Te queda 1 artículo");
    cleanup();
    simularApi({ "/api/calle/carga": { entregaEnCalle: false, carga: null }, "/api/calle/pedidos?": listado });
    dibujar(<Mas />);
    await screen.findByText("Todavía no tomaste pedidos");
    expect(screen.queryByRole("link", { name: /Mi carga/ })).not.toBeInTheDocument();
  });
});
