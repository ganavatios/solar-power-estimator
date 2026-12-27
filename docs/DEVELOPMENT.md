# Desarrollo Local

## Requisitos

- Node.js 18 o superior
- npm

## Arrancar

```bash
npm install
npm run dev
```

La app estará en `http://localhost:3000`, que redirige a `/en/`. La versión en castellano está en `/es/`.

## Scripts disponibles

| Comando | Descripción |
|---------|-------------|
| `npm run dev` | Servidor de desarrollo con hot reload |
| `npm run build` | Build de producción |
| `npm start` | Arrancar build de producción en local |

## Traducciones

Los textos de la interfaz están en `lang/es.json` y `lang/en.json`. Cada clave aparece en ambos archivos. Para añadir o modificar un texto, editar los dos archivos en paralelo.

## Añadir un idioma nuevo

1. Crear `lang/fr.json` copiando `lang/en.json` y traduciendo todos los valores (mantener las claves exactas)
2. Crear `pages/fr/index.jsx` copiando `pages/en/index.jsx` y cambiando el locale a `'fr'`
3. Si el idioma tiene dominio propio, añadir su redirección por `host` en `vercel.json`

El componente `Calculator.jsx` carga las traducciones en base al locale que recibe como prop — no hace falta modificarlo.

## Versión

La versión se gestiona únicamente en `package.json`. No hay `version.json` ni script automático — se bumpa a mano antes de hacer commit. El footer de la app muestra la versión y la fecha del último build, inyectadas en tiempo de compilación desde `next.config.js`.
