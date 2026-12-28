/**
 * Tests mínimos para GenericCrud: render con props mínimas.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { useGenericApi } from "@/hooks/useGenericApi";
import GenericCrud from "./GenericCrud";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
    useDisclosure: () => ({ isOpen: false, onOpen: vi.fn(), onClose: vi.fn() }),
    Modal: ({ children }: any) => <div data-testid="modal">{children}</div>,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: () => null,
    ModalBody: () => null,
    ModalFooter: () => null,
  };
});
vi.mock("@/hooks/useGenericApi", () => ({
  useGenericApi: vi.fn(() => ({
    data: [],
    paginationMeta: { page: 1, limit: 10, total: 0, totalPages: 0 },
    isLoading: false,
    isFetching: false,
    isError: false,
    saveMutation: { mutateAsync: vi.fn(), isPending: false },
    deleteMutation: { mutateAsync: vi.fn(), isPending: false },
    hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
    refetch: vi.fn(),
    prefetchWithParams: vi.fn(),
  })),
}));
vi.mock("@/lib/auth/errorHandler", () => ({ handleError: vi.fn() }));
// GenericCrud sincroniza filtros con la URL (useRouter/useSearchParams/usePathname).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/marcas",
  useSearchParams: () => new URLSearchParams(),
}));

const mockForm = ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>Form</div> : null);
const columns = [{ uid: "Descripcion", name: "Descripción" }];
const renderCell = () => null;

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

describe("GenericCrud", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renderiza sin crash con props mínimas", () => {
    renderWithProviders(
      <GenericCrud
        apiPath="/api/marcas"
        queryKey="marcas"
        columns={columns}
        renderCell={renderCell}
        FormComponent={mockForm as any}
        title="Marcas"
      />
    );
    expect(screen.getByPlaceholderText(/buscar/i)).toBeInTheDocument();
  });

  it("con fetchAllIds, 'todos los resultados' trae los ids de una vez; un filtro propio reinicia la selección", async () => {
    const user = userEvent.setup();
    const base = vi.mocked(useGenericApi).getMockImplementation()!;
    vi.mocked(useGenericApi).mockImplementation(((...args: Parameters<typeof useGenericApi>) => ({
      ...base(...args),
      data: [{ Id: 1 }, { Id: 2 }],
      paginationMeta: { page: 1, limit: 10, total: 30, totalPages: 3 },
    })) as never);
    const fetchAllIds = vi.fn().mockResolvedValue(["1", "2", "3"]);
    const onAction = vi.fn();
    const crud = (zonaId: number) => (
      <GenericCrud
        apiPath="/api/x" queryKey="x" columns={columns} renderCell={(i: any) => <span>Fila {i.Id}</span>}
        FormComponent={mockForm as any} enableBulkActions showBulkSoftDelete={false}
        getApiExtraParams={() => ({ zonaId })} fetchAllIds={fetchAllIds}
        bulkActionsDropdown={[{ key: "a", label: "Asignar", onAction }]}
      />
    );
    const queryClient = new QueryClient();
    const envolver = (id: number) => <QueryClientProvider client={queryClient}>{crud(id)}</QueryClientProvider>;
    const { rerender } = render(envolver(1));
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.click(await screen.findByRole("button", { name: "Seleccionar los 30" }));
    await user.click(screen.getAllByRole("button", { name: /^más opciones/i })[0]);
    await user.click(await screen.findByRole("menuitem", { name: "Asignar", hidden: true }));
    await waitFor(() => expect(onAction).toHaveBeenCalled());
    expect(fetchAllIds).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0]).toMatchObject({ ids: ["1", "2", "3"], totalCount: 30 });

    await act(async () => rerender(envolver(2)));
    await waitFor(() => expect(screen.getAllByRole("checkbox").every((c) => !(c as HTMLInputElement).checked)).toBe(true));
    vi.mocked(useGenericApi).mockImplementation(base);
  }, 15000);
});
