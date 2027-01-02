// Hourly battery simulation.
// Each day the battery charges with panel output (that energy does not offset the grid) and releases
// it later, choosing the hours so that the savings are maximal. It always ends the day at 0.

export const BATTERY_ROUNDTRIP_EFFICIENCY = 0.9
const DISCHARGE_HOURS = 4 // the battery releases at most 1/4 of its capacity per hour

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

// Energy flows as a min-cost flow over the hours of the day: solar energy can be diverted into the
// battery in any hour (cost: the grid energy it no longer offsets), and stored energy can be released
// in any later hour (gain: the grid energy it offsets). Units travel through the battery only while
// there is room for them, and augmenting stops as soon as no charge/discharge pair is profitable.
export function simulateDay(production, prices, capacityKWh) {
  const base = production.reduce((acc, kwh, h) => acc + kwh * prices[h], 0)
  const result = { base, withBattery: base, charged: 0, discharged: 0 }
  if (!(capacityKWh > 0)) return result

  // Flow is measured in energy stored in the battery
  const oneWay = Math.sqrt(BATTERY_ROUNDTRIP_EFFICIENCY)
  const SOURCE = 24, SINK = 25
  const graph = Array.from({ length: 26 }, () => [])
  const addEdge = (from, to, cap, cost) => {
    const forward = { to, cap, cost, initialCap: cap }
    const backward = { to: from, cap: 0, cost: -cost, initialCap: 0 }
    forward.rev = backward
    backward.rev = forward
    graph[from].push(forward)
    graph[to].push(backward)
    return forward
  }

  const chargeEdges = [], dischargeEdges = []
  for (let h = 0; h < 24; h++) {
    if (production[h] > 0) chargeEdges.push([h, addEdge(SOURCE, h, production[h] * oneWay, prices[h] / oneWay)])
    dischargeEdges.push([h, addEdge(h, SINK, capacityKWh / DISCHARGE_HOURS / oneWay, -prices[h] * oneWay)])
    if (h < 23) addEdge(h, h + 1, capacityKWh, 0) // energy held in the battery until the next hour
  }

  for (let iteration = 0; iteration < 2000; iteration++) {
    const dist = new Array(26).fill(Infinity)
    const via = new Array(26).fill(null) // edge used to reach each node
    dist[SOURCE] = 0
    const queue = [SOURCE]
    while (queue.length) {
      const u = queue.shift()
      for (const edge of graph[u]) {
        if (edge.cap > 1e-12 && dist[u] + edge.cost < dist[edge.to] - 1e-12) {
          dist[edge.to] = dist[u] + edge.cost
          via[edge.to] = edge
          if (!queue.includes(edge.to)) queue.push(edge.to)
        }
      }
    }
    if (!(dist[SINK] < -1e-12)) break // no profitable charge/discharge pair left

    let flow = Infinity
    for (let v = SINK; v !== SOURCE; v = via[v].rev.to) flow = Math.min(flow, via[v].cap)
    for (let v = SINK; v !== SOURCE; v = via[v].rev.to) {
      via[v].cap -= flow
      via[v].rev.cap += flow
    }
  }

  let withBattery = base, charged = 0, discharged = 0
  for (const [h, edge] of chargeEdges) {
    const grid = (edge.initialCap - edge.cap) / oneWay // panel energy sent to the battery
    charged += grid
    withBattery -= grid * prices[h]
  }
  for (const [h, edge] of dischargeEdges) {
    const delivered = (edge.initialCap - edge.cap) * oneWay
    discharged += delivered
    withBattery += delivered * prices[h]
  }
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
