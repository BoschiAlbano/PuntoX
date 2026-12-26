/**
 * Pestaña "Configuración" del reparto: campos, fechas sin reparto, avisos de D13 y del perfil,
 * guardado (PUT) y vista previa (SPEC-PROV-007, D2, D9, D13, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConfiguracionRepartoTab } from "./ConfiguracionReparto";
import type { ConfiguracionReparto } from "./tipos";

const { addToast, usuario } = vi.hoisted(() => ({
  addToast: vi.fn(),
  usuario: { puedeEscribir: true },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      tenant: { Tipo: "PROVEEDOR" },
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: [],
    }),
}));

const BASE: ConfiguracionReparto = {
  horarioCorte: "18:00",
  diasPreparacion: 1,
  diasEntregaFueraZona: 5,
  fechasSinReparto: [{ fecha: "2099-12-25", motivo: "Navidad" }],
  hayZonas: true,
  tienePerfil: true,
};

const fetchMock = vi.fn();
let configuracion: ConfiguracionReparto;
let respuestaPut: () => Promise<unknown>;

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

function renderPestana() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ConfiguracionRepartoTab />
    </QueryClientProvider>,
  );
}

const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT");

describe("ConfiguracionRepartoTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
    configuracion = BASE;
    respuestaPut = () => respuesta(configuracion);
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return respuestaPut();
      if (url.startsWith("/api/portal-proveedor/reparto/configuracion")) return respuesta(configuracion);
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("carga la configuración en los campos y lista las fechas sin reparto con su motivo", async () => {
    renderPestana();

    expect(await screen.findByLabelText("Horario de corte")).toHaveValue("18:00");
    expect(screen.getByLabelText("Días de preparación")).toHaveValue(1);
    expect(screen.getByLabelText("Días fuera de zona")).toHaveValue(5);
    const lista = screen.getByRole("list", { name: "Fechas sin reparto" });
    expect(within(lista).getByText(/25\/12\/2099/)).toBeInTheDocument();
    expect(within(lista).getByText(/Navidad/)).toBeInTheDocument();
    // Con zonas y perfil no hay avisos
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("los campos vacíos significan sin corte y sin estimación fuera de zona", async () => {
    configuracion = { ...BASE, horarioCorte: null, diasEntregaFueraZona: null, fechasSinReparto: [] };
    renderPestana();

    expect(await screen.findByLabelText("Horario de corte")).toHaveValue("");
    expect(screen.getByLabelText("Sin plazo estimado")).toBeChecked();
    expect(screen.queryByLabelText("Días fuera de zona")).not.toBeInTheDocument();
    expect(screen.getByText("No cargaste fechas sin reparto.")).toBeInTheDocument();
  });

  it("las tres opciones fuera de zona: en el día manda 0, plazo manda N y sin plazo manda null", async () => {
    const user = userEvent.setup();
    renderPestana();
    await screen.findByLabelText("Horario de corte");
    const guardarYLeer = async (n: number) => {
      await user.click(screen.getByRole("button", { name: "Guardar configuración" }));
      await waitFor(() => expect(puts()).toHaveLength(n));
      return JSON.parse(puts()[n - 1][1].body).diasEntregaFueraZona;
    };

    // Arranca con plazo de 5 días
    expect(screen.getByLabelText("Plazo estimado de 1 a 60 días")).toBeChecked();
    expect(screen.getByLabelText("Días fuera de zona")).toHaveValue(5);
    expect(await guardarYLeer(1)).toBe(5);

    await user.click(screen.getByLabelText("Entrega estimada en el día"));
    expect(screen.queryByLabelText("Días fuera de zona")).not.toBeInTheDocument();
    expect(await guardarYLeer(2)).toBe(0);

    await user.click(screen.getByLabelText("Sin plazo estimado"));
    expect(await guardarYLeer(3)).toBeNull();
  });

  it("un 0 guardado se muestra como entrega en el día", async () => {
    configuracion = { ...BASE, diasEntregaFueraZona: 0 };
    renderPestana();

    expect(await screen.findByLabelText("Entrega estimada en el día")).toBeChecked();
  });

  it("sin zonas avisa que la tienda no verá la fecha (D13)", async () => {
    configuracion = { ...BASE, hayZonas: false };
    renderPestana();

    expect(await screen.findByRole("note")).toHaveTextContent(
      "Cargá al menos una zona para que tus clientes vean la fecha.",
    );
  });

  it("sin perfil avisa, lleva al perfil y no deja guardar", async () => {
    configuracion = { ...BASE, tienePerfil: false };
    renderPestana();

    await screen.findByLabelText("Horario de corte");
    expect(screen.getByRole("note")).toHaveTextContent(/completá primero tu perfil comercial/i);
    expect(screen.getByRole("link", { name: "Ir al perfil" })).toHaveAttribute("href", "/portal-proveedor/perfil");
    expect(screen.getByRole("button", { name: "Guardar configuración" })).toBeDisabled();
  });

  it("guarda los cuatro campos juntos con PUT", async () => {
    const user = userEvent.setup();
    renderPestana();

    fireEvent.change(await screen.findByLabelText("Horario de corte"), { target: { value: "17:30" } });
    await user.clear(screen.getByLabelText("Días de preparación"));
    await user.type(screen.getByLabelText("Días de preparación"), "2");
    await user.click(screen.getByLabelText("Sin plazo estimado"));
    await user.click(screen.getByRole("button", { name: "Guardar configuración" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    const [url, init] = puts()[0];
    expect(url).toBe("/api/portal-proveedor/reparto/configuracion");
    expect(JSON.parse(init.body)).toEqual({
      horarioCorte: "17:30",
      diasPreparacion: 2,
      diasEntregaFueraZona: null,
      fechasSinReparto: [{ fecha: "2099-12-25", motivo: "Navidad" }],
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Configuración guardada" })),
    );
  });

  it("vaciar el horario manda null (sin corte)", async () => {
    const user = userEvent.setup();
    renderPestana();

    fireEvent.change(await screen.findByLabelText("Horario de corte"), { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Guardar configuración" }));

    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(JSON.parse(puts()[0][1].body).horarioCorte).toBeNull();
  });

  it("agrega y quita fechas sin reparto, ordenadas, y las manda al guardar", async () => {
    const user = userEvent.setup();
    renderPestana();

    await screen.findByLabelText("Horario de corte");
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2099-01-01" } });
    await user.type(screen.getByLabelText("Motivo (opcional)"), "Año nuevo");
    await user.click(screen.getByRole("button", { name: "Agregar fecha" }));

    const lista = screen.getByRole("list", { name: "Fechas sin reparto" });
    const items = within(lista).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Año nuevo");
    expect(items[1]).toHaveTextContent("Navidad");

    await user.click(within(lista).getByRole("button", { name: /Quitar .*25\/12/ }));
    expect(within(lista).getAllByRole("listitem")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Guardar configuración" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(JSON.parse(puts()[0][1].body).fechasSinReparto).toEqual([{ fecha: "2099-01-01", motivo: "Año nuevo" }]);
  });

  it("no agrega una fecha repetida, pasada ni vacía", async () => {
    const user = userEvent.setup();
    renderPestana();
    await screen.findByLabelText("Horario de corte");

    await user.click(screen.getByRole("button", { name: "Agregar fecha" }));
    expect(screen.getByText("Elegí la fecha")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2020-01-01" } });
    await user.click(screen.getByRole("button", { name: "Agregar fecha" }));
    expect(screen.getByText("La fecha ya pasó")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2099-12-25" } });
    await user.click(screen.getByRole("button", { name: "Agregar fecha" }));
    expect(screen.getByText("Esa fecha ya está en la lista")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Fechas sin reparto" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("valida los rangos antes de guardar", async () => {
    const user = userEvent.setup();
    renderPestana();

    const prep = await screen.findByLabelText("Días de preparación");
    await user.clear(prep);
    await user.type(prep, "45");
    const fuera = screen.getByLabelText("Días fuera de zona");
    await user.clear(fuera);
    await user.type(fuera, "61");
    await user.click(screen.getByRole("button", { name: "Guardar configuración" }));

    expect(await screen.findByText("Tiene que ser un número entero entre 0 y 30")).toBeInTheDocument();
    expect(screen.getByText("Poné un número entero de días entre 1 y 60")).toBeInTheDocument();
    expect(puts()).toHaveLength(0);
  });

  it("muestra el error de la API al guardar", async () => {
    respuestaPut = () => respuesta({ error: { message: "Completá primero tu perfil comercial" } }, 409);
    const user = userEvent.setup();
    renderPestana();

    await user.click(await screen.findByRole("button", { name: "Guardar configuración" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Completá primero tu perfil comercial");
    expect(addToast).not.toHaveBeenCalled();
  });

  it("sin permiso de escritura los campos quedan bloqueados y no hay guardar", async () => {
    usuario.puedeEscribir = false;
    renderPestana();

    expect(await screen.findByLabelText("Horario de corte")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Guardar configuración" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Agregar fecha" })).not.toBeInTheDocument();
  });

  it("si no se puede cargar, ofrece reintentar", async () => {
    fetchMock.mockImplementation(() => respuesta({ error: { message: "Sin permiso" } }, 403));
    renderPestana();

    expect(await screen.findByRole("alert")).toHaveTextContent("Sin permiso");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
