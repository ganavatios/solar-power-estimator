# Desarrollo Local

## Requisitos

- Node.js 18 o superior
- npm

## Arrancar

```bash
npm install
npm run dev
```

La app estará en `http://localhost:3000`. La redirección automática por idioma lleva a `/es/` o `/en/` según el navegador.

## Scripts disponibles

| Comando | Descripción |
|---------|-------------|
| `npm run dev` | Servidor de desarrollo con hot reload |
| `npm run build` | Build de producción |
| `npm start` | Arrancar build de producción en local |

## Traducciones

Los textos de la interfaz están en `lang/es.json` y `lang/en.json`. Cada clave aparece en ambos archivos. Para añadir o modificar un texto, editar los dos archivos en paralelo.

## Versión

La versión se gestiona únicamente en `package.json`. No hay `version.json` ni script automático — se bumpa a mano antes de hacer commit. El footer de la app muestra la versión y la fecha del último build, inyectadas en tiempo de compilación desde `next.config.js`.
