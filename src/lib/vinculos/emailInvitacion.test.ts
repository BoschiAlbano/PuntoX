/**
 * Email de la invitación (SPEC-PROV-003, D3): texto, CTA, vencimiento y envío simulado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { sendEmail } from "@/lib/email/send";
import { armarEmailInvitacion, enviarEmailInvitacion } from "./emailInvitacion";

vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }));

const datos = {
  nombreProveedor: "Distribuidora Norte",
  url: "https://www.puntox.com.ar/invitacion/abc",
  // 12:00 UTC = 09:00 en Argentina: el mismo día
  venceEn: new Date("2027-01-14T12:00:00Z"),
};

beforeEach(() => vi.resetAllMocks());

describe("armarEmailInvitacion", () => {
  it("el asunto y el título dicen quién invita", () => {
    const { subject, html } = armarEmailInvitacion(datos);
    expect(subject).toBe("Distribuidora Norte te invita a comprarle por PuntoX");
    expect(html).toContain("<h1");
    expect(html).toContain("Distribuidora Norte te invita a comprarle por PuntoX");
  });

  it("el botón lleva al link y el vencimiento sale en hora Argentina", () => {
    const { html, text } = armarEmailInvitacion(datos);
    expect(html).toContain(`href="${datos.url}"`);
    expect(html).toContain("Aceptar la invitación");
    expect(html).toContain("vence el 14 de enero de 2027");
    expect(text).toContain(datos.url);
    expect(text).toContain("vence el 14 de enero de 2027");
  });

  it("un vencimiento a la madrugada UTC cae el día anterior en Argentina", () => {
    const { text } = armarEmailInvitacion({ ...datos, venceEn: new Date("2027-01-15T01:00:00Z") });
    expect(text).toContain("14 de enero de 2027");
  });

  it("escapa el nombre del proveedor", () => {
    const { html } = armarEmailInvitacion({ ...datos, nombreProveedor: "<b>X</b> & Cía" });
    expect(html).not.toContain("<b>X</b>");
    expect(html).toContain("&lt;b&gt;X&lt;/b&gt; &amp; Cía");
  });
});

describe("enviarEmailInvitacion", () => {
  it("manda al destinatario y devuelve true si salió", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: true, id: "1" });
    await expect(enviarEmailInvitacion("pepe@x.com", datos)).resolves.toBe(true);
    expect(vi.mocked(sendEmail).mock.calls[0][0]).toMatchObject({ to: ["pepe@x.com"] });
  });

  it("devuelve false si el envío falla o se omite", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, error: "x" });
    await expect(enviarEmailInvitacion("pepe@x.com", datos)).resolves.toBe(false);
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, skipped: true, reason: "sin clave" });
    await expect(enviarEmailInvitacion("pepe@x.com", datos)).resolves.toBe(false);
  });

  it("no lanza si sendEmail revienta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(sendEmail).mockRejectedValue(new Error("red"));
    await expect(enviarEmailInvitacion("pepe@x.com", datos)).resolves.toBe(false);
  });
});
