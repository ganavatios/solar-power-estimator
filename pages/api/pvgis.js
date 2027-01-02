// Vercel Serverless Function - PVGIS API Proxy
// This allows GitHub Pages to access PVGIS API without CORS issues
// If PVGIS is down, irradiance data comes from Open-Meteo (see lib/openMeteoPv.js)

import { fetchOpenMeteoProduction } from '../../lib/openMeteoPv'

export default async function handler(req, res) {
  // Enable CORS for all responses
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');
  
  // Handle preflight request
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  
  // Only allow GET requests
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  
  try {
    // Extract query parameters
    const { lat, lon, peakpower, loss, angle, aspect } = req.query;
    
    // Validate required parameters
    if (!lat || !lon) {
      return res.status(400).json({ error: 'Missing required parameters: lat, lon' });
    }
    
    // Build PVGIS API URL
    const pvgisUrl = new URL('https://re.jrc.ec.europa.eu/api/v5_2/PVcalc');
    pvgisUrl.searchParams.set('lat', lat);
    pvgisUrl.searchParams.set('lon', lon);
    pvgisUrl.searchParams.set('peakpower', peakpower || '1');
    pvgisUrl.searchParams.set('loss', loss || '14');
    pvgisUrl.searchParams.set('angle', angle || '0');
    pvgisUrl.searchParams.set('aspect', aspect || '0');
    pvgisUrl.searchParams.set('outputformat', 'json');
    
    console.log('Proxying request to PVGIS:', pvgisUrl.toString());
    
    // Fetch from PVGIS API; any failure other than a 4xx (bad request, over the sea...) falls back to Open-Meteo
    let pvgisFailure;
    try {
      const response = await fetch(pvgisUrl.toString());

      if (!response.ok) {
        let pvgisError = {};
        try { pvgisError = await response.json(); } catch {}
        const message = pvgisError.message || `PVGIS API returned ${response.status}`;
        if (response.status >= 400 && response.status < 500) {
          return res.status(response.status).json({ error: 'PVGIS API error', message });
        }
        pvgisFailure = new Error(message);
      } else {
        // PVGIS maintenance pages answer 200 with HTML, which fails to parse
        const data = await response.json();
        if (data.outputs?.totals) return res.status(200).json(data);
        pvgisFailure = new Error('PVGIS returned no totals');
      }
    } catch (error) {
      pvgisFailure = error;
    }

    console.error('PVGIS unavailable, using Open-Meteo fallback:', pvgisFailure);
    try {
      return res.status(200).json(await openMeteoFallback({ lat, lon, peakpower, loss, angle, aspect }));
    } catch (fallbackError) {
      console.error('Open-Meteo fallback failed:', fallbackError);
      return res.status(502).json({ error: 'PVGIS API error', message: pvgisFailure.message });
    }
    
  } catch (error) {
    console.error('Error proxying PVGIS request:', error);
    return res.status(500).json({ 
      error: 'Failed to fetch data from PVGIS',
      message: error.message 
    });
  }
}

// Builds a response shaped like PVGIS PVcalc (yearly and monthly averages over 2019-2023)
async function openMeteoFallback(params) {
  const startYear = 2019, endYear = 2023, years = endYear - startYear + 1;
  const rows = await fetchOpenMeteoProduction({ ...params, startYear, endYear });

  const monthly = new Array(12).fill(0);
  let annual = 0, irradiation = 0;
  for (const r of rows) {
    monthly[r.month - 1] += r.kwh / years;
    annual += r.kwh / years;
    irradiation += r.gti / 1000 / years;
  }

  return {
    outputs: {
      totals: { fixed: { E_y: annual, E_m: annual / 12, 'H(i)_y': irradiation } },
      monthly: { fixed: monthly.map((E_m, i) => ({ month: i + 1, E_m })) },
    },
    meta: { source: 'open-meteo' },
  };
}
