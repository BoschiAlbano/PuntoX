/**
 * Link y texto de la invitación (SPEC-PROV-003, D3).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { textoWhatsappInvitacion, urlInvitacion } from "./urlInvitacion";

afterEach(() => vi.unstubAllEnvs());

describe("urlInvitacion", () => {
  it("arma {origen}/invitacion/{token}", () => {
    expect(urlInvitacion("abc123", "https://app.puntox.com.ar")).toBe(
      "https://app.puntox.com.ar/invitacion/abc123",
    );
  });

  it("saca la barra final del origen", () => {
    expect(urlInvitacion("abc", "http://localhost:3000/")).toBe("http://localhost:3000/invitacion/abc");
  });

  it("sin origen usa NEXT_PUBLIC_SITE_URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://staging.puntox.com.ar/");
    expect(urlInvitacion("abc")).toBe("https://staging.puntox.com.ar/invitacion/abc");
  });

  it("sin origen ni variable usa el dominio de PuntoX", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(urlInvitacion("abc")).toBe("https://www.puntox.com.ar/invitacion/abc");
  });
});

describe("textoWhatsappInvitacion", () => {
  it("nombra al proveedor e incluye el link", () => {
    expect(textoWhatsappInvitacion("Distribuidora Norte", "https://x/invitacion/abc")).toBe(
      "Distribuidora Norte te invita a comprarle por PuntoX. Entrá a este link para aceptar: https://x/invitacion/abc",
    );
  });

  it("sin nombre usa un genérico", () => {
    expect(textoWhatsappInvitacion("  ", "https://x")).toContain("Tu proveedor te invita");
  });
});
