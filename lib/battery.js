// Hourly battery simulation.
// Each day the battery charges first with the panel output (from sunrise until full, so that energy
// does not offset the grid); once full, the panels are consumed directly. The stored energy is
// then used in the most expensive hours left in the day, so the battery always ends the day at 0.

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

  // The battery takes all the panel output from sunrise until it is full; that energy does not offset the grid
  const oneWayEfficiency = Math.sqrt(BATTERY_ROUNDTRIP_EFFICIENCY)
  let room = capacityKWh / oneWayEfficiency
  let charged = 0
  let lastChargeHour = -1
  let withBattery = base
  for (let h = 0; h < 24 && room > 0; h++) {
    const take = Math.min(production[h], room)
    if (take <= 0) continue
    room -= take
    charged += take
    lastChargeHour = h
    withBattery -= take * prices[h]
  }
  if (charged === 0) return result

  // Once charged, it is emptied in the most expensive hours of the rest of the day
  const dischargeHours = []
  for (let h = lastChargeHour + 1; h < 24; h++) dischargeHours.push(h)
  if (dischargeHours.length === 0) return result
  dischargeHours.sort((a, b) => prices[b] - prices[a])
  const dischargePrice = mean(dischargeHours.slice(0, DISCHARGE_HOURS).map(h => prices[h]))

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
