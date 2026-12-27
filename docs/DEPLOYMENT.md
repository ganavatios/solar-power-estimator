# Despliegue

## Flujo normal

```
git push origin main  →  Vercel detecta el push  →  Build y deploy automático (~30s)
```

No hay pasos manuales. El deploy de producción es siempre desde la rama `main`.

## Configuración de Vercel

- **Framework Preset:** Next.js
- **Región de funciones:** `fra1` (Frankfurt) — configurado en `vercel.json` para minimizar latencia a PVGIS
- **Node.js:** 24.x

## DNS

El dominio `www.ganavatios.com` apunta a Vercel mediante un registro CNAME:

```
Tipo:   CNAME
Name:   www
Value:  cname.vercel-dns.com
TTL:    Auto
```

Configurado en el panel del proveedor de dominio. No requiere cambios salvo que se migre de plataforma.

`ganavatios.es` y `www.ganavatios.es` también apuntan a Vercel. `vercel.json` redirige cualquier ruta de ese dominio a `https://www.ganavatios.com/es/`, y la raíz de `ganavatios.com` a `/en/`.

## Variables de entorno

No hay variables de entorno configuradas en Vercel. La versión y fecha de build se inyectan automáticamente desde `next.config.js` como `NEXT_PUBLIC_VERSION` y `NEXT_PUBLIC_BUILD_DATE`.

## Rollback

Desde el dashboard de Vercel → Deployments → seleccionar un deploy anterior → Promote to Production.
