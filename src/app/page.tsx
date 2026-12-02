import { Metadata } from "next";
import { MotionConfig } from "framer-motion";
import { LandingNavbar } from "@/components/landing/LandingNavbar";
import { LandingHero } from "@/components/landing/LandingHero";
import { LandingMetrics } from "@/components/landing/LandingMetrics";
import { LandingFeatures } from "@/components/landing/LandingFeatures";
import { LandingComparison } from "@/components/landing/LandingComparison";
import { LandingPricing } from "@/components/landing/LandingPricing";
import { LandingTestimonials } from "@/components/landing/LandingTestimonials";
import { LandingFinalCta } from "@/components/landing/LandingFinalCta";
import { LandingFooter } from "@/components/landing/LandingFooter";

export const metadata: Metadata = {
  title: {
    default: "Punto X - Sistema de Gestión Integral para Negocios",
    template: "%s | Punto X",
  },
  description:
    "Software de gestión empresarial completo. Control de inventario, punto de venta, facturación electrónica, CRM y reportes en tiempo real. Prueba gratuita de 30 días.",
  keywords: [
    // Términos principales
    "punto x",
    "sistema de gestión empresarial",
    "software punto de venta",
    "gestión de inventario",
    "facturación electrónica",
    "crm para negocios",

    // Long-tail keywords
    "software para pequeñas empresas",
    "sistema pos en la nube",
    "control de stock en tiempo real",
    "gestión de ventas y clientes",
    "facturación online",
    "reportes de ventas",

    // Localización (Argentina)
    "sistema de gestión argentina",
    "facturación electrónica afip",
    "punto de venta argentina",
  ],
  authors: [{ name: "Boschi Albano Jose" }, { name: "Varela Agustin" }],
  creator: "Punto X",
  publisher: "Punto X",

  // Open Graph
  openGraph: {
    title: "Punto X - Sistema de Gestión Integral para Negocios",
    description:
      "Control total de tu negocio: inventario, ventas, facturación y CRM en una sola plataforma. Prueba gratuita de 30 días.",
    type: "website",
    locale: "es_AR",
    siteName: "Punto X",
    url: "https://www.puntox.com.ar",
    // La imagen la genera app/opengraph-image.tsx (1200x630)
  },

  // Twitter Card
  twitter: {
    card: "summary_large_image",
    title: "Punto X - Sistema de Gestión Integral",
    description:
      "Control total de tu negocio en una sola plataforma. Prueba gratuita.",
    // Imagen: app/twitter-image.tsx. Sin `creator` hasta tener una cuenta real.
  },

  // Robots
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },

  // Additional metadata
  category: "Business Software",
  alternates: {
    canonical: "https://puntox.com.ar",
  },
};

export default function LandingPage() {
  // JSON-LD Structured Data para SEO
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Punto X",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "ARS",
      description: "Prueba gratuita de 30 días",
    },
    // Sin aggregateRating: solo agregarlo con calificaciones reales y
    // verificables (Google penaliza las reseñas inventadas en el JSON-LD).
    description:
      "Sistema de gestión empresarial completo con control de inventario, punto de venta, facturación electrónica y CRM.",
  };

  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Punto X",
    url: "https://www.puntox.com.ar",
    logo: "https://www.puntox.com.ar/logo.png",
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "Sales",
      email: "Boschi.albano.jose@gmail.com",
    },
    // sameAs: agregar las URLs de las redes cuando existan cuentas reales
  };

  return (
    <MotionConfig reducedMotion="user">
      {/* JSON-LD Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />

      <main className="landing-page min-h-screen overflow-x-hidden bg-landing-surface text-landing-on-surface selection:bg-landing-primary-container selection:text-landing-on-primary">
        <LandingNavbar />
        <LandingHero />
        <LandingMetrics />
        <LandingFeatures />
        <LandingComparison />
        <LandingTestimonials />
        <LandingPricing />
        <LandingFinalCta />
        <LandingFooter />
      </main>
    </MotionConfig>
  );
}
