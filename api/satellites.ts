type ApiRequest = {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
};

type ApiResponse = {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
};

const NORAD_IDS = [25544, 48274, 20580, 56123, 43013, 37753, 43875, 41866];

type CelestrakRecord = {
  NORAD_CAT_ID?: number | string;
  TLE_LINE1?: string;
  TLE_LINE2?: string;
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const results = await Promise.all(
      NORAD_IDS.map(async (noradId) => {
        const url = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${noradId}&FORMAT=json`;
        const response = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json', 'User-Agent': 'Chronos-Satellite-Tracker/1.0' },
        });
        if (!response.ok) return null;
        const payload = await response.json() as CelestrakRecord[] | CelestrakRecord;
        const record = Array.isArray(payload) ? payload[0] : payload;
        if (!record?.TLE_LINE1 || !record?.TLE_LINE2) return null;
        if (Number(record.TLE_LINE1.slice(2, 7)) !== noradId || Number(record.TLE_LINE2.slice(2, 7)) !== noradId) return null;
        return {
          noradId,
          line1: record.TLE_LINE1,
          line2: record.TLE_LINE2,
        };
      }).map((request) => request.catch(() => null))
    );

    const satellites = results.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    if (satellites.length === 0) {
      return res.status(502).json({ error: 'CelesTrak did not return fresh orbital elements.' });
    }

    return res.status(200).json({ updatedAt: new Date().toISOString(), satellites });
  } catch (error) {
    return res.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to retrieve satellite orbital elements.',
    });
  } finally {
    clearTimeout(timeout);
  }
}
