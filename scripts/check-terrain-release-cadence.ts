import { pathToFileURL } from 'node:url';

const REPOSITORY = 'GarfieldZHU/Pokeco';
export const BASELINE_RELEASE = 'terrain-assets-v14';
const TIME_ZONE = 'Asia/Shanghai';
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export type TerrainReleaseRecord = {
  tag_name: string;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
  assets: readonly unknown[];
};

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long',
});

function localParts(date: Date) {
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map(part => [part.type, part.value]));
  const weekday = WEEKDAYS.indexOf(parts.weekday as typeof WEEKDAYS[number]);
  if (weekday < 0) throw new Error('Unexpected Asia/Shanghai weekday');
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), weekday };
}

function weekStart(date: Date): string {
  const { year, month, day, weekday } = localParts(date);
  const start = new Date(Date.UTC(year, month - 1, day - weekday));
  return start.toISOString().slice(0, 10);
}

export type CadenceResult = {
  ok: boolean;
  weekStart: string;
  localDay: string;
  weeklyCount: number;
  dailyCount: number;
  reason?: string;
};

export function checkTerrainReleaseCadence(releases: readonly TerrainReleaseRecord[], candidate: Date): CadenceResult {
  if (!Number.isFinite(candidate.getTime())) throw new Error('Candidate publication date is invalid');
  const baseline = releases.find(release => release.tag_name === BASELINE_RELEASE && !release.draft);
  if (!baseline?.published_at) throw new Error('Could not find published baseline ' + BASELINE_RELEASE);
  const baselineTime = Date.parse(baseline.published_at);
  if (!Number.isFinite(baselineTime)) throw new Error('Invalid publication date for ' + BASELINE_RELEASE);

  const { weekday } = localParts(candidate);
  const day = dayFormatter.format(candidate);
  const date = day.match(/\d{2}\/\d{2}\/\d{4}/)?.[0];
  if (!date) throw new Error('Could not determine the Asia/Shanghai calendar date');
  const candidateWeek = weekStart(candidate);
  const eligible = releases.filter(release => {
    if (release.draft || !release.published_at || !/^terrain-assets-v\d+$/.test(release.tag_name)
      || !release.assets.length) return false;
    const timestamp = Date.parse(release.published_at);
    return Number.isFinite(timestamp) && timestamp > baselineTime;
  });
  const inWeek = eligible.filter(release => weekStart(new Date(release.published_at!)) === candidateWeek);
  const onDay = eligible.filter(release => dayFormatter.format(new Date(release.published_at!)) === day);
  const dailyLimit = weekday < 4 ? 1 : Infinity;
  const localDay = WEEKDAYS[weekday];
  if (inWeek.length >= 2) return {
    ok: false, weekStart: candidateWeek, localDay, weeklyCount: inWeek.length, dailyCount: onDay.length,
    reason: 'The weekly limit of 2 terrain releases has been reached for the week starting ' + candidateWeek + ' (' + TIME_ZONE + ').',
  };
  if (onDay.length >= dailyLimit) return {
    ok: false, weekStart: candidateWeek, localDay, weeklyCount: inWeek.length, dailyCount: onDay.length,
    reason: localDay + ' already has a terrain release. Monday through Thursday allow at most one release per day.',
  };
  return { ok: true, weekStart: candidateWeek, localDay, weeklyCount: inWeek.length, dailyCount: onDay.length };
}

async function publishedReleases(): Promise<TerrainReleaseRecord[]> {
  const releases: TerrainReleaseRecord[] = [];
  for (let page = 1; ; page++) {
    const url = 'https://api.github.com/repos/' + REPOSITORY + '/releases?per_page=100&page=' + page;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Pokeco-terrain-release-cadence',
    };
    if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error('GitHub releases API returned ' + response.status);
    const batch = await response.json() as TerrainReleaseRecord[];
    releases.push(...batch);
    if (batch.length < 100) return releases;
  }
}

async function main(): Promise<void> {
  try {
    const result = checkTerrainReleaseCadence(await publishedReleases(), new Date());
    if (!result.ok) throw new Error(result.reason);
    console.log('Terrain release allowed for week starting ' + result.weekStart + ' (' + TIME_ZONE + ').');
    console.log(result.weeklyCount + '/2 releases this week and ' + result.dailyCount + '/1 on ' + result.localDay + '.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
