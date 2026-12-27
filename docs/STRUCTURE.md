# Estructura del Proyecto

```
solar-power-estimator/
├── pages/
│   ├── index.jsx            # Redirección raíz → /en/
│   ├── es/index.jsx         # Página en español
│   ├── en/index.jsx         # Página en inglés
│   ├── _app.jsx             # Wrapper Next.js (estilos globales + burbuja de chat)
│   └── api/
│       ├── pvgis.js         # Proxy → PVGIS API (datos de radiación solar)
│       └── pvpc-prices.js   # Precios PVPC España (datos históricos REE)
├── components/
│   ├── Calculator.jsx       # Componente principal: formulario + resultados
│   ├── Map.jsx              # Mapa Leaflet (carga dinámica, sin SSR)
│   └── ChatBubble.jsx       # Burbuja flotante con el chat (n8n) embebido en un iframe, uno por idioma
├── lang/
│   ├── es.json              # Traducciones español
│   └── en.json              # Traducciones inglés
├── public/                  # Assets estáticos (imágenes, favicon, etc.)
├── docs/                    # Documentación
├── next.config.js           # Config Next.js + inyección de versión/fecha
├── tailwind.config.js       # Config Tailwind CSS
├── postcss.config.js        # Config PostCSS
├── vercel.json              # CORS headers, redirects por dominio, región fra1
└── package.json             # Versión, dependencias, scripts
```

## Rutas

| URL | Archivo | Descripción |
|-----|---------|-------------|
| `/` | `vercel.json` | Redirección a `/en/` (en `ganavatios.es`, cualquier ruta va a `/es/`) |
| `/es/` | `pages/es/index.jsx` | Calculadora en español |
| `/en/` | `pages/en/index.jsx` | Calculadora en inglés |
| `/api/pvgis` | `pages/api/pvgis.js` | Proxy PVGIS (serverless function) |
| `/api/pvpc-prices` | `pages/api/pvpc-prices.js` | Precios electricidad (serverless function) |

## Sistema i18n

Cada página carga sus traducciones desde `lang/{locale}.json` en tiempo de build. El componente `Calculator.jsx` recibe el locale como prop y selecciona el objeto de traducciones correspondiente. No hay carga dinámica de JSON en el cliente.

## APIs

Las rutas `/api/*` son serverless functions de Next.js desplegadas en Vercel (región `fra1`, Frankfurt). Actúan como proxy para evitar restricciones de CORS al llamar a PVGIS desde el navegador.
