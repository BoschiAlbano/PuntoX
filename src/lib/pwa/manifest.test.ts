/**
 * SPEC-PWA-001, Tarea 1 (§5.4, D7, D8): el manifest de la PWA.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(process.cwd());
const RUTA_MANIFEST = path.join(RAIZ, "public", "manifest.json");

type IconoManifest = { src: string; sizes: string; type: string; purpose?: string };
type Manifest = {
  id?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  icons?: IconoManifest[];
  [clave: string]: unknown;
};

const manifest: Manifest = JSON.parse(readFileSync(RUTA_MANIFEST, "utf-8"));

describe("public/manifest.json", () => {
  it("es un JSON válido con objeto en la raíz", () => {
    expect(typeof manifest).toBe("object");
    expect(manifest).not.toBeNull();
  });

  it('tiene "id" igual a "/" (identidad estable de la app)', () => {
    expect(manifest.id).toBe("/");
  });

  it('abre en "/dashboard" (start_url)', () => {
    expect(manifest.start_url).toBe("/dashboard");
  });

  it('no declara "orientation" (que rote según el dispositivo)', () => {
    expect(Object.prototype.hasOwnProperty.call(manifest, "orientation")).toBe(false);
  });

  it('usa display "standalone"', () => {
    expect(manifest.display).toBe("standalone");
  });

  it('tiene scope "/"', () => {
    expect(manifest.scope).toBe("/");
  });

  it("start_url queda dentro del scope", () => {
    const base = "https://puntox.test";
    const scope = new URL(manifest.scope as string, base);
    const inicio = new URL(manifest.start_url as string, base);
    expect(inicio.origin).toBe(scope.origin);
    expect(inicio.pathname.startsWith(scope.pathname)).toBe(true);
  });

  describe("íconos", () => {
    const iconos = manifest.icons ?? [];

    it.each(["192x192", "512x512"])("hay un ícono %s de tipo image/png", (tamano) => {
      const icono = iconos.find((i) => i.sizes === tamano);
      expect(icono, `falta el ícono ${tamano}`).toBeDefined();
      expect(icono?.type).toBe("image/png");
    });

    it.each(["192x192", "512x512"])("el archivo del ícono %s existe en public/", (tamano) => {
      const icono = iconos.find((i) => i.sizes === tamano);
      expect(icono).toBeDefined();
      const archivo = path.join(RAIZ, "public", (icono as IconoManifest).src.replace(/^\/+/, ""));
      expect(existsSync(archivo), `no existe ${archivo}`).toBe(true);
    });
  });
});
