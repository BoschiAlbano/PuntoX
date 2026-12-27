/**
 * Promociones de los proveedores de la tienda (SPEC-PROV-013, D12).
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { promocionTienda } from "./fixtures-promociones";
import Promociones from "./Promociones";
import { TarjetaPromocion } from "./TarjetaPromocion";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const pagina = (data: unknown[], extra: Record<string, unknown> = {}) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 12, totalPages: data.length ? 1 : 0, ...extra },
});
const api = (respuesta: () => Promise<unknown>) =>
  simularApi((url) => (url.startsWith("/api/marketplace/promociones") ? respuesta() : undefined));

describe("Promociones", () => {
  it("muestra la carga y después cada promoción con su proveedor, marca, vigencia y precios", async () => {
    api(() => respuestaJson(pagina([promocionTienda()])));
    renderConQuery(<Promociones />);
    expect(screen.getByTestId("promociones-cargando")).toHaveAttribute("aria-busy", "true");

    const tarjeta = await screen.findByTestId("tarjeta-promocion");
    expect(screen.queryByTestId("promociones-cargando")).toBeNull();
    expect(tarjeta).toHaveTextContent("Semana de la galletita");
    expect(tarjeta).toHaveTextContent("Distribuidora Norte");
    expect(tarjeta).toHaveTextContent("Promo -20 %");
    expect(tarjeta).toHaveTextContent("Hasta el 13/12 · 6 productos");
    const articulos = within(tarjeta).getAllByRole("listitem");
    expect(articulos).toHaveLength(4);
    expect(articulos[0]).toHaveTextContent("Precio de lista: $10.000Precio con promoción: $8.000");
    expect(within(tarjeta).getByRole("button", { name: /ver productos en promoción/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/productos?proveedor=100&enPromocion=true",
    );
  });

  it("sin promociones lo dice", async () => {
    api(() => respuestaJson(pagina([])));
    renderConQuery(<Promociones />);
    expect(await screen.findByText(/no tienen promociones vigentes/i)).toBeInTheDocument();
  });

  it("si falla muestra el error y deja reintentar", async () => {
    let falla = true;
    api(() => (falla ? respuestaError(500, "Se cortó") : respuestaJson(pagina([promocionTienda()]))));
    renderConQuery(<Promociones />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Se cortó");
    expect(screen.queryByText(/no tienen promociones/i)).toBeNull();
    falla = false;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByTestId("tarjeta-promocion")).toBeInTheDocument();
  });

  it("pagina de a 12", async () => {
    const fetchMock = api(() => respuestaJson(pagina([promocionTienda()], { total: 13, totalPages: 2 })));
    renderConQuery(<Promociones />);
    await screen.findByTestId("tarjeta-promocion");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/marketplace/promociones?page=1&limit=12");
    fireEvent.click(screen.getByRole("button", { name: /pagination item 2/i }));
    await waitFor(() => expect(fetchMock.mock.lastCall?.[0]).toBe("/api/marketplace/promociones?page=2&limit=12"));
  });
});

describe("TarjetaPromocion", () => {
  it("con precio especial dice 'Promo', y respeta el máximo de artículos", () => {
    render(
      <TarjetaPromocion
        promocion={promocionTienda({ tipo: "PRECIO_ESPECIAL", porcentaje: null, cantidadArticulos: 1 })}
        maxArticulos={2}
      />,
    );
    expect(screen.getByTestId("marca-promo").textContent).toBe("Promo");
    expect(screen.getByText(/1 producto$/)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
