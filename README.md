# GanaVatios — Calculadora de Ahorro Solar

Calculadora web que estima el ahorro económico de una instalación de paneles solares usando datos reales de radiación de PVGIS (Comisión Europea).

**Producción:** [www.ganavatios.com](https://www.ganavatios.com)

## Qué hace

- Mapa interactivo para seleccionar ubicación (o geolocalización automática)
- Widgets gráficos de inclinación y orientación de paneles (drag + tap)
- Tres modos de tarifa: PVPC con precios reales REE, tramos 2.0TD, o precio fijo personalizado
- Resultados: producción anual/mensual/diaria, ahorro económico, CO₂ evitado, amortización
- Botón de reto para compartir tus resultados y comparar con otros
- Burbuja de chat flotante con un asistente energético
- Bilingüe ES/EN: `ganavatios.com` abre en inglés y `ganavatios.es` en castellano

## Stack

- [Next.js 14](https://nextjs.org/) (Pages Router) + React 18 + Tailwind CSS
- [Leaflet](https://leafletjs.com/) — mapa interactivo
- [PVGIS API](https://re.jrc.ec.europa.eu/pvg_tools/) — datos de radiación solar
- Vercel — deploy y serverless functions

## Inicio rápido

```bash
npm install
npm run dev       # → http://localhost:3000
```

El deploy a producción es automático: cada push a `main` redespliega en Vercel.

## Documentación

- [Desarrollo local](docs/DEVELOPMENT.md) — requisitos, comandos y flujo de trabajo
- [Estructura del proyecto](docs/STRUCTURE.md) — carpetas, componentes y sistema i18n
- [Despliegue](docs/DEPLOYMENT.md) — Vercel, DNS y configuración
