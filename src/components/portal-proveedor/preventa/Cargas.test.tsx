/**
 * Preventa › Cargas y lo de la entrega en el momento en el panel (SPEC-CALLE-002 D13, D16, D17, D19).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CargasPreventistas } from "./CargasPreventistas";
import { ClientesNuevos } from "./ClientesNuevos";
import { EntregasDelPanel } from "./EntregasDelPanel";
import { PreventistasLista } from "./PreventistasLista";
import { dibujar, simularApi } from "./pruebas";

const usuario = vi.hoisted(() => ({ permisos: ["preventa:set"] as string[] }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) => selector({ roles: [], permissions: usuario.permisos }),
}));
vi.mock("@/components/portal-proveedor/pedidos/BuscadorArticulo", () => ({
  BuscadorArticulo: ({ onElegir }: { onElegir: (a: unknown) => void }) => (
    <button type="button" onClick={() => onElegir({ id: 11, descripcion: "Yerba 1 kg", codigoBarra: null })}>
      elegir-yerba
    </button>
  ),
}));

const renglon = (r: object) => ({
  codigo: 1, foto: null, vuelta: null, faltante: 0, costoFaltante: 0, ...r,
});
const abierta = {
  id: 4, numero: 12, estado: "ABIERTA", preventista: { id: 2, nombre: "Juan" },
  fechaSalida: "2026-12-29T11:00:00.000Z", fechaVuelta: null, observacion: null, entregas: 1, costoFaltantes: 0,
  renglones: [
    renglon({ articuloId: 11, descripcion: "Yerba 1 kg", salio: 20, entregado: 8, queda: 12 }),
    renglon({ articuloId: 12, descripcion: "Azúcar", salio: 5, entregado: 5, queda: 0 }),
  ],
};
const lista = (data: unknown[]) => ({ data, pagination: { total: data.length, page: 1, limit: 20, totalPages: 1 } });
const base = {
  "/preventistas": {
    deposito: { id: 1, nombre: "Central" }, data: [{ id: 2, nombre: "Juan", clientes: 4, tieneAccesoDeposito: true }],
    vendedores: [{ id: 5, nombre: "Pedro", tieneAccesoDeposito: false }], llevanCarga: [{ id: 5, nombre: "Pedro" }],
  },
  "/cargas?page": lista([abierta]),
};

beforeEach(() => {
  usuario.permisos = ["preventa:set"];
});
afterEach(() => vi.unstubAllGlobals());

const abrirVuelta = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("button", { name: "Registrar la vuelta" }));
  return within(await screen.findByRole("dialog"));
};

describe("CargasPreventistas", () => {
  it("muestra lo que salió, lo que entregó y lo que le queda, y pide solo las que están en la calle", async () => {
    const { fetchMock } = simularApi(base);
    dibujar(<CargasPreventistas />);
    const fila = await screen.findByRole("row", { name: /Yerba/ });
    expect(fila).toHaveTextContent("Yerba 1 kg20812");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("estado=ABIERTA"))).toBe(true);
  });

  it("sin preventa:set es solo lectura", async () => {
    usuario.permisos = ["preventa:get"];
    simularApi(base);
    dibujar(<CargasPreventistas />);
    await screen.findByRole("row", { name: /Yerba/ });
    for (const nombre of [/Registrar/, /Sumar/]) expect(screen.queryByRole("button", { name: nombre })).toBeNull();
  });

  it("suma mercadería a la carga abierta, con unidades enteras", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({
      ...base, "POST /cargas": { id: 4, numero: 12, sumada: true, repetida: false },
    });
    dibujar(<CargasPreventistas />);
    await user.click(await screen.findByRole("button", { name: "Sumar mercadería" }));
    const modal = within(await screen.findByRole("dialog"));
    await user.click(modal.getByRole("button", { name: "elegir-yerba" }));
    const cantidad = modal.getByRole("textbox", { name: "Unidades de Yerba 1 kg" });
    await user.type(cantidad, "2,5");
    await user.click(modal.getByRole("button", { name: "Sumar a la carga" }));
    expect(modal.getByRole("alert")).toHaveTextContent("cuántas unidades salen de Yerba 1 kg");
    expect(enviados).toHaveLength(0);

    await user.clear(cantidad);
    await user.type(cantidad, "6");
    await user.click(modal.getByRole("button", { name: "Sumar a la carga" }));
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toEqual({
        clave: expect.any(String), preventistaUsuarioId: 2, renglones: [{ articuloId: 11, cantidad: 6 }],
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("si no alcanza el stock lo dice, y al reintentar manda la misma clave", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({
      ...base, "POST /cargas": new Error("Hay 3 disponibles de Yerba 1 kg"),
    });
    dibujar(<CargasPreventistas />);
    await user.click(await screen.findByRole("button", { name: "Sumar mercadería" }));
    const modal = within(await screen.findByRole("dialog"));
    await user.click(modal.getByRole("button", { name: "elegir-yerba" }));
    await user.type(modal.getByRole("textbox", { name: "Unidades de Yerba 1 kg" }), "6");
    await user.click(modal.getByRole("button", { name: "Sumar a la carga" }));
    expect(await modal.findByRole("alert")).toHaveTextContent("Hay 3 disponibles de Yerba 1 kg");
    await user.click(modal.getByRole("button", { name: "Sumar a la carga" }));
    await waitFor(() => expect(enviados).toHaveLength(2));
    const claves = enviados.map((e) => (e.cuerpo as { clave: string }).clave);
    expect(claves[0]).toBe(claves[1]);
  });

  it("la vuelta pide contar y muestra el faltante antes de confirmar", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({
      ...base, "PATCH /cargas": { id: 4, numero: 12, faltantes: [{ descripcion: "Yerba 1 kg", cantidad: 2 }], costoFaltantes: 3000 },
    });
    dibujar(<CargasPreventistas />);
    const modal = await abrirVuelta(user);
    await user.click(modal.getByRole("button", { name: "Registrar la vuelta" }));
    expect(modal.getByRole("alert")).toHaveTextContent("Contá cuántas unidades vuelven de Yerba 1 kg");
    expect(enviados).toHaveLength(0);

    await user.type(modal.getByRole("textbox", { name: "Vuelven de Yerba 1 kg" }), "10");
    expect(modal.getByRole("status")).toHaveTextContent("Faltan 2 de Yerba 1 kg.");
    await user.click(modal.getByRole("button", { name: "Registrar con faltantes" }));
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toEqual({
        id: 4, accion: "VUELTA",
        renglones: [{ articuloId: 11, cantidadVuelta: 10 }, { articuloId: 12, cantidadVuelta: 0 }],
      }),
    );
  });

  it("si vuelve de más lo avisa y lo manda confirmado", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({
      ...base, "PATCH /cargas": { id: 4, numero: 12, faltantes: [], costoFaltantes: 0 },
    });
    dibujar(<CargasPreventistas />);
    const modal = await abrirVuelta(user);
    await user.type(modal.getByRole("textbox", { name: "Vuelven de Yerba 1 kg" }), "15");
    expect(modal.getByRole("status")).toHaveTextContent("Vuelven de más 3 de Yerba 1 kg.");
    await user.click(modal.getByRole("button", { name: "Registrar igual" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toMatchObject({ confirmarDeMas: true }));
  });

  it("deshacer una entrega pide confirmación y solo se ofrece si se puede", async () => {
    const user = userEvent.setup();
    const pedido = (id: number, sePuedeDeshacer: boolean) => ({
      id, numeroTexto: `PED-00000${id}`, cliente: "Don Pepe", fecha: "2026-12-29T13:00:00.000Z",
      remito: { id: 90, numero: 3 }, total: 24000, sePuedeDeshacer,
    });
    const { enviados } = simularApi({
      ...base,
      "/cargas?Id=4": { ...abierta, pedidos: [pedido(7, true), pedido(8, false)] },
      "PATCH /cargas": { id: 4, pedidoId: 7, numeroTexto: "PED-000007", sinReserva: [] },
    });
    dibujar(<CargasPreventistas />);
    await user.click(await screen.findByRole("button", { name: "Ver la entrega" }));
    await screen.findByRole("link", { name: "PED-000008" });
    const botones = screen.getAllByRole("button", { name: "Deshacer entrega" });
    expect(botones).toHaveLength(1);
    await user.click(botones[0]);
    const modal = within(await screen.findByRole("dialog"));
    expect(modal.getByText(/el remito se anula/)).toHaveTextContent("PED-000007");
    expect(enviados).toHaveLength(0);
    await user.click(modal.getByRole("button", { name: "Deshacer entrega" }));
    await waitFor(() =>
      expect(enviados[0]?.cuerpo).toEqual({ id: 4, accion: "DESHACER_ENTREGA", pedidoId: 7 }),
    );
  });
});

describe("autoventa (SPEC-CALLE-004)", () => {
  it("la salida se registra solo a quien puede llevar mercadería", async () => {
    const user = userEvent.setup();
    simularApi(base);
    dibujar(<CargasPreventistas />);
    await user.click(await screen.findByRole("button", { name: "Registrar una salida" }));
    const modal = within(await screen.findByRole("dialog"));
    await user.click(modal.getByRole("button", { name: /Preventista o vendedor/ }));
    const opciones = within(await screen.findByRole("listbox", { hidden: true })).getAllByRole("option", { hidden: true }).map((o) => o.textContent);
    expect(opciones).toEqual(["Elegí quién sale", "Pedro"]);
  });

  it("deshacer una venta avisa que el pedido se cancela", async () => {
    const user = userEvent.setup();
    const venta = {
      id: 9, numeroTexto: "PED-000009", cliente: "Kiosco Sur", fecha: "2026-12-29T13:00:00.000Z",
      remito: { id: 91, numero: 4 }, total: 36000, sePuedeDeshacer: true, esAutoventa: true,
    };
    simularApi({ ...base, "/cargas?Id=4": { ...abierta, pedidos: [venta] } });
    dibujar(<CargasPreventistas />);
    await user.click(await screen.findByRole("button", { name: "Ver la entrega" }));
    expect(await screen.findByText("Autoventa")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Deshacer venta" }));
    const modal = within(await screen.findByRole("dialog"));
    expect(modal.getByText(/el pedido se cancela/)).toHaveTextContent("PED-000009");
  });

  it("los vendedores van aparte y se les da acceso al depósito", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({ ...base, "PATCH /preventistas": { agregado: true } });
    dibujar(<PreventistasLista />);
    const vendedores = within(await screen.findByRole("region", { name: "Vendedores" }));
    expect(vendedores.getByText("Pedro")).toBeInTheDocument();
    expect(vendedores.queryByText(/clientes?$/)).toBeNull();
    await user.click(vendedores.getByRole("button", { name: "Dar acceso al depósito a Pedro" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ usuarioId: 5, accion: "DAR_ACCESO_DEPOSITO" }));
  });

  const nuevo = {
    id: 11, nombre: "Kiosco Sur", documento: null, direccion: "Alsina 150", localidad: "Bahía Blanca", telefono: null,
    condicionIva: "Consumidor Final", fecha: "2026-12-30T13:00:00.000Z", cargadoPor: "Pedro", preventista: null,
  };

  it("clientes nuevos: muestra los datos, lleva a completarlos y los marca revisados", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({ "/altas": lista([nuevo]), "PATCH /altas": { clienteId: 11, revisada: true } });
    dibujar(<ClientesNuevos />);
    expect(await screen.findByText(/Lo cargó Pedro/)).toBeInTheDocument();
    expect(screen.getByText("Alsina 150, Bahía Blanca")).toBeInTheDocument();
    expect(screen.getByText("Completar datos").closest("a")).toHaveAttribute("href", "/clientes/11");
    await user.click(screen.getByRole("button", { name: "Asignar cartera" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Marcar revisado a Kiosco Sur" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ clienteId: 11, accion: "REVISADA" }));
  });

  it("clientes nuevos: sin preventa:set es solo lectura, y sin nada para revisar lo dice", async () => {
    usuario.permisos = ["preventa:get"];
    simularApi({ "/altas": lista([nuevo]) });
    const { unmount } = dibujar(<ClientesNuevos />);
    await screen.findByText(/Lo cargó Pedro/);
    expect(screen.queryByRole("button", { name: /revisado/ })).toBeNull();
    unmount();
    simularApi({ "/altas": lista([]) });
    dibujar(<ClientesNuevos />);
    expect(await screen.findByText("No hay clientes nuevos para revisar.")).toBeInTheDocument();
  });
});

describe("EntregasDelPanel", () => {
  const vacio = {
    abiertas: [], faltantes: { total: 0, costo: 0, data: [] },
    sinFacturar: { total: 0, data: [] }, papeles: { total: 0, data: [] },
  };

  it("sin nada para mostrar no ocupa lugar", () => {
    const { container } = dibujar(<EntregasDelPanel cargas={vacio} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("muestra la mercadería en la calle, los faltantes, lo que falta facturar y los papeles", () => {
    const pedido = (id: number) => ({
      id, numeroTexto: `PED-00000${id}`, cliente: "Don Pepe", preventista: "Juan",
      fecha: "2026-12-29T02:00:00.000Z" as unknown as Date, total: 24000,
    });
    dibujar(
      <EntregasDelPanel
        cargas={{
          abiertas: [{ id: 4, numero: 12, preventista: "Juan", fechaSalida: "2026-12-29T11:00:00.000Z" as unknown as Date, salio: 25, entregado: 13, queda: 12, vendido: 36000 }],
          faltantes: { total: 1, costo: 3000, data: [{ cargaId: 3, cargaNumero: 11, preventista: "Ana", descripcion: "Azúcar", cantidad: 2, costo: 3000 }] },
          sinFacturar: { total: 1, data: [pedido(7)] },
          papeles: { total: 1, data: [pedido(8)] },
        }}
      />,
    );
    const seccion = screen.getByRole("region", { name: "Entregas en el momento" });
    expect(seccion).toHaveTextContent("Le quedan 12");
    expect(seccion).toHaveTextContent("Entregó 13 de 25");
    expect(seccion).toHaveTextContent(/Vendió \$\s?36\.000/);
    expect(seccion).toHaveTextContent("2 de Azúcar");
    // En hora argentina todavía es el 28
    expect(seccion).toHaveTextContent("Juan · 28/12/2026");
    expect(within(seccion).getByRole("link", { name: "PED-000007" })).toHaveAttribute("href", "/portal-proveedor/pedidos/7");
    expect(within(seccion).getByRole("heading", { name: /Sin llevarle los papeles/ })).toBeInTheDocument();
  });
});
