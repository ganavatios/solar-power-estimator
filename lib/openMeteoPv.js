// Fallback solar data source (Open-Meteo historical archive) used when PVGIS is unavailable.
// It returns irradiance on the tilted plane and temperature; PV output is estimated with a simple model.

const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive'
const TEMP_COEFFICIENT = -0.004 // power change per °C above 25 °C (crystalline silicon)
const CELL_TEMP_RISE_PER_WM2 = 0.03 // °C over ambient per W/m2 (NOCT ~45 °C)

// Hourly PV production (kWh) between startYear and endYear.
// Returns rows { year, month (1-12), day ('MM-DD'), hour (0-23, local Europe/Madrid), kwh, gti (Wh/m2) }.
export async function fetchOpenMeteoProduction({ lat, lon, peakpower, loss, angle, aspect, startYear, endYear }) {
  const url = new URL(ARCHIVE_URL)
  url.searchParams.set('latitude', lat)
  url.searchParams.set('longitude', lon)
  url.searchParams.set('start_date', `${startYear}-01-01`)
  url.searchParams.set('end_date', `${endYear}-12-31`)
  url.searchParams.set('hourly', 'global_tilted_irradiance,temperature_2m')
  url.searchParams.set('tilt', angle || '0')
  url.searchParams.set('azimuth', aspect || '0') // 0 = south, -90 = east, 90 = west (same as PVGIS)
  url.searchParams.set('timezone', 'Europe/Madrid')

  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error(`Open-Meteo returned ${response.status}`)
  const { hourly } = await response.json()
  if (!hourly?.time?.length) throw new Error('Open-Meteo returned no hourly data')

  const peakKW = Number(peakpower || 1)
  const systemFactor = 1 - Number(loss ?? 14) / 100
  const rows = []
  hourly.time.forEach((time, i) => {
    const gti = hourly.global_tilted_irradiance[i]
    // Open-Meteo radiation is the mean of the preceding hour, so the value labelled 13:00 belongs to hour 12
    const hour = Number(time.slice(11, 13)) - 1
    if (gti == null || hour < 0) return
    const ambient = hourly.temperature_2m[i] ?? 15
    const cellTemp = ambient + gti * CELL_TEMP_RISE_PER_WM2
    const tempFactor = Math.max(0, 1 + TEMP_COEFFICIENT * (cellTemp - 25))
    rows.push({
      year: Number(time.slice(0, 4)),
      month: Number(time.slice(5, 7)),
      day: time.slice(5, 10),
      hour,
      kwh: peakKW * (gti / 1000) * tempFactor * systemFactor,
      gti,
    })
  })
  return rows
}
