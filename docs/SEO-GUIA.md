# 🔎 SEO y landing — PuntoX

**Actualizado:** 2 de diciembre de 2026 · Dominio: **`https://www.puntox.com.ar`**

Qué está hecho para que los buscadores y las redes lean bien la landing, y qué falta.

---

## 1. Implementado

| Qué | Dónde | Notas |
|---|---|---|
| Metadata (título con template, descripción, keywords, canonical, `es_AR`) | `src/app/layout.tsx` (`metadataBase` = dominio real) | |
| Open Graph y Twitter Card | `src/app/opengraph-image.tsx` y `twitter-image.tsx` | Imagen 1200×630 **generada por código** con las fuentes de la landing (27/11/2026). Sin `@handle` de Twitter hasta tener una cuenta real |
| `robots.txt` | `src/app/robots.ts` | Excluye las rutas reales de la app; apunta al sitemap. Se borró el `public/robots.txt` duplicado |
| `sitemap.xml` | `src/app/sitemap.ts` | Solo páginas públicas (ya no lista `/login` ni `/register`, que no existen) |
| Acceso sin sesión | `src/proxy.ts` | `robots.txt`, `sitemap.xml`, `opengraph-image` y `twitter-image` son públicos (antes redirigían al login, también en producción) |
| JSON-LD | `src/app/page.tsx` | `SoftwareApplication` (con oferta) y `Organization` (con contacto) |
| PWA | `public/manifest.json`, `public/icon-192.png`, `icon-512.png`, `logo.png` | |
| Página de pruebas | — | Se borró `/pruebas` |

## 2. Pendiente

- [ ] **Quitar el `aggregateRating` del JSON-LD** (`src/app/page.tsx`): declara 4,8 estrellas y 127 calificaciones que no existen. Google prohíbe reseñas inventadas en los datos estructurados y puede penalizar el sitio; agregarlo solo cuando haya calificaciones reales.
- [ ] Redes sociales reales: agregarlas en `sameAs` del JSON-LD (`src/app/page.tsx`) y el `creator` de Twitter en `layout.tsx` cuando existan las cuentas.
- [ ] Google Search Console: verificar el dominio (hoy no hay `verification.google` en `layout.tsx`), enviar el `sitemap.xml` y pedir la indexación.
- [ ] Contenido adicional para posicionar (preguntas frecuentes, contacto, casos de uso).

## 3. Checklist antes de publicar cambios en la landing

1. Validar el JSON-LD con la [prueba de resultados enriquecidos](https://search.google.com/test/rich-results) de Google.
2. Revisar la vista previa al compartir (Open Graph) con el depurador de la red social.
3. Confirmar que `/robots.txt` y `/sitemap.xml` responden 200 sin sesión.
4. Lighthouse (Performance, SEO, Accesibilidad) en mobile.
