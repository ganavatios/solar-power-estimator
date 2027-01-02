import { useState, useEffect, useRef, useCallback } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import { useRouter } from 'next/router'
import esT from '../lang/es.json'
import enT from '../lang/en.json'
import { simulateYear, tramosDayPrices, fixedDayPrices, pvpcDayPricesFn } from '../lib/battery'

const MapComponent = dynamic(() => import('./Map'), { ssr: false })
const TRANSLATIONS = { es: esT, en: enT }

export default function Calculator({ lang }) {
  const router = useRouter()
  const t = TRANSLATIONS[lang] || enT

  // Challenge params from URL
  const challengeSavings = router.query.s ? parseFloat(router.query.s) : null
  const challengeKwh = router.query.k ? parseFloat(router.query.k) : null

  const [selectedLat, setSelectedLat] = useState(null)
  const [selectedLng, setSelectedLng] = useState(null)
  const [panelPower, setPanelPower] = useState('400')
  const [tilt, setTilt] = useState('30')
  const [azimuth, setAzimuth] = useState('0')
  const [systemLoss, setSystemLoss] = useState('14')
  const [tariffType, setTariffType] = useState('pvpc')
  const [priceFixed, setPriceFixed] = useState(0.13)
  const [pricePunta, setPricePunta] = useState(0.20)
  const [priceLlano, setPriceLlano] = useState(0.11)
  const [priceValle, setPriceValle] = useState(0.085)
  const [pvpcFailed, setPvpcFailed] = useState(false)
  const [isCalculating, setIsCalculating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressMsg, setProgressMsg] = useState('')
  const [results, setResults] = useState(null)
  const [error, setError] = useState(null)
  const [showMonthlyModal, setShowMonthlyModal] = useState(false)
  const modalChartRef = useRef(null)
  const [isGettingLocation, setIsGettingLocation] = useState(false)
  const [challengeCopied, setChallengeCopied] = useState(false)
  const [installationCost, setInstallationCost] = useState('')
  const [hasBattery, setHasBattery] = useState(false)
  const [batteryWh, setBatteryWh] = useState('')

  const tramosWeighted = (0.23 * pricePunta + 0.23 * priceLlano + 0.54 * priceValle)

  const compassRef = useRef(null)
  const tiltRef = useRef(null)
  const isDraggingTilt = useRef(false)
  const isDraggingCompass = useRef(false)

  function getTilt(clientX, clientY) {
    const rect = tiltRef.current.getBoundingClientRect()
    const angle = Math.round(Math.atan2((rect.bottom - 8) - clientY, clientX - (rect.left + 8)) * (180 / Math.PI))
    return String(Math.max(0, Math.min(90, angle)))
  }

  function getAzimuth(clientX, clientY) {
    const rect = compassRef.current.getBoundingClientRect()
    const dx = clientX - (rect.left + rect.width / 2)
    const dy = clientY - (rect.top + rect.height / 2)
    return Math.max(-180, Math.min(180, Math.round(Math.atan2(-dx, dy) * (180 / Math.PI))))
  }

  useEffect(() => {
    function coords(e) {
      return e.touches ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
                       : { x: e.clientX, y: e.clientY }
    }
    function onMove(e) {
      const { x, y } = coords(e)
      if (isDraggingTilt.current && tiltRef.current) {
        const rect = tiltRef.current.getBoundingClientRect()
        const angle = Math.round(Math.atan2((rect.bottom - 8) - y, x - (rect.left + 8)) * (180 / Math.PI))
        setTilt(String(Math.max(0, Math.min(90, angle))))
        e.preventDefault()
      }
      if (isDraggingCompass.current && compassRef.current) {
        setAzimuth(String(getAzimuth(x, y)))
        e.preventDefault()
      }
    }
    function onEnd() {
      isDraggingTilt.current = false
      isDraggingCompass.current = false
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onEnd)
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onEnd)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
    }
  }, [])

  const handleLocationSelect = useCallback((lat, lng) => {
    setSelectedLat(lat); setSelectedLng(lng); setResults(null); setError(null)
  }, [])

  useEffect(() => { getUserLocation(true) }, [])

  function getUserLocation(silent = false) {
    if (!navigator.geolocation) { if (!silent) alert(t.locationError); return }
    setIsGettingLocation(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => { setSelectedLat(pos.coords.latitude); setSelectedLng(pos.coords.longitude); setIsGettingLocation(false) },
      () => { if (!silent) alert(t.locationError); setIsGettingLocation(false) }
    )
  }

  async function calculate() {
    if (!selectedLat || !selectedLng) { alert(t.alertSelectLocation); return }
    if (!panelPower || Number(panelPower) <= 0) { alert(t.alertInvalidPower); return }
    if (hasBattery && !(Number(batteryWh) > 0)) { alert(t.alertInvalidBattery); return }

    setIsCalculating(true); setResults(null); setError(null); setProgress(0); setPvpcFailed(false)
    setProgressMsg(t.calculating)

    try {
      let pricePerKWh = 0.15, priceSource = 'fallback'

      if (tariffType === 'pvpc') {
        setProgress(15); setProgressMsg(t.fetchingPrices)
        try {
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 5000)
          try {
            const r = await fetch('/api/pvpc-prices?country=ES', { signal: controller.signal })
            if (r.ok) { const d = await r.json(); pricePerKWh = d.averagePrice; priceSource = d.source || 'historical-average' }
            else { setPvpcFailed(true) }
          } finally {
            clearTimeout(timer)
          }
        } catch { setPvpcFailed(true); setProgressMsg(t.errorFetchingPrices); await new Promise(r => setTimeout(r, 800)) }
      } else if (tariffType === 'tramos') {
        pricePerKWh = tramosWeighted; priceSource = 'tramos'
      } else {
        pricePerKWh = parseFloat(priceFixed); priceSource = 'fixed'
      }

      setProgress(40); setProgressMsg(t.calculating)
      setTimeout(() => { setProgress(60); setProgressMsg(t.processingData) }, 500)

      const params = new URLSearchParams({ lat: selectedLat, lon: selectedLng, peakpower: Number(panelPower) / 1000, loss: Number(systemLoss), angle: Number(tilt), aspect: Number(azimuth) })
      const pvgisController = new AbortController()
      const pvgisTimer = setTimeout(() => pvgisController.abort(), 15000)
      const pvgisRes = await fetch(`/api/pvgis?${params}`, { signal: pvgisController.signal }).finally(() => clearTimeout(pvgisTimer))

      if (!pvgisRes.ok) {
        const err = await pvgisRes.json().catch(() => ({}))
        const msg = err.message || ''
        if (msg.toLowerCase().includes('over the sea')) throw new Error('__OVER_THE_SEA__')
        throw new Error(`__PVGIS_HTTP__:${pvgisRes.status}`)
      }

      const data = await pvgisRes.json()
      setProgress(90); setProgressMsg(t.calculatingSavings)

      if (!data.outputs) throw new Error(`${t.errorInvalidData} ${JSON.stringify(Object.keys(data))}`)
      const totals = data.outputs?.totals?.fixed || data.outputs?.totals
      if (!totals) throw new Error(t.errorNoData)

      const annualKWh = totals.E_y || 0
      const monthlyKWh = totals.E_m || 0
      const irradiance = totals.H_sun_f || totals['H(i)_y'] || totals.H_i_y || 0
      const monthlyData = data.outputs?.monthly?.fixed || []
      if (annualKWh === 0) throw new Error(t.errorZeroProduction)

      let battery = null
      if (hasBattery) {
        setProgress(92); setProgressMsg(t.simulatingBattery)
        battery = await simulateBattery(params, annualKWh)
      }

      setProgress(100); setProgressMsg(t.completed)
      setResults({
        annualKWh, monthlyKWh, irradiance,
        solarSource: data.meta?.source || 'pvgis',
        pricePerKWh: battery ? battery.withBattery / annualKWh : pricePerKWh,
        priceSource: battery ? 'battery' : priceSource,
        annualSavings: battery ? battery.withBattery : annualKWh * pricePerKWh,
        monthlyEur: battery?.monthlyWithBattery || null,
        battery: battery && {
          capacityWh: Number(batteryWh),
          extraSavings: battery.withBattery - battery.withoutBattery,
          chargedKWh: battery.charged,
          dischargedKWh: battery.discharged,
          priceYear: battery.priceYear,
        },
        co2Avoided: Math.round(annualKWh * 0.22),
        monthlyData,
        snapLat: selectedLat, snapLng: selectedLng, snapPower: Number(panelPower),
        snapTilt: Number(tilt), snapAzimuth: Number(azimuth), snapLoss: Number(systemLoss),
        snapInstallationCost: parseFloat(installationCost) || null,
      })
      setTimeout(() => setIsCalculating(false), 500)
    } catch (err) {
      setIsCalculating(false)
      if (err.name === 'AbortError' || err.message?.includes('aborted')) {
        setError('__TIMEOUT__')
      } else if (err.name === 'TypeError') {
        setError('__PVGIS_NETWORK__')
      } else {
        setError(err.message || '__GENERIC__')
      }
    }
  }

  async function fetchJson(url, timeoutMs) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const r = await fetch(url, { signal: controller.signal })
      if (!r.ok) throw new Error('__BATTERY_DATA__')
      return await r.json()
    } finally {
      clearTimeout(timer)
    }
  }

  // Hourly simulation: the battery charges with solar energy and is emptied every day in the most expensive hours
  async function simulateBattery(pvgisParams, annualKWh) {
    const [hourly, pvpc] = await Promise.all([
      fetchJson(`/api/pvgis-hourly?${pvgisParams}`, 20000),
      tariffType === 'pvpc' ? fetchJson('/api/pvpc-hourly', 20000).catch((e) => { setPvpcFailed(true); throw e }) : null,
    ])

    // Align the hourly series with the annual production shown in the results
    const hourlyTotal = Object.values(hourly.days).reduce((acc, day) => acc + day.reduce((a, b) => a + b, 0), 0)
    if (!(hourlyTotal > 0)) throw new Error('__BATTERY_DATA__')
    const scale = annualKWh / hourlyTotal
    const productionByDay = Object.fromEntries(
      Object.entries(hourly.days).map(([key, day]) => [key, day.map(v => v * scale)])
    )

    let year = new Date().getFullYear()
    let dayPricesFn
    if (tariffType === 'pvpc') {
      year = pvpc.year
      dayPricesFn = pvpcDayPricesFn(pvpc.days)
    } else if (tariffType === 'tramos') {
      const tramos = { punta: pricePunta, llano: priceLlano, valle: priceValle }
      dayPricesFn = (date) => tramosDayPrices(date, tramos)
    } else {
      const fixed = parseFloat(priceFixed)
      dayPricesFn = () => fixedDayPrices(fixed)
    }

    return { ...simulateYear({ year, productionByDay, dayPricesFn, capacityKWh: Number(batteryWh) / 1000 }), priceYear: tariffType === 'pvpc' ? year : null }
  }

  async function downloadChart() {
    if (!results?.monthlyData?.length) return

    const locale = lang === 'es' ? 'es-ES' : 'en-US'
    const data = results.monthlyData
    const maxKwh = Math.max(...data.map(m => m.E_m))

    const scale = 2
    const W = 580
    const rowH = 24
    const padX = 20
    const padTop = 52
    const monthW = 36
    const gap = 8
    const kwhW = 92
    const eurW = 62
    const barAreaW = W - padX * 2 - monthW - gap - gap - kwhW - gap - eurW
    const barX0 = padX + monthW + gap
    const kwhX = barX0 + barAreaW + gap + kwhW
    const eurX = kwhX + gap + eurW
    const sepY = padTop + data.length * rowH + 8
    const totalsY = sepY + 24
    const H = totalsY + 56

    const cvs = document.createElement('canvas')
    cvs.width = W * scale
    cvs.height = H * scale
    const ctx = cvs.getContext('2d')
    ctx.scale(scale, scale)

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)

    ctx.fillStyle = '#374151'
    ctx.font = 'bold 14px system-ui, "Segoe UI Emoji", sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillText(t.labelMonthlyHeading, padX, 28)

    // Gradient spans full bar area so every bar shows its proportional slice
    const grad = ctx.createLinearGradient(barX0, 0, barX0 + barAreaW, 0)
    grad.addColorStop(0, '#2d9e4e')
    grad.addColorStop(1, '#2E87AC')

    data.forEach((m, i) => {
      const kwh = m.E_m
      const eur = results.monthlyEur ? results.monthlyEur[i] : kwh * results.pricePerKWh
      const monthName = new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, i, 1))
      const midY = padTop + i * rowH + rowH / 2

      ctx.fillStyle = '#6b7280'
      ctx.font = '12px system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'right'
      ctx.fillText(monthName, padX + monthW, midY)

      const bW = Math.max(4, Math.round((kwh / maxKwh) * barAreaW))
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.roundRect(barX0, midY - 7, bW, 14, 2)
      ctx.fill()

      ctx.fillStyle = '#2563eb'
      ctx.font = '12px system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'right'
      ctx.fillText(`${kwh.toFixed(2)} kWh`, kwhX, midY)

      ctx.fillStyle = '#2d9e4e'
      ctx.font = 'bold 12px system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'right'
      ctx.fillText(`${eur.toFixed(2)} €`, eurX, midY)
    })

    ctx.strokeStyle = '#9ca3af'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(padX, sepY)
    ctx.lineTo(W - padX, sepY)
    ctx.stroke()

    ctx.fillStyle = '#1d4ed8'
    ctx.font = 'bold 14px system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'right'
    ctx.fillText(results.annualKWh.toFixed(2), kwhX, totalsY)
    ctx.font = 'bold 11px system-ui, sans-serif'
    ctx.fillText(`kWh/${t.year}`, kwhX, totalsY + 18)

    ctx.fillStyle = '#2d9e4e'
    ctx.font = 'bold 14px system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'right'
    ctx.fillText(results.annualSavings.toFixed(2), eurX, totalsY)
    ctx.font = 'bold 11px system-ui, sans-serif'
    ctx.fillText(`€/${t.year}`, eurX, totalsY + 18)

    const logoImg = document.createElement('img')
    logoImg.src = '/logo.png'
    await new Promise(r => { logoImg.onload = r; logoImg.onerror = r })
    const logoH = 56
    const logoW = logoImg.naturalWidth * (logoH / logoImg.naturalHeight)
    ctx.drawImage(logoImg, W / 2 - logoW / 2, totalsY - 19, logoW, logoH)

    const link = document.createElement('a')
    link.download = t.downloadFilename
    link.href = cvs.toDataURL('image/png')
    link.click()
  }

  function shareChallenge() {
    const base = `${window.location.origin}/${lang}/`
    const url = `${base}?s=${results.annualSavings.toFixed(2)}&k=${results.annualKWh.toFixed(0)}`
    const msg = t.shareWhatsAppMsg
      .replace('{savings}', results.annualSavings.toFixed(2))
      .replace('{kwh}', results.annualKWh.toFixed(0))
      .replace('{url}', url)
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
    navigator.clipboard.writeText(url).catch(() => {})
    setChallengeCopied(true)
    setTimeout(() => setChallengeCopied(false), 2000)
  }

  const pageShareUrl = typeof window !== 'undefined' ? window.location.href : ''
  const shareText = encodeURIComponent((t.shareMessage || '') + pageShareUrl)
  const challengeBannerText = (t.challengeBanner || '')
    .replace('{savings}', challengeSavings?.toFixed(2))
    .replace('{kwh}', challengeKwh?.toFixed(0))

  return (
    <div className="min-h-screen bg-gray-50 pb-8">

      {/* Header */}
      <header className="bg-gradient-to-r from-brand-green to-brand-blue shadow-md">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-white font-extrabold text-lg leading-tight tracking-tight">GanaVatios</p>
            <p className="text-white/75 text-xs leading-tight">{t.claim}</p>
          </div>
          <div className="flex gap-1 items-center bg-white/20 rounded-lg p-1">
            <button onClick={() => router.push('/es/')}
              className={`text-sm font-bold px-3 py-1 rounded-md transition-colors ${lang === 'es' ? 'bg-white text-brand-green' : 'text-white hover:bg-white/20'}`}>ES</button>
            <button onClick={() => router.push('/en/')}
              className={`text-sm font-bold px-3 py-1 rounded-md transition-colors ${lang === 'en' ? 'bg-white text-brand-green' : 'text-white hover:bg-white/20'}`}>EN</button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-6 space-y-4">

        {/* Logo + title card */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 py-5 px-4 flex flex-col items-center gap-2">
          <Image src="/logo.png" alt="GanaVatios" width={200} height={57} className="w-44 h-auto" />
          <h1 className="text-lg font-semibold text-gray-600 text-center">{t.heading}</h1>
        </div>

        {/* Challenge banner */}
        {challengeSavings && challengeKwh && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 text-center">
            <p className="text-sm font-semibold text-amber-800">{challengeBannerText}</p>
            <p className="text-xs text-amber-600 mt-1">{t.challengeMapHint}</p>
          </div>
        )}

        {/* Map card */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-3">
            <MapComponent
              onLocationSelect={handleLocationSelect}
              externalLocation={selectedLat ? { lat: selectedLat, lng: selectedLng } : null}
            />
          </div>
          <div className="px-4 pb-4 space-y-2">
            <button onClick={() => getUserLocation(false)} disabled={isGettingLocation}
              className="w-full flex items-center justify-center gap-2 bg-brand-blue hover:bg-blue-600 disabled:opacity-60 text-white font-medium py-2.5 rounded-xl transition-colors text-sm">
              <span>📍</span>
              <span>{isGettingLocation ? t.gettingLocation : t.getLocationText}</span>
            </button>
            <p className="text-center text-xs text-gray-400">{t.mapInstruction}</p>
            {selectedLat && (
              <div className="px-3 py-2 bg-blue-50 rounded-lg border-l-4 border-brand-blue text-sm text-gray-700">
                <strong>{t.locationSelected}</strong> {selectedLat.toFixed(4)}°, {selectedLng.toFixed(4)}°
              </div>
            )}
          </div>
        </div>

        {/* Form: two cards side by side */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

          {/* Instalación card */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">{t.labelInstallation}</p>

            {/* Potencia + Pérdidas en fila */}
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-gray-50 rounded-xl p-3">
                <p className="text-xs text-gray-500 mb-1.5">{t.panelPower}</p>
                <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-brand-green/50 focus-within:border-brand-green">
                  <input type="number" value={panelPower} onChange={(e) => setPanelPower(e.target.value)}
                    onBlur={(e) => { const n = Number(e.target.value); if (n > 0) setPanelPower(String(n)) }} step="10"
                    className="flex-1 min-w-0 px-2 py-1.5 text-sm focus:outline-none bg-transparent" />
                  <span className="px-1.5 py-1.5 text-xs text-gray-400 bg-gray-50 border-l border-gray-200 select-none">Wp</span>
                </div>
              </div>
              <div className="bg-gray-50 rounded-xl p-3">
                <p className="text-xs text-gray-500 mb-1.5">{t.systemLoss}</p>
                <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-brand-green/50 focus-within:border-brand-green">
                  <input type="number" value={systemLoss} onChange={(e) => setSystemLoss(e.target.value)}
                    onBlur={(e) => { const n = Number(e.target.value); setSystemLoss(String(Math.max(0, Math.min(100, n || 0)))) }}
                    className="flex-1 min-w-0 px-2 py-1.5 text-sm focus:outline-none bg-transparent" />
                  <span className="px-1.5 py-1.5 text-xs text-gray-400 bg-gray-50 border-l border-gray-200 select-none">%</span>
                </div>
                <p className="text-[10px] text-gray-400 mt-1 leading-tight">{t.systemLossHelp}</p>
              </div>
            </div>

            {/* Inclinación + Azimut lado a lado */}
            <div className="grid grid-cols-2 gap-2">

              {/* Inclinación */}
              <div className="bg-gray-50 rounded-xl p-3 flex flex-col items-center gap-2">
                <p className="text-xs font-medium text-gray-600 self-start">{t.tilt}</p>
                <p className="text-[10px] text-gray-400 self-start leading-tight">{t.tiltDescription}</p>
                <div ref={tiltRef}
                  onClick={(e) => setTilt(getTilt(e.clientX, e.clientY))}
                  onMouseDown={() => { isDraggingTilt.current = true }}
                  onTouchStart={() => { isDraggingTilt.current = true }}
                  className="w-24 h-24 relative border border-dashed border-gray-200 rounded-xl cursor-grab select-none bg-white">
                  <div className="absolute bg-brand-green rounded"
                    style={{ width: '76px', height: '4px', bottom: '8px', left: '8px',
                             transform: `rotate(-${Math.max(0, Math.min(90, Number(tilt) || 0))}deg)`,
                             transformOrigin: 'left center' }} />
                  <span className="absolute top-2 right-2 text-xs font-bold text-brand-green">{tilt}°</span>
                </div>
              </div>

              {/* Azimut */}
              <div className="bg-gray-50 rounded-xl p-3 flex flex-col items-center gap-2">
                <p className="text-xs font-medium text-gray-600 self-start">{t.azimuth}</p>
                <p className="text-[10px] text-gray-400 self-start leading-tight">{t.azimuthDescription}</p>
                <div ref={compassRef}
                  onClick={(e) => setAzimuth(String(getAzimuth(e.clientX, e.clientY)))}
                  onMouseDown={() => { isDraggingCompass.current = true }}
                  onTouchStart={() => { isDraggingCompass.current = true }}
                  className="w-24 h-24 rounded-full border-2 border-gray-200 relative cursor-pointer bg-white hover:bg-gray-100 transition-colors select-none">
                  <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-bold text-gray-400">N</span>
                  <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] font-bold text-gray-600">S</span>
                  <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-gray-400">E</span>
                  <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[9px] font-bold text-gray-400">{lang === 'en' ? 'W' : 'O'}</span>
                  {/* Degree badge — orbits center on the tail side of the needle, always inside the circle */}
                  <span
                    className="absolute text-xs font-bold text-brand-green tabular-nums pointer-events-none"
                    style={{
                      left: `${48 + Math.sin((Number(azimuth) || 0) * Math.PI / 180) * 20}px`,
                      top:  `${48 - Math.cos((Number(azimuth) || 0) * Math.PI / 180) * 20}px`,
                      transform: 'translate(-50%, -50%)',
                    }}>
                    {azimuth}°
                  </span>
                  <div className="absolute top-1/2 left-1/2 flex flex-col items-center pointer-events-none"
                    style={{ transform: `translate(-50%, 0) rotate(${Number(azimuth) || 0}deg)`, transformOrigin: 'center top' }}>
                    <div className="w-0.5 h-8 bg-brand-green rounded-t" />
                    <div className="w-0 h-0" style={{ borderLeft: '4px solid transparent', borderRight: '4px solid transparent', borderTop: '7px solid #2d9e4e' }} />
                  </div>
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-brand-green" />
                </div>
              </div>

            </div>

            {/* Batería */}
            <div className="bg-gray-50 rounded-xl p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-gray-500">{t.hasBattery}</span>
                <button type="button" role="switch" aria-checked={hasBattery} aria-label={t.hasBattery}
                  onClick={() => setHasBattery(v => !v)}
                  className={`relative w-10 h-6 flex-shrink-0 rounded-full transition-colors ${hasBattery ? 'bg-brand-green' : 'bg-gray-300'}`}>
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${hasBattery ? 'translate-x-4' : ''}`} />
                </button>
              </div>
              {hasBattery && (
                <div className="mt-3">
                  <p className="text-xs text-gray-500 mb-1.5">{t.batteryCapacity}</p>
                  <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-brand-green/50 focus-within:border-brand-green">
                    <input type="number" value={batteryWh} onChange={(e) => setBatteryWh(e.target.value)}
                      placeholder={t.batteryCapacityPlaceholder} min="0" step="100"
                      className="flex-1 min-w-0 px-2 py-1.5 text-sm focus:outline-none bg-transparent" />
                    <span className="px-2 py-1.5 text-xs text-gray-400 bg-gray-50 border-l border-gray-200 select-none">Wh</span>
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1 leading-tight">{t.batteryCapacityHelp}</p>
                </div>
              )}
            </div>

            {/* Coste instalación */}
            <div className="bg-gray-50 rounded-xl p-3">
              <p className="text-xs text-gray-500 mb-1.5">{t.installationCost}</p>
              <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-brand-green/50 focus-within:border-brand-green">
                <input type="number" value={installationCost} onChange={(e) => setInstallationCost(e.target.value)}
                  placeholder={t.installationCostPlaceholder} min="0"
                  className="flex-1 min-w-0 px-2 py-1.5 text-sm focus:outline-none bg-transparent" />
                <span className="px-2 py-1.5 text-xs text-gray-400 bg-gray-50 border-l border-gray-200 select-none">€</span>
              </div>
              <p className="text-[10px] text-gray-400 mt-1 leading-tight">{t.installationCostHelp}</p>
            </div>
          </div>

          {/* Tarifa card */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t.tariffType}</p>

            <div className="space-y-3">
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="radio" name="tariff" value="pvpc" checked={tariffType === 'pvpc'} onChange={() => setTariffType('pvpc')} className="mt-0.5 accent-brand-green" />
                <div>
                  <span className="text-sm text-gray-700">{t.tariffPvpc}</span>
                  <p className="text-xs text-gray-400">{t.helpTariffPvpc}</p>
                </div>
              </label>

              <div>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="radio" name="tariff" value="tramos" checked={tariffType === 'tramos'} onChange={() => setTariffType('tramos')} className="mt-0.5 accent-brand-green" />
                  <div>
                    <span className="text-sm text-gray-700">{t.tariffTramos}</span>
                    <p className="text-xs text-gray-400">{t.helpTariffTramos}</p>
                  </div>
                </label>
                {tariffType === 'tramos' && (
                  <div className="mt-2 ml-6 space-y-2">
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { label: t.pricePunta, hint: t.tramosPuntaHint, val: pricePunta, set: setPricePunta },
                        { label: t.priceLlano, hint: t.tramosLlanoHint, val: priceLlano, set: setPriceLlano },
                        { label: t.priceValle, hint: t.tramosValleHint, val: priceValle, set: setPriceValle },
                      ].map(({ label, hint, val, set }) => (
                        <div key={label}>
                          <label className="block text-xs font-medium text-gray-600 mb-1">{label} <span className="font-normal text-gray-400">€/kWh</span></label>
                          <input type="number" value={val} onChange={(e) => set(parseFloat(e.target.value) || 0)} step="0.001" min="0"
                            className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-green/50 focus:border-brand-green" />
                          <p className="text-[10px] text-gray-400 mt-0.5 leading-tight">{hint}</p>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2 text-sm">
                      <span className="text-gray-500">{t.tramosWeightedAvg}</span>
                      <span className="font-semibold text-gray-800 tabular-nums">{tramosWeighted.toFixed(3)} €/kWh</span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="tariff" value="fixed" checked={tariffType === 'fixed'} onChange={() => setTariffType('fixed')} className="accent-brand-green" />
                  <span className="text-sm text-gray-700">{t.tariffFixed}</span>
                </label>
                {tariffType === 'fixed' && (
                  <div className="mt-2 ml-6">
                    <label className="block text-xs font-medium text-gray-600 mb-1">{t.priceFixed}</label>
                    <input type="number" value={priceFixed} onChange={(e) => setPriceFixed(e.target.value)} step="0.001"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-green/50 focus:border-brand-green" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <button onClick={calculate} disabled={isCalculating}
          className="w-full bg-brand-green hover:bg-green-700 disabled:opacity-60 text-white font-semibold py-3 rounded-xl transition-colors text-base shadow-sm">
          {t.calculateBtn}
        </button>

        {/* Progress */}
        {isCalculating && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-4 h-4 border-2 border-brand-green border-t-transparent rounded-full animate-spin flex-shrink-0" />
              <span className="text-sm text-gray-600">{progressMsg}</span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-2">
              <div className="bg-brand-green h-2 rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {/* PVPC failed notice */}
        {pvpcFailed && !isCalculating && !results && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3">
            <p className="text-sm text-amber-800">{t.pvpcFailedNotice}</p>
            <button onClick={() => setTariffType('fixed')}
              className="text-xs font-semibold text-amber-700 border border-amber-300 rounded-lg px-3 py-1.5 hover:bg-amber-100 transition-colors whitespace-nowrap">
              {t.switchToFixed}
            </button>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="bg-white rounded-2xl shadow-sm border border-red-200 p-5">
            {error === '__OVER_THE_SEA__' ? (
              <><p className="font-semibold text-red-600 mb-1">🌊 {t.errorOverTheSea}</p><p className="text-sm text-gray-600">{t.errorOverTheSeaTip}</p></>
            ) : error === '__TIMEOUT__' ? (
              <><p className="font-semibold text-red-600 mb-1">⏱ {t.errorTimeout}</p><p className="text-sm text-gray-600">{t.errorTimeoutTip}</p></>
            ) : error === '__BATTERY_DATA__' ? (
              <><p className="font-semibold text-red-600 mb-1">🔋 {t.errorBatteryTitle}</p><p className="text-sm text-gray-600">{t.errorBatteryBody}</p></>
            ) : (error.startsWith('__PVGIS_HTTP__') || error === '__PVGIS_NETWORK__') ? (
              <>
                <p className="font-semibold text-red-700 mb-2">⚠️ {t.errorPvgisTitle}</p>
                <p className="text-sm text-gray-700 mb-2">{t.errorPvgisBody}</p>
                <p className="text-sm text-gray-500">{t.errorPvgisTip}</p>
                {error.startsWith('__PVGIS_HTTP__') && (
                  <p className="text-xs text-gray-400 mt-3">{t.errorPvgisCode}: {error.split(':')[1]}</p>
                )}
              </>
            ) : (
              <p className="text-sm text-red-600">{t.errorGeneric}</p>
            )}
          </div>
        )}

        {/* Results */}
        {results && !isCalculating && (
          <div className="space-y-3">

            {/* Row 1: Production — full width */}
            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4">
              <p className="text-xs font-semibold text-blue-500 uppercase tracking-wider mb-3">🔋 {t.labelProduction}</p>
              <div className="grid grid-cols-2 gap-4">
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold text-blue-700 tabular-nums">{results.annualKWh.toFixed(2)}</span>
                  <span className="text-xl font-bold text-blue-700">kWh</span>
                  <span className="text-xs text-blue-400">/{t.year}</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold text-blue-700 tabular-nums">{results.monthlyKWh.toFixed(2)}</span>
                  <span className="text-xl font-bold text-blue-700">kWh</span>
                  <span className="text-xs text-blue-400">/{t.month}</span>
                </div>
              </div>
            </div>

            {/* Row 2: Savings — full width */}
            <div className="bg-green-50 border border-green-200 rounded-2xl p-4">
              <p className="text-xs font-semibold text-green-600 uppercase tracking-wider mb-3">💰 {t.labelSavings}</p>
              <div className="grid grid-cols-2 gap-4">
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold text-green-700 tabular-nums">{results.annualSavings.toFixed(2)}</span>
                  <span className="text-xl font-bold text-green-700">€</span>
                  <span className="text-xs text-green-500">/{t.year}</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold text-green-700 tabular-nums">{(results.annualSavings / 12).toFixed(2)}</span>
                  <span className="text-xl font-bold text-green-700">€</span>
                  <span className="text-xs text-green-500">/{t.month}</span>
                </div>
              </div>
              <p className="text-xs text-gray-400 mt-2 border-t border-green-100 pt-2 tabular-nums">
                {results.pricePerKWh.toFixed(3)} €/kWh
                {results.priceSource === 'historical-average' && ` · PVPC`}
              </p>
            </div>

            {/* Battery */}
            {results.battery && (
              <div className="bg-teal-50 border border-teal-200 rounded-2xl p-4">
                <p className="text-xs font-semibold text-teal-600 uppercase tracking-wider mb-1">🔋 {t.labelBattery} · {results.battery.capacityWh} Wh</p>
                <p className="text-[11px] font-medium text-teal-700 mb-3">{t.batteryIncludedInTotal}</p>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[10px] text-teal-600">{t.batteryExtraSavings}</p>
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl font-bold text-teal-700 tabular-nums">{results.battery.extraSavings.toFixed(2)}</span>
                      <span className="text-xl font-bold text-teal-700">€</span>
                      <span className="text-xs text-teal-500">/{t.year}</span>
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] text-teal-600">{t.batteryDischarged}</p>
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl font-bold text-teal-700 tabular-nums">{results.battery.dischargedKWh.toFixed(0)}</span>
                      <span className="text-xl font-bold text-teal-700">kWh</span>
                      <span className="text-xs text-teal-500">/{t.year}</span>
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-gray-400 mt-2 border-t border-teal-100 pt-2 leading-tight">
                  {results.battery.extraSavings <= 0 ? t.batteryNoGain : t.batteryModelNote}
                  {results.battery.priceYear && ` ${t.batteryPriceYear.replace('{year}', results.battery.priceYear)}`}
                </p>
              </div>
            )}

            {/* Monthly breakdown button */}
            {results.monthlyData.length > 0 && (
              <button onClick={() => setShowMonthlyModal(true)}
                className="w-full bg-brand-blue hover:bg-blue-600 text-white font-semibold rounded-xl py-3 text-sm flex items-center justify-center gap-2 transition-colors shadow-sm">
                📅 {t.labelMonthlyBreakdown}
              </button>
            )}

            {/* Row 3: Métricas (left) | Parámetros instalación (right) */}
            <div className="flex gap-3 items-stretch">
              <div className="flex-1 flex flex-col gap-3">
                {results.snapInstallationCost && (
                  <div className="bg-violet-50 border border-violet-100 rounded-2xl p-3 text-center">
                    <p className="text-xs text-violet-600 mb-1">{t.labelPayback}</p>
                    <div className="flex items-baseline justify-center gap-1">
                      <span className="text-lg font-bold text-violet-800 tabular-nums">
                        {(results.snapInstallationCost / results.annualSavings).toFixed(1)}
                      </span>
                      <span className="text-xs text-violet-600">{t.paybackYears}</span>
                    </div>
                  </div>
                )}
                {results.irradiance > 0 && (
                  <div className="bg-amber-50 border border-amber-100 rounded-2xl p-3 text-center">
                    <p className="text-xs text-amber-600 mb-1">{t.resultSolarRadiation}</p>
                    <div className="flex items-baseline justify-center gap-1">
                      <span className="text-lg font-bold text-amber-800 tabular-nums">{results.irradiance.toFixed(0)}</span>
                      <span className="text-xs text-amber-600">kWh/m²</span>
                    </div>
                  </div>
                )}
                <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-3 text-center">
                  <p className="text-xs text-emerald-600 mb-1">{t.resultCO2}</p>
                  <div className="flex items-baseline justify-center gap-1">
                    <span className="text-lg font-bold text-emerald-800 tabular-nums">
                      {results.co2Avoided >= 1000
                        ? (results.co2Avoided / 1000).toFixed(2)
                        : results.co2Avoided}
                    </span>
                    <span className="text-xs text-emerald-600">
                      {results.co2Avoided >= 1000 ? 't' : 'kg'}/{t.year}
                    </span>
                  </div>
                  <p className="text-[10px] text-emerald-500 mt-1 leading-tight">{t.resultCO2Source}</p>
                </div>
                <button onClick={shareChallenge}
                  className="bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-2xl transition-colors text-xs flex flex-col items-center justify-center gap-1 shadow-sm py-3 min-h-[52px]">
                  <span className="text-center leading-tight px-2">{challengeCopied ? t.challengeLinkCopied : t.labelChallengeBtn}</span>
                </button>
              </div>

              <div className="w-1/2 flex-shrink-0 flex flex-col gap-3">
                <div className="bg-gray-100 rounded-2xl p-3 h-full">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{t.labelInstallation}</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="col-span-2 bg-white rounded-xl p-2 text-center">
                      <p className="text-[10px] text-gray-400">{t.snapLabelLocation}</p>
                      <p className="text-sm font-bold text-gray-600 tabular-nums">{results.snapLat.toFixed(4)}°, {results.snapLng.toFixed(4)}°</p>
                    </div>
                    {[
                      { label: t.panelPower,  value: `${results.snapPower} Wp` },
                      { label: t.systemLoss,  value: `${results.snapLoss}%` },
                      { label: t.tilt,        value: `${results.snapTilt}°` },
                      { label: t.azimuth,     value: `${results.snapAzimuth}°` },
                    ].map(({ label, value }) => (
                      <div key={label} className="bg-white rounded-xl p-2 text-center">
                        <p className="text-[10px] text-gray-400">{label}</p>
                        <p className="text-lg font-bold text-gray-600 tabular-nums">{value}</p>
                      </div>
                    ))}
                    {results.battery && (
                      <div className="col-span-2 bg-white rounded-xl p-2 text-center">
                        <p className="text-[10px] text-gray-400">{t.labelBattery}</p>
                        <p className="text-lg font-bold text-gray-600 tabular-nums">{results.battery.capacityWh} Wh</p>
                      </div>
                    )}
                    {results.snapInstallationCost && (
                      <div className="col-span-2 bg-white rounded-xl p-2 text-center">
                        <p className="text-[10px] text-gray-400">{t.installationCost}</p>
                        <p className="text-lg font-bold text-gray-600 tabular-nums">{results.snapInstallationCost.toLocaleString()} €</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* PVGIS — full width, subtle */}
            <div className="bg-gray-50 border border-gray-100 rounded-xl px-3 py-2 flex items-center justify-between gap-3">
              <p className="text-[10px] text-gray-400 leading-tight">{results.solarSource === 'open-meteo' ? t.resultDataSourceFallback : t.resultDataSource}</p>
              <a href={results.solarSource === 'open-meteo' ? 'https://open-meteo.com/' : t.pvgisUrl} target="_blank" rel="noopener noreferrer"
                className="text-[10px] text-gray-400 hover:text-gray-600 hover:underline whitespace-nowrap flex-shrink-0">
                {results.solarSource === 'open-meteo' ? 'Open-Meteo' : t.viewCaseStudy} ↗
              </a>
            </div>

          </div>
        )}

        {/* Share */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <h3 className="text-sm font-semibold text-gray-700 mb-3 text-center">{t.shareTitle}</h3>
          <div className="flex gap-2 justify-center flex-wrap">
            {[
              { label: 'Facebook', color: 'bg-blue-600', url: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageShareUrl)}` },
              { label: 'X', color: 'bg-black', url: `https://twitter.com/intent/tweet?text=${shareText}` },
              { label: 'WhatsApp', color: 'bg-green-500', url: `https://wa.me/?text=${shareText}` },
              { label: 'LinkedIn', color: 'bg-blue-700', url: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageShareUrl)}` },
            ].map(({ label, color, url }) => (
              <a key={label} href={url} target="_blank" rel="noopener noreferrer"
                className={`${color} text-white text-xs font-medium px-4 py-2 rounded-lg hover:opacity-90 transition-opacity`}>{label}</a>
            ))}
            <button onClick={() => navigator.clipboard.writeText(pageShareUrl).catch(() => {})}
              className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium px-4 py-2 rounded-lg transition-colors">
              🔗 {t.shareCopy}
            </button>
          </div>
        </div>

        {/* Footer */}
        <footer className="text-center text-xs text-gray-400 py-2 space-y-1">
          <div>
            <span>{t.versionText} </span><strong>{process.env.NEXT_PUBLIC_VERSION}</strong>
            {' · '}<span>{t.deployText} </span><span>{process.env.NEXT_PUBLIC_BUILD_DATE}</span>
          </div>
          <div>
            <a href="mailto:info@ganavatios.com" className="text-brand-blue hover:underline">📧 {t.contactText}</a>
          </div>
        </footer>

      </main>

      {/* Monthly breakdown modal */}
      {showMonthlyModal && results?.monthlyData?.length > 0 && (() => {
        const maxKwh = Math.max(...results.monthlyData.map(m => m.E_m))
        const locale = lang === 'es' ? 'es-ES' : 'en-US'
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            onClick={() => setShowMonthlyModal(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden"
              onClick={e => e.stopPropagation()}>

              {/* Capturable: título + gráfica + branding */}
              <div ref={modalChartRef} className="bg-white p-5" style={{ position: 'relative' }}>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-gray-700 text-base">{t.labelMonthlyHeading}</h2>
                  <button onClick={() => setShowMonthlyModal(false)}
                    className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
                </div>

                {/* Horizontal bars */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {results.monthlyData.map((m, i) => {
                    const kwh = m.E_m
                    const eur = results.monthlyEur ? results.monthlyEur[i] : kwh * results.pricePerKWh
                    const barRatio = kwh / maxKwh
                    const barPct = Math.max(1, Math.round(barRatio * 100))
                    const bgSizePct = Math.round(100 / barRatio)
                    const monthName = new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, i, 1))
                    return (
                      <div key={i} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <div style={{ width: '32px', flexShrink: 0 }}>
                          <span style={{ fontSize: '12px', color: '#6b7280', display: 'block', lineHeight: '16px', textAlign: 'right' }}>{monthName}</span>
                        </div>
                        <div style={{ flex: 1, height: '16px' }}>
                          <div style={{
                            height: '100%', borderRadius: '2px',
                            width: `${barPct}%`,
                            background: 'linear-gradient(to right, #2d9e4e, #2E87AC)',
                            backgroundSize: `${bgSizePct}% 100%`,
                          }} />
                        </div>
                        <div style={{ width: '80px', flexShrink: 0 }}>
                          <span style={{ fontSize: '12px', color: '#2563eb', display: 'block', lineHeight: '16px', textAlign: 'right' }}>{kwh.toFixed(2)} kWh</span>
                        </div>
                        <div style={{ width: '56px', flexShrink: 0 }}>
                          <span style={{ fontSize: '12px', fontWeight: '600', color: '#2d9e4e', display: 'block', lineHeight: '16px', textAlign: 'right' }}>{eur.toFixed(2)} €</span>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Ralla + totales + branding */}
                <div className="flex items-start gap-2 mt-2 pt-2 border-t-2 border-gray-400">
                  <div className="w-8 flex-shrink-0" />
                  <div className="flex-1" />
                  <div className="w-20 text-right flex-shrink-0">
                    <div className="text-sm font-bold text-blue-700 tabular-nums">{results.annualKWh.toFixed(2)}</div>
                    <div className="text-xs font-bold text-blue-700">kWh/{t.year}</div>
                  </div>
                  <div className="w-14 text-right flex-shrink-0">
                    <div className="text-sm font-bold text-brand-green tabular-nums">{results.annualSavings.toFixed(2)}</div>
                    <div className="text-xs font-bold text-brand-green">€/{t.year}</div>
                  </div>
                </div>
              </div>

              {/* Botón descarga — fuera del área capturable */}
              <div className="px-5 pb-5">
                <button onClick={downloadChart}
                  className="w-full bg-gray-100 hover:bg-gray-200 text-gray-600 text-sm font-medium py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2">
                  ⬇️ {t.labelDownloadImage}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

    </div>
  )
}
