/**
 * Onboarding: los pasos salen de `pasosOnboarding(tipo)` (SPEC-PROV-002, D10).
 * Una tienda ve los 5 pasos de siempre (R8); el proveedor suma "Perfil comercial".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import OnboardingPage from "./page";

const { estado } = vi.hoisted(() => ({
  estado: { tipo: undefined as string | undefined },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));
vi.mock("@/store/useUserStore", () => {
  const state = () => ({
    refreshUserData: vi.fn(),
    tenant: { Tipo: estado.tipo },
  });
  return { useUserStore: (selector: (s: any) => unknown) => selector(state()) };
});
vi.mock("@/components/configuracion/PerfilTab", () => ({
  PerfilTab: () => <div>contenido-perfil</div>,
}));
vi.mock("@/components/configuracion/FiscalTab", () => ({
  FiscalTab: () => <div>contenido-fiscal</div>,
}));
vi.mock("@/components/configuracion/VentasTab", () => ({
  VentasTab: () => <div>contenido-ventas</div>,
}));
vi.mock("@/components/configuracion/SeguridadTab", () => ({
  SeguridadTab: () => <div>contenido-seguridad</div>,
}));
vi.mock("@/components/configuracion/NotificacionesTab", () => ({
  NotificacionesTab: () => <div>contenido-notificaciones</div>,
}));
vi.mock("@/components/portal-proveedor/PerfilComercialForm", () => ({
  PerfilComercialForm: () => <div>contenido-perfil-comercial</div>,
}));

const siguiente = () =>
  fireEvent.click(screen.getByRole("button", { name: /siguiente paso/i }));

describe("OnboardingPage", () => {
  beforeEach(() => {
    estado.tipo = undefined;
  });

  describe("tienda (R8)", () => {
    it.each([undefined, "TIENDA"])(
      "con tipo %s muestra los 5 pasos de siempre, en orden y con sus textos",
      (tipo) => {
        estado.tipo = tipo;
        render(<OnboardingPage />);
        const titulos = ["Perfil de Negocio", "Facturación (AFIP)", "Preferencias", "Seguridad", "Notificaciones"];
        for (const t of titulos) expect(screen.getByText(t)).toBeInTheDocument();
        expect(screen.queryByText("Perfil comercial")).toBeNull();
        // El orden del stepper
        const textos = titulos.map((t) => screen.getByText(t));
        textos.slice(1).forEach((el, i) => {
          expect(
            textos[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
          ).toBeTruthy();
        });
      },
    );

    it("recorre los 5 pasos y termina en 'Finalizar Configuración'", () => {
      render(<OnboardingPage />);
      expect(screen.getByText("contenido-perfil")).toBeInTheDocument();
      siguiente();
      expect(screen.getByText("contenido-fiscal")).toBeInTheDocument();
      siguiente();
      expect(screen.getByText("contenido-ventas")).toBeInTheDocument();
      siguiente();
      expect(screen.getByText("contenido-seguridad")).toBeInTheDocument();
      siguiente();
      expect(screen.getByText("contenido-notificaciones")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /finalizar configuración/i }),
      ).toBeInTheDocument();
      expect(screen.queryByText("contenido-perfil-comercial")).toBeNull();
    });
  });

  describe("proveedor", () => {
    beforeEach(() => {
      estado.tipo = "PROVEEDOR";
    });

    it("suma 'Perfil comercial' justo después de 'Perfil de Negocio'", () => {
      render(<OnboardingPage />);
      const perfil = screen.getByText("Perfil de Negocio");
      const comercial = screen.getByText("Perfil comercial");
      const fiscal = screen.getByText("Facturación (AFIP)");
      expect(
        perfil.compareDocumentPosition(comercial) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        comercial.compareDocumentPosition(fiscal) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("el segundo paso es el formulario del perfil comercial y después sigue Facturación", () => {
      render(<OnboardingPage />);
      expect(screen.getByText("contenido-perfil")).toBeInTheDocument();
      siguiente();
      expect(screen.getByText("contenido-perfil-comercial")).toBeInTheDocument();
      siguiente();
      expect(screen.getByText("contenido-fiscal")).toBeInTheDocument();
    });

    it("tiene 6 pasos: 'Finalizar' recién en el último", () => {
      render(<OnboardingPage />);
      for (let i = 0; i < 5; i++) siguiente();
      expect(screen.getByText("contenido-notificaciones")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /finalizar configuración/i }),
      ).toBeInTheDocument();
    });
  });
});
