import { useEffect, useRef } from 'react'

export default function Map({ onLocationSelect, externalLocation }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const LRef = useRef(null)
  const externalLocationRef = useRef(externalLocation)
  // True while the map click handler is propagating — prevents zoom on self-triggered updates
  const clickOriginatedRef = useRef(false)

  useEffect(() => {
    externalLocationRef.current = externalLocation
  }, [externalLocation])

  function placeMarker(lat, lng, withSmartZoom = false) {
    if (!mapRef.current || !LRef.current) return
    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng])
    } else {
      markerRef.current = LRef.current.marker([lat, lng]).addTo(mapRef.current)
    }
    if (withSmartZoom) {
      const TARGET = 12
      const currentZoom = mapRef.current.getZoom()
      const inView = mapRef.current.getBounds().contains([lat, lng])
      if (!inView || currentZoom < TARGET) {
        mapRef.current.setView([lat, lng], Math.max(currentZoom, TARGET), { animate: false })
      }
    }
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    import('leaflet').then((L) => {
      if (mapRef.current || containerRef.current?._leaflet_id) return

      LRef.current = L.default

      delete L.default.Icon.Default.prototype._getIconUrl
      L.default.Icon.Default.mergeOptions({
        iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
        iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      })

      const map = L.default.map(containerRef.current).setView([40.4168, -3.7038], 6)

      L.default.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(map)

      map.on('click', (e) => {
        const { lat, lng } = e.latlng
        clickOriginatedRef.current = true
        if (markerRef.current) {
          markerRef.current.setLatLng([lat, lng])
        } else {
          markerRef.current = L.default.marker([lat, lng]).addTo(map)
        }
        onLocationSelect(lat, lng)
      })

      mapRef.current = map

      // Apply location if geolocation resolved before Leaflet finished loading
      const loc = externalLocationRef.current
      if (loc) placeMarker(loc.lat, loc.lng, true)
    })

    return () => {
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
        markerRef.current = null
        LRef.current = null
      }
    }
  }, [])

  // Only zoom when location comes from outside (geolocation/button), not from map clicks
  useEffect(() => {
    if (!externalLocation) return
    if (clickOriginatedRef.current) {
      clickOriginatedRef.current = false
      return
    }
    placeMarker(externalLocation.lat, externalLocation.lng, true)
  }, [externalLocation])

  return (
    <div
      ref={containerRef}
      className="w-full rounded-xl overflow-hidden"
      style={{ height: '320px' }}
    />
  )
}
