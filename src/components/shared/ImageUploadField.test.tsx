/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ImageUploadField } from "./ImageUploadField";

const selector = (c: HTMLElement) => c.querySelector('input[type="file"]')!;

it("entrega la imagen elegida en base64, sin el prefijo", async () => {
  const onChange = vi.fn();
  const { container } = render(<ImageUploadField onChange={onChange} />);
  const file = new File(["hola"], "a.png", { type: "image/png" });
  fireEvent.change(selector(container), { target: { files: [file] } });
  await waitFor(() => expect(onChange).toHaveBeenCalledExactlyOnceWith(file, btoa("hola")));
});

it("cerrar el selector sin elegir no quita la que estaba; la X, sí", () => {
  const onChange = vi.fn();
  const { container } = render(<ImageUploadField onChange={onChange} previewUrl="aG9sYQ==" />);
  fireEvent.change(selector(container), { target: { files: [] } });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Quitar imagen" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(null, "");
});
