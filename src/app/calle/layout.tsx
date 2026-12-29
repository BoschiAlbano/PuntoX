"use client";

/**
 * Diseño para teléfono de `/calle` (SPEC-CALLE-002 D1). Está fuera de `(dashboard)`, así que
 * repite sus controles: sesión, alta incompleta y `ProtectRoute` (permiso y doble factor).
 */
import { useEffect } from "react";
import { redirect } from "next/navigation";
import { AppProgressProvider as ProgressProvider } from "@bprogress/next";
import { useAuthTransition } from "@/components/auth/AuthTransitionContext";
import ProtectRoute from "@/components/auth/ProtectRoute";
import { Marco } from "@/components/calle/Marco";
import SuscripcionBanner from "@/components/dashboard/SuscripcionBanner";
import { useUserStore } from "@/store/useUserStore";

export default function CalleLayout({ children }: { children: React.ReactNode }) {
  const { initialize, isInitialized, isLoading, tenant } = useUserStore();
  const { startVerifying, resetTransition } = useAuthTransition();

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    if (isLoading && !isInitialized) startVerifying();
    else if (isInitialized) resetTransition();
  }, [isLoading, isInitialized, startVerifying, resetTransition]);

  if (isLoading && !isInitialized) return <div className="min-h-dvh w-full bg-[#F6FAFC]" />;
  if (tenant && !tenant.OnboardingCompleto) return redirect("/onboarding");

  return (
    <ProtectRoute>
      <div className="flex h-dvh flex-col bg-[#F6FAFC] pt-[env(safe-area-inset-top)] text-slate-900">
        <SuscripcionBanner />
        <ProgressProvider height="3px" color="#0066FF" options={{ showSpinner: false }} shallowRouting>
          <Marco>{children}</Marco>
        </ProgressProvider>
      </div>
    </ProtectRoute>
  );
}
