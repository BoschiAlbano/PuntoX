/**
 * Pantalla de aceptación de la invitación (SPEC-PROV-003, D4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import VincularPage from "./page";

vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title }: any) => <h1>{title}</h1>,
}));
vi.mock("@/components/marketplace/VincularInvitacion", () => ({
  default: ({ token }: { token: string }) => <div>invitacion-{token}</div>,
}));

describe("/compras/marketplace/vincular/[token]", () => {
  it("le pasa el token del link al componente de aceptación", async () => {
    const ui = await VincularPage({ params: Promise.resolve({ token: "AbCdEfGhIjKlMnOpQrStUv" }) });
    render(ui);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getByText("invitacion-AbCdEfGhIjKlMnOpQrStUv")).toBeInTheDocument();
  });
});
