// Vercel Serverless Function - PVGIS hourly production proxy
// Returns hourly PV production (kWh) for one reference year, grouped by "MM-DD"
// and bucketed by Europe/Madrid local hour so it can be matched with Spanish prices.

const PRODUCTION_YEAR = 2023

const localParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', hourCycle: 'h23',
  month: '2-digit', day: '2-digit', hour: '2-digit',
})

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const { lat, lon, peakpower, loss, angle, aspect } = req.query
    if (!lat || !lon) return res.status(400).json({ error: 'Missing required parameters: lat, lon' })

    const url = new URL('https://re.jrc.ec.europa.eu/api/v5_2/seriescalc')
    url.searchParams.set('lat', lat)
    url.searchParams.set('lon', lon)
    url.searchParams.set('peakpower', peakpower || '1')
    url.searchParams.set('loss', loss || '14')
    url.searchParams.set('angle', angle || '0')
    url.searchParams.set('aspect', aspect || '0')
    url.searchParams.set('pvcalculation', '1')
    url.searchParams.set('startyear', String(PRODUCTION_YEAR))
    url.searchParams.set('endyear', String(PRODUCTION_YEAR))
    url.searchParams.set('outputformat', 'json')

    const response = await fetch(url.toString())
    if (!response.ok) {
      let pvgisError = {}
      try { pvgisError = await response.json() } catch {}
      return res.status(response.status >= 400 && response.status < 500 ? response.status : 502).json({
        error: 'PVGIS API error',
        message: pvgisError.message || `PVGIS API returned ${response.status}`,
      })
    }

    const data = await response.json()
    const hourly = data.outputs?.hourly
    if (!Array.isArray(hourly) || hourly.length === 0) {
      return res.status(502).json({ error: 'PVGIS API error', message: 'No hourly data returned' })
    }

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
    for (const key of Object.keys(days)) days[key] = days[key].map(v => Math.round(v * 10000) / 10000)

    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate')
    return res.status(200).json({ year: PRODUCTION_YEAR, days })
  } catch (error) {
    console.error('Error proxying PVGIS hourly request:', error)
    return res.status(500).json({ error: 'Failed to fetch hourly data from PVGIS', message: error.message })
  }
}
