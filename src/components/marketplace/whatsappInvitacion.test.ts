/**
 * Link de WhatsApp de la página pública de la invitación (SPEC-PROV-003, D5, D15).
 */
import { describe, it, expect } from "vitest";
import {
  numeroComercialPuntoX,
  urlLoginParaInvitacion,
  urlWhatsappTiendaNueva,
} from "./whatsappInvitacion";

const URL_INVITACION = "https://www.puntox.com.ar/invitacion/AbCdEfGhIjKlMnOpQrStUv";

describe("numeroComercialPuntoX (D15)", () => {
  it("usa NEXT_PUBLIC_WHATSAPP_COMERCIAL cuando está", () => {
    expect(
      numeroComercialPuntoX({
        NEXT_PUBLIC_WHATSAPP_COMERCIAL: "+54 9 351 111-2222",
        NEXT_PUBLIC_WHATSAPP_RENOVACION: "5493519999999",
      }),
    ).toBe("5493511112222");
  });

  it("si no está el comercial, usa el de renovación", () => {
    expect(
      numeroComercialPuntoX({ NEXT_PUBLIC_WHATSAPP_RENOVACION: "5493519999999" }),
    ).toBe("5493519999999");
    // Vacío o sin dígitos cuenta como no configurado
    expect(
      numeroComercialPuntoX({
        NEXT_PUBLIC_WHATSAPP_COMERCIAL: "  ",
        NEXT_PUBLIC_WHATSAPP_RENOVACION: "5493519999999",
      }),
    ).toBe("5493519999999");
  });

  it("sin ninguna variable devuelve null", () => {
    expect(numeroComercialPuntoX({})).toBeNull();
  });
});

describe("urlWhatsappTiendaNueva", () => {
  it("arma wa.me con el mensaje del proveedor y la invitación", () => {
    const url = urlWhatsappTiendaNueva({
      nombreProveedor: "Distribuidora Norte",
      urlInvitacion: URL_INVITACION,
      env: { NEXT_PUBLIC_WHATSAPP_COMERCIAL: "5493511112222" },
    });
    expect(url).not.toBeNull();
    const parsed = new URL(url!);
    expect(parsed.origin + parsed.pathname).toBe("https://wa.me/5493511112222");
    expect(parsed.searchParams.get("text")).toBe(
      `Hola, Distribuidora Norte me invitó a comprarle por PuntoX y todavía no tengo cuenta. Invitación: ${URL_INVITACION}`,
    );
  });

  it("devuelve null sin número comercial", () => {
    expect(
      urlWhatsappTiendaNueva({
        nombreProveedor: "Norte",
        urlInvitacion: URL_INVITACION,
        env: {},
      }),
    ).toBeNull();
  });
});

describe("urlLoginParaInvitacion", () => {
  it("manda al login con el callbackUrl de la pantalla de aceptación", () => {
    const url = urlLoginParaInvitacion("AbCdEfGhIjKlMnOpQrStUv");
    expect(url.startsWith("/signin?callbackUrl=")).toBe(true);
    const parsed = new URL(url, "http://localhost");
    expect(parsed.searchParams.get("callbackUrl")).toBe(
      "/compras/marketplace/vincular/AbCdEfGhIjKlMnOpQrStUv",
    );
  });
});
