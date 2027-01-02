// Vercel Serverless Function - PVGIS hourly production proxy
// Returns hourly PV production (kWh) for one reference year, grouped by "MM-DD"
// and bucketed by Europe/Madrid local hour so it can be matched with Spanish prices.
// If PVGIS is down, the data is estimated from Open-Meteo (see lib/openMeteoPv.js).

import { fetchOpenMeteoProduction } from '../../lib/openMeteoPv'

const PRODUCTION_YEAR = 2023

const localParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', hourCycle: 'h23',
  month: '2-digit', day: '2-digit', hour: '2-digit',
})

const roundDays = (days) => {
  for (const key of Object.keys(days)) days[key] = days[key].map(v => Math.round(v * 10000) / 10000)
  return days
}

async function fetchPvgisDays(params) {
  const url = new URL('https://re.jrc.ec.europa.eu/api/v5_2/seriescalc')
  url.searchParams.set('lat', params.lat)
  url.searchParams.set('lon', params.lon)
  url.searchParams.set('peakpower', params.peakpower || '1')
  url.searchParams.set('loss', params.loss || '14')
  url.searchParams.set('angle', params.angle || '0')
  url.searchParams.set('aspect', params.aspect || '0')
  url.searchParams.set('pvcalculation', '1')
  url.searchParams.set('startyear', String(PRODUCTION_YEAR))
  url.searchParams.set('endyear', String(PRODUCTION_YEAR))
  url.searchParams.set('outputformat', 'json')

  const response = await fetch(url.toString())
  if (!response.ok) {
    let pvgisError = {}
    try { pvgisError = await response.json() } catch {}
    const error = new Error(pvgisError.message || `PVGIS API returned ${response.status}`)
    error.status = response.status
    throw error
  }

  // PVGIS maintenance pages answer 200 with HTML, which fails to parse
  const hourly = (await response.json()).outputs?.hourly
  if (!Array.isArray(hourly) || hourly.length === 0) throw new Error('No hourly data returned')

  const days = {}
  for (const row of hourly) {
    // PVGIS time format: YYYYMMDD:HHmm (UTC)
    const t = row.time
    const utc = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(9, 11), +t.slice(11, 13))
    const parts = Object.fromEntries(localParts.formatToParts(new Date(utc)).map(p => [p.type, p.value]))
    const key = `${parts.month}-${parts.day}`
    const day = days[key] || (days[key] = new Array(24).fill(0))
    day[Number(parts.hour)] += (row.P || 0) / 1000
  }
  return roundDays(days)
}

async function fetchOpenMeteoDays(params) {
  const rows = await fetchOpenMeteoProduction({ ...params, startYear: PRODUCTION_YEAR, endYear: PRODUCTION_YEAR })
  const days = {}
  for (const r of rows) {
    const day = days[r.day] || (days[r.day] = new Array(24).fill(0))
    day[r.hour] += r.kwh
  }
  return roundDays(days)
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const { lat, lon } = req.query
    if (!lat || !lon) return res.status(400).json({ error: 'Missing required parameters: lat, lon' })

    let days, source = 'pvgis'
    try {
      days = await fetchPvgisDays(req.query)
    } catch (pvgisError) {
      // 4xx means the request itself is wrong (e.g. over the sea), so the fallback would not help
      if (pvgisError.status >= 400 && pvgisError.status < 500) {
        return res.status(pvgisError.status).json({ error: 'PVGIS API error', message: pvgisError.message })
      }
      console.error('PVGIS unavailable, using Open-Meteo fallback:', pvgisError)
      try {
        days = await fetchOpenMeteoDays(req.query)
        source = 'open-meteo'
      } catch (fallbackError) {
        console.error('Open-Meteo fallback failed:', fallbackError)
        return res.status(502).json({ error: 'PVGIS API error', message: pvgisError.message })
      }
    }

    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate')
    return res.status(200).json({ year: PRODUCTION_YEAR, days, source })
  } catch (error) {
    console.error('Error proxying PVGIS hourly request:', error)
    return res.status(500).json({ error: 'Failed to fetch hourly data from PVGIS', message: error.message })
  }
}
