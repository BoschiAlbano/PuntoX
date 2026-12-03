/**
 * Link de comprobante que no se puede usar (R3). Es el mismo mensaje para un
 * link que no existe, está anulado o es de un comprobante dado de baja: no
 * revela cuál de los casos es. Next responde 404.
 */
export const metadata = {
  title: { absolute: "Link no disponible — Punto X" },
  robots: { index: false, follow: false },
};

export default function LinkNoDisponible() {
  return (
    <main className="landing-page flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
      <h1 className="text-2xl font-bold text-landing-on-surface">
        Este link no está disponible
      </h1>
      <p className="text-base text-landing-on-surface-variant">
        Pedile al comercio que te lo comparta de nuevo.
      </p>
    </main>
  );
}
