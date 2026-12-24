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

type SatelliteTle = {
  noradId: number;
  line1: string;
  line2: string;
};

/**
 * CelesTrak's JSON response now contains OMM fields, not TLE_LINE1/TLE_LINE2.
 * Request the documented 3LE text format and parse its name/line1/line2
 * records instead. Group requests are cached at the CDN for two hours.
 */
function parseTleRecords(text: string): SatelliteTle[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const satellites: SatelliteTle[] = [];

  for (let index = 0; index < lines.length - 2; index += 1) {
    const line1 = lines[index + 1];
    const line2 = lines[index + 2];

    if (!lines[index] || !line1?.startsWith('1 ') || !line2?.startsWith('2 ')) {
      continue;
    }

    const line1Id = Number(line1.slice(2, 7));
    const line2Id = Number(line2.slice(2, 7));
    if (!Number.isInteger(line1Id) || line1Id !== line2Id) continue;
    if (line1.length < 69 || line2.length < 69) continue;

    satellites.push({ noradId: line1Id, line1, line2 });
    index += 2;
  }

  return satellites;
}

async function fetchGroup(group: string): Promise<SatelliteTle[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=TLE`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'text/plain',
        'User-Agent': 'Chronos-Satellite-Tracker/2.0',
      },
    });

    if (!response.ok) {
      throw new Error(`CelesTrak ${group}: HTTP ${response.status}`);
    }

    return parseTleRecords(await response.text());
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Keep upstream traffic low; clients and the CDN share this cached catalog.
  res.setHeader('Cache-Control', 'public, s-maxage=7200, stale-while-revalidate=86400');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const groupResults = await Promise.all(
    Object.keys(GROUPS).map(async (group) => {
      try {
        return { group, records: await fetchGroup(group), error: null };
      } catch (error) {
        return {
          group,
          records: [] as SatelliteTle[],
          error: error instanceof Error ? error.message : 'Unknown upstream error',
        };
      }
    })
  );

  const byNoradId = new Map<number, SatelliteTle>();
  for (const result of groupResults) {
    const expectedIds = GROUPS[result.group];
    for (const expectedId of expectedIds) {
      const record = result.records.find((entry) => entry.noradId === expectedId);
      if (record) byNoradId.set(expectedId, record);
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
