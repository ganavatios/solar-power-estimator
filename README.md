# GanaVatios — Calculadora de Ahorro Solar

Calculadora web que estima el ahorro económico de una instalación de paneles solares usando datos reales de radiación de PVGIS (Comisión Europea).

**Producción:** [www.ganavatios.com](https://www.ganavatios.com)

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
