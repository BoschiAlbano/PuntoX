/**
 * Tests para Cajas: render y filtros.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import Cajas from "./Cajas";
import { useCajasQuery } from "@/hooks/useCajasQuery";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

vi.mock("@/hooks/useCajasQuery", () => ({
  useCajasQuery: vi.fn(() => ({
    data: { data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    isFetching: false,
  })),
}));

vi.mock("@/hooks/useCaja", () => ({
  Caja: {},
}));

vi.mock("@/components/shared/GenericTable", () => ({
  default: (props: any) => (
    <div data-testid="generic-table">
      <input placeholder={props.searchPlaceholder || "Buscar..."} />
      <p>{props.emptyText}</p>
      {/* Los filtros de Cajas se inyectan en la barra de la tabla */}
      {props.extraRightContent}
      <output data-testid="pagination-meta">{JSON.stringify(props.paginationMeta)}</output>
      <button onClick={() => props.onPageChange(2)}>ir-a-pagina-2</button>
      {/* Una fila por caja, con cada celda renderizada por el componente */}
      {(props.data ?? []).map((item: any) => (
        <div key={item.Id} data-testid={`fila-${item.Id}`}>
          {props.columns.map((c: any) => (
            <div key={c.uid} data-testid={`celda-${item.Id}-${c.uid}`}>
              {props.renderCell(item, c.uid)}
            </div>
          ))}
        </div>
      ))}
    </div>
  ),
  Column: {},
}));

vi.mock("@/hooks/useDebounce", () => ({
  useDebounce: vi.fn((val: string) => val),
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

const EMPLEADOS = {
  data: [
    { usuarioId: 7, nombreCompleto: "Ana López", username: "ana" },
    { usuarioId: 9, nombreCompleto: "Juan Pérez", username: "juan" },
    // Invitado: sin usuario, no puede haber abierto una caja
    { usuarioId: null, nombreCompleto: "Invitado Sin Usuario", username: null },
  ],
};

describe("Cajas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => EMPLEADOS })),
    );
    // Los tests que cambian la respuesta no pisan a los demás
    vi.mocked(useCajasQuery).mockReturnValue({
      data: { data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
      isFetching: false,
    } as any);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renderiza la tabla con búsqueda por usuario y texto vacío propio", () => {
    renderWithProviders(<Cajas />);
    expect(screen.getByPlaceholderText("Buscar por usuario...")).toBeInTheDocument();
    expect(
      screen.getByText("No se encontraron cajas con los filtros seleccionados"),
    ).toBeInTheDocument();
  });

  it("muestra los filtros de estado (Todas por defecto) y rango de fechas", () => {
    renderWithProviders(<Cajas />);
    expect(screen.getAllByText("Todas").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Desde")).toBeInTheDocument();
    expect(screen.getByLabelText("Hasta")).toBeInTheDocument();
    // "Limpiar fechas" solo aparece con alguna fecha cargada
    expect(screen.queryByLabelText("Limpiar fechas")).toBeNull();
  });

  describe("paginación estándar (`pagination`)", () => {
    it("pasa a la tabla la `pagination` de la API tal cual", () => {
      const pagination = { total: 42, page: 2, limit: 10, totalPages: 5 };
      vi.mocked(useCajasQuery).mockReturnValue({
        data: { data: [], pagination },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
        isFetching: false,
      } as any);
      renderWithProviders(<Cajas />);
      expect(JSON.parse(screen.getByTestId("pagination-meta").textContent!)).toEqual(pagination);
    });

    it("mientras no hay datos usa una paginación vacía válida", () => {
      vi.mocked(useCajasQuery).mockReturnValue({
        data: undefined,
        isLoading: true,
        isError: false,
        refetch: vi.fn(),
        isFetching: true,
      } as any);
      renderWithProviders(<Cajas />);
      expect(JSON.parse(screen.getByTestId("pagination-meta").textContent!)).toEqual({
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      });
    });

    it("al cambiar de página vuelve a consultar con esa página", () => {
      vi.mocked(useCajasQuery).mockReturnValue({
        data: { data: [], pagination: { total: 30, page: 1, limit: 10, totalPages: 3 } },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
        isFetching: false,
      } as any);
      renderWithProviders(<Cajas />);
      fireEvent.click(screen.getByText("ir-a-pagina-2"));
      expect(useCajasQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2, limit: 10, estado: "todas" }),
      );
    });
  });

  describe("columna Arqueo", () => {
    const base = {
      UsuarioApertura: { Id: 1, Nombre: "juan", NombreCompleto: "Juan Pérez" },
      UsuarioCierre: { Id: 2, Nombre: "ana", NombreCompleto: "Ana López" },
      FechaApertura: "2026-12-10T11:00:00.000Z",
      MontoInicial: 1000,
      MontoCierre: 5890,
    };
    const cerrada = (extra: Record<string, unknown>) => ({
      ...base,
      FechaCierre: "2026-12-10T23:30:00.000Z",
      ...extra,
    });

    function mostrar(cajas: Record<string, unknown>[]) {
      vi.mocked(useCajasQuery).mockReturnValue({
        data: {
          data: cajas,
          pagination: { total: cajas.length, page: 1, limit: 10, totalPages: 1 },
        },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
        isFetching: false,
      } as any);
      renderWithProviders(<Cajas />);
    }
    const celda = (id: number, uid: string) => screen.getByTestId(`celda-${id}-${uid}`);

    it("tiene la columna Arqueo entre Monto Cierre y Ganancia", () => {
      mostrar([cerrada({ Id: 1, EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: "-100.00" })]);
      const uids = Array.from(
        screen.getByTestId("fila-1").querySelectorAll("[data-testid^='celda-1-']"),
      ).map((e) => e.getAttribute("data-testid"));
      expect(uids.indexOf("celda-1-arqueo")).toBe(uids.indexOf("celda-1-montoCierre") + 1);
      expect(uids.indexOf("celda-1-ganancia")).toBe(uids.indexOf("celda-1-arqueo") + 1);
    });

    it("caja cerrada con arqueo guardado: muestra la diferencia", () => {
      mostrar([
        cerrada({ Id: 1, EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: "-100.00" }),
        cerrada({ Id: 2, EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: "25.50" }),
        cerrada({ Id: 3, EfectivoEsperadoCierre: "5890.00", DiferenciaCierre: "0.00" }),
      ]);
      expect(celda(1, "arqueo")).toHaveTextContent("Faltan $100,00");
      expect(celda(2, "arqueo")).toHaveTextContent("Sobran $25,50");
      expect(celda(3, "arqueo")).toHaveTextContent("Sin diferencia");
    });

    it("legacy (cerrada sin arqueo guardado): 'Sin arqueo (anterior)', sin inventar diferencia", () => {
      mostrar([
        cerrada({ Id: 1, EfectivoEsperadoCierre: null, DiferenciaCierre: null }),
        // Sin los campos (cajas anteriores a la migración)
        cerrada({ Id: 2 }),
        // Esperado sin diferencia guardada: tampoco se reconstruye
        cerrada({ Id: 3, EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: null }),
      ]);
      for (const id of [1, 2, 3]) {
        expect(celda(id, "arqueo")).toHaveTextContent("Sin arqueo (anterior)");
        expect(celda(id, "arqueo")).not.toHaveTextContent(/Sobran|Faltan|Sin diferencia/);
      }
    });

    it("caja abierta: todavía no hay arqueo, solo un guión", () => {
      mostrar([{ ...base, Id: 1, FechaCierre: null, MontoCierre: null }]);
      expect(celda(1, "arqueo").textContent).toBe("-");
      expect(celda(1, "arqueo")).not.toHaveTextContent("Sin arqueo (anterior)");
    });

    it("el cierre excepcional se rotula en la columna Cierre", () => {
      mostrar([
        cerrada({ Id: 1, TipoCierre: "EXCEPCIONAL", EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: "0.00" }),
        cerrada({ Id: 2, TipoCierre: "ORDINARIO", EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: "0.00" }),
      ]);
      expect(celda(1, "cierre")).toHaveTextContent("cierre excepcional");
      expect(celda(2, "cierre")).not.toHaveTextContent("cierre excepcional");
    });

    it("no hay botón de reabrir: la única acción es ver el detalle", () => {
      mostrar([cerrada({ Id: 1, EfectivoEsperadoCierre: "5990.00", DiferenciaCierre: "0.00" })]);
      const acciones = within(celda(1, "acciones"));
      expect(acciones.getAllByRole("button")).toHaveLength(1);
      expect(screen.queryByRole("button", { name: /reabrir/i })).toBeNull();
    });
  });

  describe("filtros del historial", { timeout: 15000 }, () => {
    const ultimaConsulta = () =>
      vi.mocked(useCajasQuery).mock.calls.at(-1)![0] as Record<string, unknown>;

    async function elegir(nombreSelect: RegExp, opcion: string | RegExp) {
      fireEvent.click(screen.getByRole("button", { name: nombreSelect }));
      fireEvent.click(await screen.findByRole("option", { name: opcion }));
    }

    it("todos los filtros tienen nombre accesible y arrancan sin filtro", () => {
      renderWithProviders(<Cajas />);
      for (const nombre of [
        /Estado de la caja/,
        /Modalidad de caja/,
        /Responsable/,
        /Tipo de cierre/,
        /Usuario de cierre/,
      ]) {
        expect(screen.getByRole("button", { name: nombre })).toBeInTheDocument();
      }
      const f = ultimaConsulta();
      expect(f.modalidad).toBeUndefined();
      expect(f.tipoCierre).toBeUndefined();
      expect(f.responsableId).toBeUndefined();
      expect(f.usuarioCierreId).toBeUndefined();
      expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull();
    });

    it("modalidad: ofrece las tres y consulta con la elegida, volviendo a la página 1", async () => {
      renderWithProviders(<Cajas />);
      fireEvent.click(screen.getByText("ir-a-pagina-2"));
      expect(ultimaConsulta().page).toBe(2);

      fireEvent.click(screen.getByRole("button", { name: /Modalidad de caja/ }));
      for (const etiqueta of ["Turno único", "Compartida", "Caja por usuario"]) {
        expect(await screen.findByRole("option", { name: etiqueta })).toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole("option", { name: "Caja por usuario" }));

      await waitFor(() =>
        expect(ultimaConsulta()).toMatchObject({ modalidad: "POR_USUARIO", page: 1 }),
      );
    });

    it("estado: al pasar a Cerradas la página vuelve a 1", async () => {
      renderWithProviders(<Cajas />);
      fireEvent.click(screen.getByText("ir-a-pagina-2"));
      await elegir(/Estado de la caja/, "Cerradas");
      await waitFor(() =>
        expect(ultimaConsulta()).toMatchObject({ estado: "cerrada", page: 1 }),
      );
    });

    it("tipo de cierre: Ordinario y Excepcional, y se puede volver a todos", async () => {
      renderWithProviders(<Cajas />);
      await elegir(/Tipo de cierre/, "Excepcional");
      await waitFor(() => expect(ultimaConsulta().tipoCierre).toBe("EXCEPCIONAL"));
      await elegir(/Tipo de cierre/, "Ordinario");
      await waitFor(() => expect(ultimaConsulta().tipoCierre).toBe("ORDINARIO"));
      await elegir(/Tipo de cierre/, "Todos los cierres");
      await waitFor(() => expect(ultimaConsulta().tipoCierre).toBeUndefined());
    });

    it("responsable y usuario de cierre salen de los empleados con usuario", async () => {
      renderWithProviders(<Cajas />);
      fireEvent.click(screen.getByText("ir-a-pagina-2"));
      await elegir(/Responsable/, "Ana López");
      await waitFor(() =>
        expect(ultimaConsulta()).toMatchObject({ responsableId: 7, page: 1 }),
      );
      fireEvent.click(screen.getByText("ir-a-pagina-2"));
      await elegir(/Usuario de cierre/, "Juan Pérez");
      await waitFor(() =>
        expect(ultimaConsulta()).toMatchObject({
          responsableId: 7,
          usuarioCierreId: 9,
          page: 1,
        }),
      );
      expect(fetch).toHaveBeenCalledWith("/api/empleados?limit=100", expect.anything());
      // El invitado no tiene usuario: no es una opción
      fireEvent.click(screen.getByRole("button", { name: /Usuario de cierre/ }));
      await screen.findByRole("option", { name: "Juan Pérez" });
      expect(screen.queryByRole("option", { name: "Invitado Sin Usuario" })).toBeNull();
    });

    it("sin acceso a empleados usa los usuarios de las cajas listadas", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) })));
      vi.mocked(useCajasQuery).mockReturnValue({
        data: {
          data: [
            {
              Id: 1,
              FechaApertura: "2026-12-10T11:00:00.000Z",
              FechaCierre: null,
              UsuarioApertura: { Id: 4, Nombre: "luis", NombreCompleto: "Luis Gómez" },
              UsuarioCierre: null,
            },
          ],
          pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
        },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
        isFetching: false,
      } as any);
      renderWithProviders(<Cajas />);
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      await elegir(/Responsable/, "Luis Gómez");
      await waitFor(() => expect(ultimaConsulta().responsableId).toBe(4));
    });

    it("Limpiar filtros quita los cuatro filtros nuevos y conserva estado y fechas", async () => {
      renderWithProviders(<Cajas />);
      await elegir(/Modalidad de caja/, "Compartida");
      await elegir(/Tipo de cierre/, "Excepcional");
      await elegir(/Responsable/, "Ana López");
      await elegir(/Estado de la caja/, "Cerradas");
      fireEvent.click(await screen.findByRole("button", { name: "Limpiar filtros" }));
      await waitFor(() => {
        const f = ultimaConsulta();
        expect(f.modalidad).toBeUndefined();
        expect(f.tipoCierre).toBeUndefined();
        expect(f.responsableId).toBeUndefined();
        expect(f.estado).toBe("cerrada");
        expect(f.page).toBe(1);
      });
      expect(screen.queryByRole("button", { name: "Limpiar filtros" })).toBeNull();
    });
  });
});
