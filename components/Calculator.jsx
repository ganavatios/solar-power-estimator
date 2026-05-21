import { useState, useEffect, useRef, useCallback } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import { useRouter } from 'next/router'
import esT from '../lang/es.json'
import enT from '../lang/en.json'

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

      setProgress(100); setProgressMsg(t.completed)
      setResults({
        annualKWh, monthlyKWh, irradiance, pricePerKWh, priceSource, annualSavings: annualKWh * pricePerKWh,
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

  async function downloadChart() {
    if (!modalChartRef.current) return
    const html2canvas = (await import('html2canvas')).default
    const canvas = await html2canvas(modalChartRef.current, { backgroundColor: '#ffffff', scale: 2 })
    const link = document.createElement('a')
    link.download = 'ganavatios-desglose-mensual.png'
    link.href = canvas.toDataURL('image/png')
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
              <p className="text-[10px] text-gray-400 leading-tight">{t.resultDataSource}</p>
              <a href={t.pvgisUrl} target="_blank" rel="noopener noreferrer"
                className="text-[10px] text-gray-400 hover:text-gray-600 hover:underline whitespace-nowrap flex-shrink-0">
                {t.viewCaseStudy} ↗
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
            <div className="bg-white rounded-2xl p-5 w-full max-w-lg shadow-2xl"
              onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-semibold text-gray-700 text-base">📅 {t.labelMonthlyTitle}</h2>
                <button onClick={() => setShowMonthlyModal(false)}
                  className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
              </div>

              <div ref={modalChartRef} className="bg-white px-1 py-2">
                {/* Labels row — separate from bars, never overlaps */}
                <div className="flex gap-2 mb-1">
                  {results.monthlyData.map((m, i) => {
                    const kwh = m.E_m
                    const eur = kwh * results.pricePerKWh
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center">
                        <div className="text-[9px] text-brand-green font-semibold leading-tight tabular-nums">{eur.toFixed(2)} €</div>
                        <div className="text-[9px] text-blue-600 leading-tight tabular-nums">{kwh.toFixed(0)} kWh</div>
                      </div>
                    )
                  })}
                </div>
                {/* Bars row — fixed height container, bars bottom-aligned */}
                <div className="flex gap-2 items-end" style={{ height: '140px' }}>
                  {results.monthlyData.map((m, i) => {
                    const barH = Math.max(4, Math.round((m.E_m / maxKwh) * 136))
                    return (
                      <div key={i} className="flex-1 flex justify-center items-end h-full">
                        <div className="w-4/5 bg-brand-green rounded-t" style={{ height: `${barH}px` }} />
                      </div>
                    )
                  })}
                </div>
                {/* Month names */}
                <div className="flex gap-2 mt-1 border-t border-gray-100 pt-1">
                  {results.monthlyData.map((_, i) => (
                    <div key={i} className="flex-1 text-center text-[10px] text-gray-500">
                      {new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, i, 1))}
                    </div>
                  ))}
                </div>
                {/* Legend: annual totals, bold */}
                <div className="flex gap-6 justify-center mt-3 text-sm">
                  <span><span className="font-bold text-blue-700 tabular-nums">{results.annualKWh.toFixed(2)}</span> <span className="font-bold text-blue-700">kWh/{t.year}</span></span>
                  <span><span className="font-bold text-brand-green tabular-nums">{results.annualSavings.toFixed(2)}</span> <span className="font-bold text-brand-green">€/{t.year}</span></span>
                </div>
              </div>

              <button onClick={downloadChart}
                className="mt-4 w-full bg-gray-100 hover:bg-gray-200 text-gray-600 text-sm font-medium py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2">
                ⬇️ {t.labelDownloadImage}
              </button>
            </div>
          </div>
        )
      })()}

    </div>
  )
}
