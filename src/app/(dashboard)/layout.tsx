"use client";

import { useEffect, useState } from "react";
import { useUserStore } from "@/store/useUserStore";
import ProtectRoute from "@/components/auth/ProtectRoute";
import { soloDeCalle } from "@/lib/calle/acceso";
import { useAuthTransition } from "@/components/auth/AuthTransitionContext";
import { redirect, usePathname } from "next/navigation";
import Sidebar from "@/components/dashboard/Sidebar";
import DashboardHeader from "@/components/dashboard/DashboardHeader";
import SuscripcionBanner from "@/components/dashboard/SuscripcionBanner";
import { AppProgressProvider as ProgressProvider } from "@bprogress/next";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const {
    initialize,
    isInitialized,
    isLoading,
    branches,
    roles,
    tenant,
    isSuperAdmin,
    isAdministrador,
    permissions,
  } = useUserStore();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [show, setShow] = useState(true);
  const pathname = usePathname();
  const { startVerifying, resetTransition } = useAuthTransition();

  useEffect(() => {
    initialize();

    const syncSidebarVisibility = () => {
      setShow(window.innerWidth > 768);
    };

    syncSidebarVisibility();
    window.addEventListener("resize", syncSidebarVisibility);

    return () => {
      window.removeEventListener("resize", syncSidebarVisibility);
    };
  }, [initialize]);

  // Coordinar estado del overlay global de autenticación
  useEffect(() => {
    if (isLoading && !isInitialized) {
      startVerifying();
    } else if (isInitialized) {
      resetTransition();
    }
  }, [isLoading, isInitialized, startVerifying, resetTransition]);

  if (isLoading && !isInitialized) {
    return <div className="min-h-screen w-full bg-[#F6FAFC]" />;
  }

  // Verificar si el Onboarding está incompleto y redirigir
  if (tenant && !tenant.OnboardingCompleto && pathname !== "/onboarding") {
    return redirect("/onboarding");
  }

  // A quien solo tiene calle se lo explica `/calle`, que también le dice a quién pedirle acceso
  if (
    !branches.length &&
    roles.some((role) => role.Tipo !== "SUPERADMIN") &&
    !soloDeCalle({ tenant, permissions, isAdministrador, isSuperAdmin })
  ) {
    return redirect("/not-branches");
  }

  return (
    <ProtectRoute>
      <div className=" bg-white relative flex h-dvh w-full overflow-hidden print:h-auto print:overflow-visible">
        <section
          onClick={() => setShow(false)}
          className={`print:hidden z-50 transition-transform duration-400 ease-in-out sm:relative absolute sm:w-auto w-screen sm:h-auto h-dvh shrink-0 ${
            show ? `translate-x-[0%]` : `-translate-x-full`
          }`}
        >
          <Sidebar
            isCollapsed={isSidebarCollapsed}
            onClose={() => setShow(false)}
          />
        </section>

        <div
          className={`fixed inset-0 z-40  backdrop-blur-[1px] transition-opacity duration-300 sm:hidden print:hidden ${
            show ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
          onClick={() => setShow(false)}
          aria-hidden="true"
        />

        <div className="relative flex min-w-0 flex-1 flex-col">
          <div className="relative z-20 print:hidden">
            <DashboardHeader
              isShow={setShow}
              show={show}
              isCollapsed={isSidebarCollapsed}
              onToggle={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            />
          </div>

          <SuscripcionBanner />

          <div className="relative flex min-h-0 flex-1 print:p-0 overflow-y-auto min-w-0">
            <div className=" relative flex min-h-0 flex-1 flex-col min-w-0">
              <div className="relative z-10 flex min-h-0 flex-1 flex-col print:overflow-visible print:h-auto min-w-0">
                <main className=" bg-white rounded-tl-4xl  relative z-10 flex w-full min-h-0 flex-1 print:m-0 print:bg-white print:p-0 min-w-0 overflow-hidden pb-2.5">
                  <div className="shell-content-frame">
                    <ProgressProvider
                      height="3px"
                      color="#0066FF"
                      options={{ showSpinner: false }}
                      shallowRouting
                    >
                      {children}
                    </ProgressProvider>
                  </div>
                </main>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ProtectRoute>
  );
}
