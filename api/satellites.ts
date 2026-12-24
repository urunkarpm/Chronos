type ApiRequest = {
  method?: string;
};

type ApiResponse = {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
};

const GROUPS: Record<string, number[]> = {
  stations: [25544, 48274],
  visual: [20580],
  starlink: [56123],
  weather: [43013, 41866],
  'gps-ops': [37753],
  galileo: [43875],
};

type CelestrakRecord = {
  NORAD_CAT_ID?: number | string;
  TLE_LINE1?: string;
  TLE_LINE2?: string;
};

function isValidRecord(record: CelestrakRecord, expectedId: number) {
  const line1 = record.TLE_LINE1 ?? '';
  const line2 = record.TLE_LINE2 ?? '';
  return line1.length >= 69 &&
    line2.length >= 69 &&
    line1.startsWith('1 ') &&
    line2.startsWith('2 ') &&
    Number(line1.slice(2, 7)) === expectedId &&
    Number(line2.slice(2, 7)) === expectedId;
}

async function fetchGroup(group: string): Promise<CelestrakRecord[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=json`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Chronos-Satellite-Tracker/2.0',
      },
    });
    if (!response.ok) throw new Error(`CelesTrak ${group}: HTTP ${response.status}`);
    const payload = await response.json() as CelestrakRecord[] | CelestrakRecord;
    return Array.isArray(payload) ? payload : [payload];
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const groupResults = await Promise.all(
    Object.keys(GROUPS).map(async (group) => {
      try {
        return { group, records: await fetchGroup(group), error: null };
      } catch (error) {
        return {
          group,
          records: [] as CelestrakRecord[],
          error: error instanceof Error ? error.message : 'Unknown upstream error',
        };
      }
    })
  );

  const byNoradId = new Map<number, { noradId: number; line1: string; line2: string }>();
  for (const result of groupResults) {
    const expectedIds = GROUPS[result.group];
    for (const expectedId of expectedIds) {
      const record = result.records.find((entry) =>
        Number(entry.NORAD_CAT_ID) === expectedId || Number(entry.TLE_LINE1?.slice(2, 7)) === expectedId
      );
      if (!record || !isValidRecord(record, expectedId)) continue;
      byNoradId.set(expectedId, {
        noradId: expectedId,
        line1: record.TLE_LINE1!,
        line2: record.TLE_LINE2!,
      });
    }
  }

  const satellites = Array.from(byNoradId.values());
  const unavailableIds = Object.values(GROUPS).flat().filter((id) => !byNoradId.has(id));
  const failedGroups = groupResults
    .filter((result) => result.error)
    .map(({ group, error }) => ({ group, error }));

  if (satellites.length === 0) {
    return res.status(502).json({
      error: 'No fresh orbital elements could be retrieved from CelesTrak.',
      failedGroups,
    });
  }

  return res.status(200).json({
    source: 'CelesTrak GP group catalog',
    updatedAt: new Date().toISOString(),
    satellites,
    unavailableIds,
    failedGroups,
  });
}
