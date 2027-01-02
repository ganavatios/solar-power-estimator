// Vercel Serverless Function - hourly PVPC prices (REE)
// Returns, for the last full year available, the price in €/kWh for every hour of every day:
// { year, days: { 'YYYY-MM-DD': [24 values, null where REE has no data] } }

const REE_URL = 'https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real'

// REE rejects ranges longer than about one month, so the year is fetched month by month
async function fetchMonth(year, month) {
  const mm = String(month).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()
  const url = `${REE_URL}?start_date=${year}-${mm}-01T00:00&end_date=${year}-${mm}-${lastDay}T23:59&time_trunc=hour`
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`REE returned ${r.status}`)
  const json = await r.json()
  const pvpc = (json.included || []).find(s => s.type === 'PVPC')
  if (!pvpc) throw new Error('PVPC series not found')
  return pvpc.attributes.values
}

async function fetchYear(year) {
  const months = await Promise.all(Array.from({ length: 12 }, (_, i) => fetchMonth(year, i + 1)))
  const sums = {}
  for (const values of months) {
    for (const v of values) {
      // datetime is local time with offset, e.g. 2025-03-30T03:00:00.000+02:00
      const date = v.datetime.slice(0, 10)
      const hour = Number(v.datetime.slice(11, 13))
      const day = sums[date] || (sums[date] = Array.from({ length: 24 }, () => ({ sum: 0, n: 0 })))
      day[hour].sum += v.value / 1000 // €/MWh -> €/kWh
      day[hour].n += 1
    }
  }
  const days = {}
  for (const [date, hours] of Object.entries(sums)) {
    days[date] = hours.map(h => (h.n ? Math.round((h.sum / h.n) * 100000) / 100000 : null))
  }
  return days
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS')

  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  const lastFullYear = new Date().getFullYear() - 1
  for (const year of [lastFullYear, lastFullYear - 1]) {
    try {
      const days = await fetchYear(year)
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate')
      return res.status(200).json({ year, days })
    } catch (error) {
      console.error(`Error fetching hourly PVPC for ${year}:`, error)
    }
  }
  return res.status(502).json({ error: 'Hourly PVPC prices unavailable' })
}
