// Hourly battery simulation.
// Each day the battery is charged with solar energy (in the cheapest producing hours, as long as
// it pays off) and emptied in the most expensive hours after the last hour with sun, so it
// always ends the day at 0.

export const BATTERY_ROUNDTRIP_EFFICIENCY = 0.9
const DISCHARGE_HOURS = 4

const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length
const pad = (n) => String(n).padStart(2, '0')

// 2.0TD: weekdays valley 0-8, flat 8-10 / 14-18 / 22-24, peak 10-14 / 18-22; weekends all valley
export function tramosDayPrices(date, { punta, llano, valle }) {
  const weekday = date.getDay()
  if (weekday === 0 || weekday === 6) return new Array(24).fill(valle)
  return Array.from({ length: 24 }, (_, h) => {
    if (h < 8) return valle
    if (h < 10) return llano
    if (h < 14) return punta
    if (h < 18) return llano
    if (h < 22) return punta
    return llano
  })
}

export function fixedDayPrices(price) {
  return new Array(24).fill(price)
}

// Returns a function date -> 24 prices; gaps in the REE data are filled with the yearly mean of that hour
export function pvpcDayPricesFn(pvpcDays) {
  const sums = new Array(24).fill(0)
  const counts = new Array(24).fill(0)
  for (const hours of Object.values(pvpcDays)) {
    hours.forEach((p, h) => { if (p != null) { sums[h] += p; counts[h] += 1 } })
  }
  const hourMean = sums.map((s, h) => (counts[h] ? s / counts[h] : 0))
  return (date) => {
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    const hours = pvpcDays[key]
    return Array.from({ length: 24 }, (_, h) => (hours && hours[h] != null ? hours[h] : hourMean[h]))
  }
}

export function simulateDay(production, prices, capacityKWh) {
  const base = production.reduce((acc, kwh, h) => acc + kwh * prices[h], 0)
  const result = { base, withBattery: base, charged: 0, discharged: 0 }

  let lastSun = -1
  production.forEach((kwh, h) => { if (kwh > 0) lastSun = h })
  if (lastSun < 0 || lastSun >= 23) return result

  const dischargeHours = []
  for (let h = lastSun + 1; h < 24; h++) dischargeHours.push(h)
  dischargeHours.sort((a, b) => prices[b] - prices[a])
  const dischargePrice = mean(dischargeHours.slice(0, DISCHARGE_HOURS).map(h => prices[h]))

  const sunHours = []
  production.forEach((kwh, h) => { if (kwh > 0) sunHours.push(h) })
  sunHours.sort((a, b) => prices[a] - prices[b])

  const oneWayEfficiency = Math.sqrt(BATTERY_ROUNDTRIP_EFFICIENCY)
  let room = capacityKWh / oneWayEfficiency
  let charged = 0
  let withBattery = base
  for (const h of sunHours) {
    if (room <= 0) break
    // Diverting a kWh to the battery only pays off if what comes out is worth more than using it now
    if (dischargePrice * BATTERY_ROUNDTRIP_EFFICIENCY <= prices[h]) break
    const take = Math.min(production[h], room)
    room -= take
    charged += take
    withBattery -= take * prices[h]
  }
  const discharged = charged * BATTERY_ROUNDTRIP_EFFICIENCY
  withBattery += discharged * dischargePrice
  return { base, withBattery, charged, discharged }
}

// productionByDay: { 'MM-DD': [24 kWh] }; dayPricesFn: Date -> [24 €/kWh]
export function simulateYear({ year, productionByDay, dayPricesFn, capacityKWh }) {
  const totals = { withBattery: 0, withoutBattery: 0, charged: 0, discharged: 0 }
  const monthlyWithBattery = new Array(12).fill(0)

  const date = new Date(year, 0, 1)
  while (date.getFullYear() === year) {
    const mmdd = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    const production = productionByDay[mmdd === '02-29' ? '02-28' : mmdd]
    if (production) {
      const day = simulateDay(production, dayPricesFn(date), capacityKWh)
      totals.withBattery += day.withBattery
      totals.withoutBattery += day.base
      totals.charged += day.charged
      totals.discharged += day.discharged
      monthlyWithBattery[date.getMonth()] += day.withBattery
    }
    date.setDate(date.getDate() + 1)
  }
  return { ...totals, monthlyWithBattery }
}
