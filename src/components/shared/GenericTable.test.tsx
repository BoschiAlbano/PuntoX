/**
 * Tests para el componente GenericTable.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { addToast } from "@heroui/react";
import GenericTable, { Column } from "./GenericTable";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

vi.mock("react-to-print", () => ({
  useReactToPrint: () => vi.fn(),
}));

vi.mock("lucide-react", () => ({
  Check: () => <span data-testid="icon-check" />,
  ChevronRight: () => <span data-testid="icon-chevron-right" />,
  ChevronDown: () => <span data-testid="icon-chevron-down" />,
  Columns2: () => <span data-testid="icon-columns" />,
  Download: () => <span data-testid="icon-download" />,
  FileSpreadsheet: () => <span data-testid="icon-file-spreadsheet" />,
  LayoutGrid: () => <span data-testid="icon-layout-grid" />,
  Lock: () => <span data-testid="icon-lock" />,
  Menu: () => <span data-testid="icon-menu" />,
  Plus: () => <span data-testid="icon-plus" />,
  Printer: () => <span data-testid="icon-printer" />,
  RefreshCcw: () => <span data-testid="icon-refresh" />,
  Search: () => <span data-testid="icon-search" />,
  Table: () => <span data-testid="icon-table" />,
  X: () => <span data-testid="icon-x" />,
}));

vi.mock("@/hooks/useDebounce", () => ({
  useDebounce: vi.fn((val: string) => val),
}));

vi.mock("@/hooks/useProductos", () => ({
  PaginationMeta: {},
}));

describe("GenericTable", () => {
  const mockColumns: Column[] = [
    { uid: "id", name: "ID" },
    { uid: "name", name: "Nombre" },
  ];

  const mockData = [
    { Id: 1, name: "Item 1" },
    { Id: 2, name: "Item 2" },
  ];

  const mockRenderCell = (
    item: (typeof mockData)[0],
    columnKey: string | number,
  ) => {
    if (columnKey === "id") return item.Id;
    if (columnKey === "name") return item.name;
    return null;
  };

  const defaultProps = {
    data: mockData,
    columns: mockColumns,
    renderCell: mockRenderCell,
    isLoading: false,
    isError: false,
    search: "",
    onSearchChange: vi.fn(),
    page: 1,
    onPageChange: vi.fn(),
    paginationMeta: {
      total: 2,
      page: 1,
      limit: 10,
      totalPages: 1,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Mock window.innerWidth
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1024,
    });
  });

  it("renderiza búsqueda y tabla", () => {
    render(<GenericTable {...defaultProps} />);

    const searchInput = screen.getByLabelText("Buscar en la tabla");
    expect(searchInput).toBeInTheDocument();

    const table = screen.getByLabelText("Tabla de datos");
    expect(table).toBeInTheDocument();
  });

  it("muestra texto vacío cuando no hay datos", () => {
    const emptyText = "No hay registros disponibles";
    render(<GenericTable {...defaultProps} data={[]} emptyText={emptyText} />);

    // Se busca dentro de la tabla visible: el componente también renderiza
    // una tabla de impresión oculta (aria-hidden) con el mismo contenido.
    const table = screen.getByLabelText("Tabla de datos");
    expect(within(table).getByText(emptyText)).toBeInTheDocument();
  });

  it("muestra botón Nuevo cuando onNewClick es proporcionado", () => {
    const onNewClick = vi.fn();
    render(<GenericTable {...defaultProps} onNewClick={onNewClick} />);

    const newButton = screen.getByLabelText("Nuevo");
    expect(newButton).toBeInTheDocument();
    expect(newButton).toHaveClass("crud-action-button");
    expect(newButton).toHaveStyle({
      backgroundColor: "var(--crud-action)",
      color: "rgb(255, 255, 255)",
    });
  });

  it("con el límite del plan alcanzado, Nuevo se ve y al tocarlo avisa en vez de abrir el alta", () => {
    const onNewClick = vi.fn();
    render(
      <GenericTable
        {...defaultProps}
        onNewClick={onNewClick}
        newButtonDisabled
        newButtonDisabledMessage="Tu plan permite hasta 1 sucursales"
      />,
    );

    const newButton = screen.getByLabelText("Nuevo");
    expect(newButton).not.toBeDisabled();
    expect(newButton).toHaveAttribute("aria-disabled", "true");
    expect(newButton).toHaveStyle({ backgroundColor: "var(--crud-action)" });
    expect(within(newButton).getByTestId("icon-lock")).toBeInTheDocument();

    fireEvent.click(newButton);
    expect(onNewClick).not.toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Llegaste al límite de tu plan",
        description: "Tu plan permite hasta 1 sucursales. Para agregar más, actualizá tu plan.",
      }),
    );
  });

  it("renderiza datos en la tabla", () => {
    render(<GenericTable {...defaultProps} />);

    // Verificar que los datos se renderizan en la tabla visible
    // (no en la tabla de impresión oculta, que duplica el contenido).
    const table = within(screen.getByLabelText("Tabla de datos"));
    expect(table.getByText("1")).toBeInTheDocument();
    expect(table.getByText("Item 1")).toBeInTheDocument();
    expect(table.getByText("2")).toBeInTheDocument();
    expect(table.getByText("Item 2")).toBeInTheDocument();
  });
});
