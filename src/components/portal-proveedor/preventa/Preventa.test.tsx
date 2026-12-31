/**
 * Pantallas de preventa (SPEC-CALLE-001 §5.4).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { AsignarModal } from "./AsignarModal";
import CarteraForm from "./CarteraForm";
import { PanelPreventa } from "./PanelPreventa";
import { PreventistasLista } from "./PreventistasLista";
import { dibujar, simularApi } from "./pruebas";
import { RutaVista } from "./RutaVista";
import type { CarteraRow, ZonaVentaRow } from "./tipos";
import ZonaVentaForm from "./ZonaVentaForm";

const { usuario } = vi.hoisted(() => ({ usuario: { permisos: ["preventa:set"] } }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Tipo: "PROVEEDOR" }, roles: [{ Tipo: "EMPLEADO" }], permissions: usuario.permisos }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/components/mapa/Mapa", () => ({
  Mapa: ({ puntos, onElegir }: { puntos: { etiqueta: string }[]; onElegir?: (p: object) => void }) => (
    <button data-testid="mapa" onClick={() => onElegir?.({ latitud: -38.12345678, longitud: -62.5 })}>
      {puntos.map((p) => p.etiqueta).join("|")}
    </button>
  ),
}));

const preventistas = {
  deposito: { id: 5, nombre: "Casa Central" },
  data: [
    { id: 3, nombre: "Ana", clientes: 0, tieneAccesoDeposito: true },
    { id: 2, nombre: "Juan", clientes: 41, tieneAccesoDeposito: false },
  ],
};
const centro = {
  id: 7, nombre: "Centro", diasVisita: [1, 4], preventista: { id: 2, nombre: "Juan", vigente: true },
  zonaReparto: { id: 9, nombre: "Reparto", diasReparto: [2, 5] }, cantidadClientes: 80, estaEliminado: false,
};
const zonaRow: ZonaVentaRow = { ...centro, Id: 7, EstaEliminado: false };
const cliente = {
  Id: 10, id: 10, nombre: "Don Pepe", documento: null, direccion: "Alsina 150", telefono: null,
  localidad: { id: 4, nombre: "Bahía Blanca" }, enCartera: false, diasVisita: [], frecuenciaSemanas: 1,
  fechaReferencia: null, ordenRuta: null, latitud: null, longitud: null, linkMaps: "https://maps",
  horarioAtencion: null, observaciones: null, zona: null, preventista: null, saldo: 0, vencido: 0, vinculo: null,
} as CarteraRow;
const form = { isOpen: true, onSubmit: vi.fn(), isSaving: false };

/** Elige en un selector de HeroUI. Con un modal atrás, jsdom deja la lista con aria-hidden. */
async function elegir(user: ReturnType<typeof userEvent.setup>, etiqueta: RegExp, opcion: string | RegExp) {
  await user.click(screen.getByRole("button", { name: etiqueta }));
  const lista = await screen.findByRole("listbox", { hidden: true });
  await user.click(await within(lista).findByRole("option", { name: opcion, hidden: true }));
}

beforeEach(() => {
  usuario.permisos = ["preventa:set"];
});
afterEach(() => vi.unstubAllGlobals());

describe("PreventistasLista", () => {
  it("muestra quién no tiene acceso al depósito y lo da", async () => {
    const { enviados } = simularApi({ "/preventistas": preventistas, "PATCH /preventistas": { agregado: true } });
    dibujar(<PreventistasLista />);
    expect(await screen.findByText("Sin acceso al depósito")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Dar acceso al depósito a Juan" }));
    await waitFor(() =>
      expect(enviados[0].cuerpo).toEqual({ usuarioId: 2, accion: "DAR_ACCESO_DEPOSITO" }),
    );
  });

  it("sin preventa:set es solo lectura", async () => {
    usuario.permisos = ["preventa:get"];
    simularApi({ "/preventistas": preventistas });
    dibujar(<PreventistasLista />);
    await screen.findByText("Sin acceso al depósito");
    expect(screen.queryByRole("button", { name: /Dar acceso/ })).toBeNull();
  });
});

describe("ZonaVentaForm", () => {
  const abrir = (cambios: object, onClose = vi.fn()) => {
    const api = simularApi({
      "/preventistas": preventistas,
      "PATCH /zonas": { ...centro, diasVisita: [1], cambios },
    });
    dibujar(<ZonaVentaForm {...form} onClose={onClose} initialData={zonaRow} />);
    return { ...api, onClose };
  };

  it("si cambian los días, pregunta por los clientes y avisa los que tienen días propios", async () => {
    const user = userEvent.setup();
    const { enviados, onClose } = abrir({ preventista: false, dias: true, diasAnteriores: [1, 4], clientesConDiasPropios: 3 });
    await user.click(screen.getByRole("checkbox", { name: "Jueves" }));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText(/tiene 80 clientes/)).toBeInTheDocument();
    expect(screen.getByText(/3 clientes tienen días distintos/)).toBeInTheDocument();
    expect(enviados).toHaveLength(1);
    expect(enviados[0].cuerpo).toMatchObject({ id: 7, diasVisita: [1], preventistaId: 2 });

    await user.click(screen.getByRole("button", { name: "Pasar a los clientes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(enviados[1].cuerpo).toEqual({
      id: 7, accion: "REASIGNAR_CLIENTES", preventista: false, dias: true, diasAnteriores: [1, 4], incluirDiasPropios: false,
    });
  });

  it("'Dejarlos como están' no manda nada más", async () => {
    const user = userEvent.setup();
    const { enviados, onClose } = abrir({ preventista: true, dias: false, diasAnteriores: [1, 4], clientesConDiasPropios: 0 });
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await user.click(await screen.findByRole("button", { name: "Dejarlos como están" }));
    expect(onClose).toHaveBeenCalled();
    expect(enviados).toHaveLength(1);
  });

  it("sin cambios de preventista ni días, cierra", async () => {
    const { onClose } = abrir({ preventista: false, dias: false, diasAnteriores: [1, 4], clientesConDiasPropios: 0 });
    await userEvent.setup().click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe("AsignarModal", () => {
  const datos = { "/preventistas": preventistas, "/preventa/zonas": { data: [centro] } };

  it("la zona completa el preventista y los días, que se pueden cambiar", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({ ...datos, "PATCH /cartera": { clientes: 2 } });
    const onListo = vi.fn();
    dibujar(<AsignarModal ids={[1, 2]} onClose={vi.fn()} onListo={onListo} />);
    expect(screen.getByRole("button", { name: "Asignar" })).toBeDisabled();
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2));
    await elegir(user, /Zona de venta/, "Centro");
    expect(await screen.findByRole("checkbox", { name: "Lunes" })).toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "Jueves" }));
    await user.click(screen.getByRole("button", { name: "Asignar" }));
    await waitFor(() => expect(onListo).toHaveBeenCalled());
    expect(enviados[0].cuerpo).toEqual({ accion: "ASIGNAR", ids: [1, 2], zonaVentaId: 7, preventistaId: 2, diasVisita: [1] });
  });

  it("un error queda a la vista y no borra lo elegido", async () => {
    const user = userEvent.setup();
    simularApi({ ...datos, "PATCH /cartera": new Error("Alguno de los clientes no existe") });
    const onListo = vi.fn();
    dibujar(<AsignarModal ids={[1]} onClose={vi.fn()} onListo={onListo} />);
    await elegir(user, /Frecuencia/, "Cada 2 semanas");
    await user.click(screen.getByRole("button", { name: "Asignar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Alguno de los clientes no existe");
    expect(screen.getByRole("button", { name: /Frecuencia/ })).toHaveTextContent("Cada 2 semanas");
    expect(onListo).not.toHaveBeenCalled();
  });
});

describe("CarteraForm", () => {
  it("pegar un link completa la ubicación, y se guarda con el cliente", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({
      "POST /ubicacion": { opciones: [{ etiqueta: "Google Maps", latitud: -38.7183, longitud: -62.2663 }] },
      "PATCH /cartera": { success: true },
    });
    const onClose = vi.fn();
    dibujar(<CarteraForm {...form} onClose={onClose} initialData={cliente} />);
    await user.click(screen.getByRole("textbox", { name: /Link de Google Maps/ }));
    await user.paste("https://maps.app.goo.gl/abc");
    await user.click(screen.getByRole("button", { name: "Usar link" }));
    expect(await screen.findByText(/-38.7183, -62.2663/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir en Google Maps" })).toHaveAttribute("href", expect.stringContaining("-38.7183"));
    await user.click(screen.getByRole("checkbox", { name: "Lunes" }));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(enviados[1].cuerpo).toEqual({
      id: 10, zonaVentaId: null, preventistaId: null, diasVisita: [1], frecuenciaSemanas: 1,
      latitud: -38.7183, longitud: -62.2663, horarioAtencion: "", observaciones: "",
    });
  });

  it("buscar por dirección propone y la persona elige; no manda el nombre", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({
      "POST /ubicacion": { opciones: [{ etiqueta: "ALSINA 150", latitud: -38.7, longitud: -62.2 }] },
    });
    dibujar(<CarteraForm {...form} onClose={vi.fn()} initialData={cliente} />);
    await user.click(screen.getByRole("button", { name: "Buscar por dirección" }));
    const opcion = await screen.findByRole("button", { name: "ALSINA 150" });
    expect(screen.getByText(/Sin ubicación/)).toBeInTheDocument();
    expect(enviados[0].cuerpo).toEqual({ direccion: "Alsina 150", localidadId: 4 });
    await user.click(opcion);
    expect(screen.getByText(/-38.7, -62.2/)).toBeInTheDocument();
  });

  it("tocar el mapa marca el punto, y un error de guardado conserva lo escrito", async () => {
    const user = userEvent.setup();
    simularApi({ "PATCH /cartera": new Error("Se cayó") });
    dibujar(<CarteraForm {...form} onClose={vi.fn()} initialData={cliente} />);
    await user.click(screen.getByTestId("mapa"));
    expect(screen.getByText(/-38.123457, -62.5/)).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /Observaciones/ }), "cierra a la siesta");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Se cayó");
    expect(screen.getByRole("textbox", { name: /Observaciones/ })).toHaveValue("cierra a la siesta");
  });
});

describe("RutaVista", () => {
  const enRuta = (id: number, extra = {}) => ({ ...cliente, id, nombre: `Cliente ${id}`, diasVisita: [1], otrosDias: [], ...extra });
  const ruta = {
    preventista: { id: 3, nombre: "Ana" }, fecha: "2026-12-28", dia: 1, clientesEnCartera: 5, sinUbicacion: 1,
    clientes: [enRuta(1), enRuta(2, { otrosDias: [4], latitud: -38, longitud: -62 }), enRuta(3, { latitud: -39, longitud: -63 })],
  };
  const orden = () =>
    within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.getAttribute("data-cliente"));

  it("reordena con el teclado sin perder el foco, avisa los otros días y guarda", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi({ "/preventistas": preventistas, "/ruta": ruta, "PATCH /ruta": { success: true } });
    dibujar(<RutaVista />);
    expect(await screen.findByText(/1 cliente sin ubicación/)).toBeInTheDocument();
    expect(screen.getByTestId("mapa")).toHaveTextContent("2. Cliente 2|3. Cliente 3");
    expect(screen.getByRole("button", { name: "Subir Cliente 1" })).toBeDisabled();

    screen.getByRole("button", { name: "Bajar Cliente 1" }).focus();
    await user.keyboard("{Enter}");
    expect(orden()).toEqual(["2", "1", "3"]);
    expect(screen.getByRole("button", { name: "Bajar Cliente 1" })).toHaveFocus();
    expect(screen.getByText(/Cliente 2 \(jueves\)/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Guardar orden" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toMatchObject({ preventistaId: 3, ids: [2, 1, 3] }));
  });

  it("volver a la pestaña relee la ruta sin borrar el orden sin guardar; deshacer sí lo borra", async () => {
    const user = userEvent.setup();
    const { fetchMock } = simularApi({ "/preventistas": preventistas, "/ruta": ruta });
    dibujar(<RutaVista />);
    await user.click(await screen.findByRole("button", { name: "Bajar Cliente 1" }));
    const antes = fetchMock.mock.calls.length;
    window.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(antes + 2));
    await new Promise((r) => setTimeout(r, 50));
    expect(orden()).toEqual(["2", "1", "3"]);
    await user.click(screen.getByRole("button", { name: "Deshacer" }));
    expect(orden()).toEqual(["1", "2", "3"]);
  });

  it("si la ruta cambió, muestra el error y conserva el orden armado, hasta volver a cargarla", async () => {
    const user = userEvent.setup();
    simularApi({ "/preventistas": preventistas, "/ruta": ruta, "PATCH /ruta": new Error("La ruta cambió") });
    dibujar(<RutaVista />);
    await user.click(await screen.findByRole("button", { name: "Subir Cliente 3" }));
    await user.click(screen.getByRole("button", { name: "Guardar orden" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La ruta cambió");
    expect(orden()).toEqual(["1", "3", "2"]);
    simularApi({ "/preventistas": preventistas, "/ruta": { ...ruta, clientes: ruta.clientes.slice(0, 2) } });
    await user.click(screen.getByRole("button", { name: "Volver a cargar la ruta" }));
    await waitFor(() => expect(orden()).toEqual(["1", "2"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sin preventa:set no se puede reordenar", async () => {
    usuario.permisos = ["preventa:get"];
    simularApi({ "/preventistas": preventistas, "/ruta": ruta });
    dibujar(<RutaVista />);
    await screen.findByText("Cliente 1");
    expect(screen.queryByRole("button", { name: /Bajar/ })).toBeNull();
  });
});

describe("PanelPreventa", () => {
  const juan = { id: 2, nombre: "Juan", clientes: 41, visitasHoy: 12, pedidos: 9, vendido: 1240000, conDeudaVencida: 3, deudaVencida: 5000, sinCompras: 4 };
  const panel = {
    periodo: "semana", fecha: "2026-12-28", preventistas: [juan], calle: [] as unknown[],
    cargas: { abiertas: [], faltantes: { total: 0, costo: 0, data: [] }, sinFacturar: { total: 0, data: [] }, papeles: { total: 0, data: [] } },
    avisos: { altasNuevas: 0, sinCartera: 6, sinPreventista: 0, yaNoSonPreventistas: [{ id: 9, nombre: "Beto", clientes: 1 }] },
    deudaVencida: { total: 1, data: [{ id: 10, nombre: "Don Pepe", preventista: "Juan", vencido: 5000, diasAtraso: 1 }] },
    sinCompras: { total: 150, data: [{ id: 11, nombre: "Kiosco", preventista: null, ultimaCompra: null }] },
    actividad: {
      dia: null,
      preventistas: [{
        id: 2, nombre: "Juan", visitas: 7, resultados: { CON_PEDIDO: 3, SIN_PEDIDO: 3, CERRADO: 1, NO_ATENDIO: 0 },
        motivos: { PRECIO: 1, TIENE_STOCK: 2 }, lejos: 1, pedidosTomados: 3, montoTomado: 87000,
        autoventas: { contado: { cantidad: 0, monto: 0 }, ctaCte: { cantidad: 0, monto: 0 } }, previstos: null, visitados: null,
      }],
      noVisitados: null,
      sinPedido: { total: 1, data: [{ id: 12, nombre: "Despensa Norte", preventista: "Juan", ultimaVisita: "2026-12-22" }] },
    },
  };
  const unDia = {
    ...panel, periodo: "hoy",
    actividad: {
      ...panel.actividad, dia: "2026-12-28",
      preventistas: [{ ...panel.actividad.preventistas[0], previstos: 12, visitados: 6 }],
      noVisitados: { total: 1, data: [{ id: 13, nombre: "Almacén Oeste", preventista: "Juan" }] },
    },
  };
  const pedro = {
    id: 5, nombre: "Pedro", cobrado: { efectivo: 150000, cheque: 50000, transferencia: 1500, total: 201500 },
    gastado: 8000, diferenciaDelMes: -300, paradas: 11, sinRendir: 192000, sinRendirDesde: "2026-12-04T15:00:00.000Z",
  };

  it("muestra lo cobrado en la calle y lo que falta rendir, también si solo hay repartidores (SPEC-CALLE-003 D13)", async () => {
    simularApi({ "/preventa/panel": { ...panel, preventistas: [], calle: [pedro] } });
    dibujar(<PanelPreventa />);
    const cobros = await screen.findByRole("region", { name: "Cobros en la calle" });
    expect(cobros).toHaveTextContent(/Pedro: \$\s?192\.000.* sin rendir desde el 04\/12\/2026/);
    const fila = within(cobros).getByRole("row", { name: /Pedro/ });
    for (const texto of [/150\.000/, /50\.000/, /1\.500/, /8\.000/, /-\$?\s?300/]) expect(fila).toHaveTextContent(texto);
    expect(screen.getByRole("group", { name: "Período" })).toBeInTheDocument();
  });

  const visita = {
    id: 1, fechaHora: "2026-12-28T13:05:00.000Z", cliente: { id: 10, nombre: "Don Pepe" }, preventista: "Juan",
    resultado: "SIN_PEDIDO", motivo: "TIENE_STOCK", notas: "Vuelve el lunes", foto: "https://fotos.example/1", distanciaMetros: 1200,
    lejos: true, fueraDeRuta: true, pedido: null,
  };

  it("muestra las tarjetas, los avisos y las dos listas", async () => {
    simularApi({ "/panel": panel });
    dibujar(<PanelPreventa />);
    expect(await screen.findByText(/1\.240\.000/)).toBeInTheDocument();
    expect(screen.getByText("3 clientes")).toBeInTheDocument();
    expect(screen.getByText(/1 cliente con Beto, que ya no es preventista/)).toBeInTheDocument();
    expect(screen.getByText("Hace 1 día")).toBeInTheDocument();
    expect(screen.getByText("Nunca compró")).toBeInTheDocument();
    expect(screen.getByText("Se muestran los primeros 1.")).toBeInTheDocument();
  });

  it("con vendedores y sin preventistas muestra sus autoventas y los clientes nuevos (SPEC-CALLE-004 D11)", async () => {
    const vendedor = {
      ...panel.actividad.preventistas[0], id: 5, nombre: "Pedro", pedidosTomados: 0, montoTomado: 0,
      autoventas: { contado: { cantidad: 3, monto: 36000 }, ctaCte: { cantidad: 1, monto: 60000 } },
    };
    simularApi({
      "/preventa/panel": {
        ...panel, preventistas: [], avisos: { ...panel.avisos, altasNuevas: 2 },
        actividad: { ...panel.actividad, preventistas: [vendedor] },
      },
    });
    dibujar(<PanelPreventa />);
    const fila = await screen.findByRole("row", { name: /Pedro/ });
    expect(fila).toHaveTextContent(/4Contado \$\s?36\.000.*Cuenta corriente \$\s?60\.000/);
    expect(screen.getByText(/2 clientes de la calle sin revisar/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Revisar" })).toHaveAttribute("href", "/portal-proveedor/preventa/clientes-nuevos");
  });

  it("sin autoventas no agrega la columna", async () => {
    simularApi({ "/panel": panel });
    dibujar(<PanelPreventa />);
    await screen.findByRole("columnheader", { name: "Pedidos tomados" });
    expect(screen.queryByRole("columnheader", { name: "Autoventas" })).toBeNull();
  });

  it("cambia de período", async () => {
    const { fetchMock } = simularApi({ "/panel": panel });
    dibujar(<PanelPreventa />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Este mes" }));
    await waitFor(() => expect(fetchMock.mock.calls.at(-1)?.[0]).toContain("periodo=mes"));
  });

  it("suma lo que pasó en la calle, con los motivos y quién acumula visitas sin pedido", async () => {
    simularApi({ "/panel": panel });
    dibujar(<PanelPreventa />);
    const fila = within(await screen.findByRole("table")).getByRole("row", { name: /Juan/ });
    expect(fila).toHaveTextContent("tiene stock 2, por el precio 1");
    expect(fila).toHaveTextContent(/87\.000/);
    expect(screen.getByRole("heading", { name: "En la calle, esta semana" })).toBeInTheDocument();
    expect(screen.getByText("Despensa Norte")).toBeInTheDocument();
    // Lo previsto y lo no visitado, solo mirando un día (PQ5)
    expect(screen.queryByRole("columnheader", { name: "De su ruta" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /No visitados/ })).toBeNull();
  });

  it("un día muestra lo previsto, los no visitados y cada visita con su foto; se filtra por preventista", async () => {
    const { fetchMock } = simularApi({
      "/panel?periodo=hoy": unDia, "/panel": panel,
      "/visitas": { data: [visita], pagination: { total: 1, page: 1, totalPages: 1 } },
    });
    dibujar(<PanelPreventa />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ver las visitas de un día" }));
    expect(await screen.findByText("6 de 12")).toBeInTheDocument();
    expect(screen.getByText("Almacén Oeste")).toBeInTheDocument();
    expect(await screen.findByText("10:05")).toBeInTheDocument();
    expect(screen.getByText("A 1,2 km del cliente")).toHaveClass("text-amber-700");
    expect(screen.getByText(/Fuera de ruta/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver la foto de Don Pepe" })).toHaveAttribute("href", "https://fotos.example/1");
    await elegir(user, /Visitas de/, "Juan");
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => u.includes("/visitas") && u.includes("preventistaId=2"))).toBe(true),
    );
  });

  it("se puede mirar un día anterior; uno fuera de los 30 días no se pide", async () => {
    const { fetchMock } = simularApi({
      "/panel": unDia,
      "/visitas": { data: [], pagination: { total: 0, page: 1, totalPages: 0 } },
    });
    dibujar(<PanelPreventa />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Hoy" }));
    const campo = await screen.findByLabelText("Día");
    const ayer = sumarDias(fechaArgentina(new Date()), -1);
    fireEvent.change(campo, { target: { value: ayer } });
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => u.includes(`periodo=hoy&fecha=${ayer}`))).toBe(true),
    );
    expect(await screen.findByText("No hay visitas registradas ese día.")).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "2020-01-01" } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u.includes("2020-01-01"))).toBe(false));
  });

  it("sin preventistas explica cómo empezar", async () => {
    simularApi({ "/panel": { ...panel, preventistas: [] } });
    dibujar(<PanelPreventa />);
    expect(await screen.findByText("Para empezar")).toBeInTheDocument();
  });
});
