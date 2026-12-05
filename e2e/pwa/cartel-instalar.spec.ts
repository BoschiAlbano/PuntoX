import { test, expect, type Page } from "@playwright/test";

/**
 * SPEC-PWA-001: cartel para instalar la app. Sin sesión, en /signin.
 * El script del <head> ya escucha `beforeinstallprompt`; acá se simula el evento
 * con `prompt()` y `userChoice` falsos (el diálogo real del navegador no se automatiza).
 * El cartel aparece 3 s después de montar el login (R5), así que las esperas del
 * cartel usan un timeout de 10 s (la demora más la hidratación).
 */

const ESPERA_CARTEL = { timeout: 10_000 };

const CLAVE = "puntox_pwa_instalacion";

/** Espera a que el formulario esté hidratado y dispara un `beforeinstallprompt` falso. */
async function simularEventoInstalacion(
  page: Page,
  outcome: "accepted" | "dismissed",
) {
  await expect(page.getByPlaceholder("juan")).toBeVisible();
  await page.evaluate((resultado) => {
    const evento = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(evento, {
      prompt: () => Promise.resolve(),
      userChoice: Promise.resolve({ outcome: resultado, platform: "web" }),
    });
    window.dispatchEvent(evento);
  }, outcome);
}

/** Lee la respuesta guardada en `localStorage` (o `null` si no hay). */
async function leerEstadoGuardado(page: Page) {
  const crudo = await page.evaluate(
    (clave) => window.localStorage.getItem(clave),
    CLAVE,
  );
  return crudo ? (JSON.parse(crudo) as { estado: string; fecha: string }) : null;
}

test.describe("Cartel para instalar la app (/signin)", () => {
  test("aparece con la región y el título al recibir beforeinstallprompt", async ({
    page,
  }) => {
    await page.goto("/signin");
    await simularEventoInstalacion(page, "dismissed");

    const cartel = page.getByRole("region", { name: "Instalar PuntoX" });
    await expect(cartel).toBeVisible(ESPERA_CARTEL);
    await expect(
      cartel.getByText("Instalá PuntoX en este dispositivo"),
    ).toBeVisible(ESPERA_CARTEL);
    await expect(cartel.getByRole("button", { name: "Instalar" })).toBeVisible();
    await expect(
      cartel.getByRole("button", { name: "No, gracias" }),
    ).toBeVisible();
  });

  test("'No, gracias' lo cierra, guarda 'rechazada' y no vuelve al recargar", async ({
    page,
  }) => {
    await page.goto("/signin");
    await simularEventoInstalacion(page, "dismissed");

    const cartel = page.getByRole("region", { name: "Instalar PuntoX" });
    await expect(cartel).toBeVisible(ESPERA_CARTEL);
    await cartel.getByRole("button", { name: "No, gracias" }).click();
    await expect(cartel).toHaveCount(0);

    const guardado = await leerEstadoGuardado(page);
    expect(guardado?.estado).toBe("rechazada");

    // Al recargar y volver a simular el evento, no tiene que volver (D3).
    await page.reload();
    await simularEventoInstalacion(page, "dismissed");
    // En /signin el cartel tarda 3 s en aparecer (R5): se espera más que eso para
    // comprobar que no sale. Es la única espera fija; no hay nada que aguardar.
    await page.waitForTimeout(4000);
    await expect(
      page.getByRole("region", { name: "Instalar PuntoX" }),
    ).toHaveCount(0);
    expect((await leerEstadoGuardado(page))?.estado).toBe("rechazada");
  });

  test("'Instalar' con userChoice accepted lo cierra y guarda 'instalada'", async ({
    page,
  }) => {
    await page.goto("/signin");
    await simularEventoInstalacion(page, "accepted");

    const cartel = page.getByRole("region", { name: "Instalar PuntoX" });
    await expect(cartel).toBeVisible(ESPERA_CARTEL);
    await cartel.getByRole("button", { name: "Instalar", exact: true }).click();
    await expect(cartel).toHaveCount(0);

    await expect.poll(() => leerEstadoGuardado(page)).toMatchObject({
      estado: "instalada",
    });
  });

  test("el formulario sigue usable con el cartel visible", async ({ page }) => {
    await page.goto("/signin");
    await simularEventoInstalacion(page, "dismissed");

    await expect(
      page.getByRole("region", { name: "Instalar PuntoX" }),
    ).toBeVisible(ESPERA_CARTEL);
    const entrar = page.getByRole("button", { name: /iniciar sesión/i });
    await expect(entrar).toBeVisible();
    await expect(entrar).toBeEnabled();
  });

  test("va arriba: queda por encima del botón 'Iniciar sesión'", async ({
    page,
  }) => {
    await page.goto("/signin");
    await simularEventoInstalacion(page, "dismissed");

    const cartel = page.getByRole("region", { name: "Instalar PuntoX" });
    await expect(cartel).toBeVisible(ESPERA_CARTEL);
    const entrar = page.getByRole("button", { name: /iniciar sesión/i });

    const cajaCartel = await cartel.boundingBox();
    const cajaEntrar = await entrar.boundingBox();
    expect(cajaCartel).not.toBeNull();
    expect(cajaEntrar).not.toBeNull();
    expect(cajaCartel!.y).toBeLessThan(cajaEntrar!.y);
  });
});
