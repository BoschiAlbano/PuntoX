/**
 * Tests de AddStockModal ("Sumar stock"): qué pasa cuando el guardado sale bien o falla.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { addToast } from "@heroui/react";
import AddStockModal from "./AddStockModal";
import type { Producto } from "@/lib/validations/producto.schema";

vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<object>("@heroui/react")),
  addToast: vi.fn(),
}));

const producto = { Id: 1, Descripcion: "Yerba", Stock: 10, TipoVenta: "UNIDAD" } as unknown as Producto;

function abrir(onConfirm: (cantidad: number) => Promise<void>) {
  const onClose = vi.fn();
  render(<AddStockModal isOpen onClose={onClose} product={producto} onConfirm={onConfirm} />);
  return { onClose, confirmar: () => fireEvent.click(screen.getByRole("button", { name: "Sumar Stock" })) };
}

describe("AddStockModal", () => {
  beforeEach(() => vi.clearAllMocks());

  it("si el servidor rechaza el guardado, muestra su mensaje y deja el modal abierto", async () => {
    const { onClose, confirmar } = abrir(
      vi.fn().mockRejectedValue({ error: { code: "FORBIDDEN", message: "No tenés permiso para modificar productos" } }),
    );
    confirmar();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "No tenés permiso para modificar productos", color: "danger" }),
      ),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("si la respuesta no trae mensaje, avisa igual", async () => {
    const { confirmar } = abrir(vi.fn().mockRejectedValue({}));
    confirmar();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "No se pudo sumar el stock", color: "danger" }),
      ),
    );
  });

  it("si sale bien, cierra y no muestra error", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const { onClose, confirmar } = abrir(onConfirm);
    confirmar();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(1);
    expect(addToast).not.toHaveBeenCalled();
  });
});
