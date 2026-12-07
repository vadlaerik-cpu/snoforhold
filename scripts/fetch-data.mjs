// Henter måledata fra Meteorologisk institutt (Frost) og webkamerabilder,
// og skriver alt til site/data.json og site/cams/. Kjøres av GitHub Actions.
// Krever: Node 20+ og miljøvariabelen FROST_CLIENT_ID.
import { mkdir, writeFile } from 'node:fs/promises';

// ---- Innstillinger: endre her for å legge til stasjoner eller kameraer ----
// Stasjons-ID-er finner du på https://seklima.met.no (SN-nummer).
const STATIONS = {
  SN59695: { name: 'Ørsta – Eitrefjell', elevation: 690 },
  SN59680: { name: 'Ørsta-Volda lufthavn', elevation: 74 },
  SN58960: { name: 'Hornindal', elevation: 349 },
  SN60247: { name: 'Fv60 Kjellstadlia', elevation: 391 },
};

const PLACES = [
  {
    id: 'reset',
    name: 'Reset',
    sub: 'Volda skisenter, 655 moh.',
    note: 'Holfuy-stasjonen VØH-Reset (655 moh.) måler vind og temperatur direkte i bakken, men ikke nedbør. Nedbør og snødybde kommer fra Eitrefjell (690 moh., ca. 7 km unna), og flyplassen viser forholdene nede ved fjorden.',
    stations: ['SN59695', 'SN59680'],
    // Holfuy-stasjoner vises som widget direkte fra holfuy.com (ingen nøkkel trengs).
    holfuy: [{ id: 1451, name: 'VØH-Reset', elevation: 655 }],
    cams: [
      { id: 'reset-stadion', name: 'Skiskytterarena', url: 'https://vti-ski.no/webcam/nordisk/ss000M.jpg' },
      { id: 'reset-langrenn', name: 'Langrennsstadion', url: 'https://vti-ski.no/webcam/nordisk/000M.jpg' },
    ],
  },
  {
    id: 'eitrefjell',
    name: 'Eitrefjell',
    sub: 'Ørsta, 690 moh.',
    stations: ['SN59695'],
    cams: [
      { id: 'eitrefjell-topp', name: 'Toppen, 688 moh.', url: 'https://www.yr.no/webcams/8/600/1484567050.jpg?v=2' },
    ],
  },
  {
    id: 'hornindal',
    name: 'Hornindal',
    sub: 'Hornindal skisenter',
    note: 'Stasjonen i Hornindal måler ikke vind. Vinden kommer fra vegstasjonen i Kjellstadlia (391 moh.).',
    stations: ['SN58960', 'SN60247'],
    cams: [
      { id: 'hornindal-389', name: 'Botn, 389 moh.', url: 'https://www.yr.no/webcams/8/600/1793919840.jpg?v=2' },
      { id: 'hornindal-540', name: '540 moh.', url: 'https://www.yr.no/webcams/8/600/1793919841.jpg?v=2' },
      { id: 'hornindal-740', name: '740 moh.', url: 'https://www.yr.no/webcams/8/600/1580756740.jpg?v=2' },
      { id: 'hornindal-749', name: 'Toppen, 749 moh.', url: 'https://www.yr.no/webcams/8/600/1793919842.jpg?v=2' },
    ],
  },
];
// -------------------------------------------------------------------------

const ELEMENTS = {
  temp: 'air_temperature',
  wind: 'wind_speed',
  dir: 'wind_from_direction',
  gust: 'max(wind_speed_of_gust PT1H)',
  precip: 'sum(precipitation_amount PT1H)',
  snow: 'surface_snow_thickness',
};

const OUT = new URL('../site/', import.meta.url);
const clientId = process.env.FROST_CLIENT_ID;
const errors = [];

async function frost(element, from, to) {
  const qs = new URLSearchParams({
    sources: Object.keys(STATIONS).join(','),
    elements: element,
    referencetime: `${from.toISOString()}/${to.toISOString()}`,
  });
  const res = await fetch(`https://frost.met.no/observations/v0.jsonld?${qs}`, {
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${clientId}:`).toString('base64'),
      'User-Agent': 'snoforhold-sunnmore/1.0 (github pages)',
    },
  });
  // 404/412 betyr at ingen av stasjonene har dette elementet i perioden.
  if (res.status === 404 || res.status === 412) return [];
  if (!res.ok) throw new Error(`Frost ${element}: HTTP ${res.status} ${await res.text()}`);
  const json = await res.json();
  const rows = [];
  for (const item of json.data ?? []) {
    const sn = item.sourceId.split(':')[0];
    for (const o of item.observations ?? []) {
      if (o.value == null) continue;
      rows.push({ sn, t: item.referenceTime, v: o.value, res: o.timeResolution, level: o.level?.value });
    }
  }
  return rows;
}

// Siste verdi per stasjon (nyeste tidspunkt; ved likt tidspunkt, laveste målehøyde).
function latest(rows) {
  const out = {};
  for (const r of rows) {
    const cur = out[r.sn];
    if (!cur || r.t > cur.t || (r.t === cur.t && (r.level ?? 99) < (cur.level ?? 99))) out[r.sn] = r;
  }
  return out;
}

// Én verdi per time (siste i timen), for kurvene.
function hourly(rows, sn) {
  const byHour = new Map();
  for (const r of rows.filter((r) => r.sn === sn).sort((a, b) => a.t.localeCompare(b.t))) {
    byHour.set(r.t.slice(0, 13), r);
  }
  return [...byHour.values()].map((r) => [r.t, r.v]);
}

async function getCam(cam) {
  try {
    const res = await fetch(cam.url, { headers: { 'User-Agent': 'snoforhold-sunnmore/1.0' } });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.startsWith('image/')) throw new Error(`HTTP ${res.status} ${type}`);
    await writeFile(new URL(`cams/${cam.id}.jpg`, OUT), Buffer.from(await res.arrayBuffer()));
    return { ...cam, local: `cams/${cam.id}.jpg`, fetched: new Date().toISOString() };
  } catch (e) {
    // Siden faller da tilbake til å vise bildet direkte fra kilden.
    console.warn(`Kamera ${cam.name}: ${e.message}`);
    return { ...cam, local: null };
  }
}

async function main() {
  await mkdir(new URL('cams/', OUT), { recursive: true });
  const now = new Date();
  const from = new Date(now.getTime() - 24 * 3600 * 1000);

  const raw = {};
  if (!clientId) {
    errors.push('FROST_CLIENT_ID mangler, så det er ingen måledata.');
  } else {
    for (const [key, el] of Object.entries(ELEMENTS)) {
      try {
        raw[key] = await frost(el, from, now);
      } catch (e) {
        errors.push(e.message);
        raw[key] = [];
      }
    }
  }

  const last = Object.fromEntries(Object.entries(raw).map(([k, rows]) => [k, latest(rows)]));
  const stations = {};
  for (const [sn, meta] of Object.entries(STATIONS)) {
    const precipRows = (raw.precip ?? []).filter((r) => r.sn === sn);
    const hours = new Map(precipRows.map((r) => [r.t, r.v]));
    stations[sn] = {
      ...meta,
      id: sn,
      temp: last.temp?.[sn] ? { v: last.temp[sn].v, t: last.temp[sn].t } : null,
      wind: last.wind?.[sn] ? { v: last.wind[sn].v, t: last.wind[sn].t } : null,
      dir: last.dir?.[sn] ? { v: last.dir[sn].v, t: last.dir[sn].t } : null,
      gust: last.gust?.[sn] ? { v: last.gust[sn].v, t: last.gust[sn].t } : null,
      snow: last.snow?.[sn] ? { v: last.snow[sn].v, t: last.snow[sn].t } : null,
      precip24: hours.size ? { v: Math.round([...hours.values()].reduce((a, b) => a + b, 0) * 10) / 10, hours: hours.size } : null,
      series: {
        temp: hourly(raw.temp ?? [], sn),
        precip: [...hours.entries()].sort().map(([t, v]) => [t, v]),
      },
    };
  }

  const places = [];
  for (const p of PLACES) places.push({ ...p, cams: await Promise.all(p.cams.map(getCam)) });

  const data = { updated: now.toISOString(), stations, places, errors };
  await writeFile(new URL('data.json', OUT), JSON.stringify(data, null, 1));
  console.log(`Skrev data.json (${Object.keys(stations).length} stasjoner, ${errors.length} feil)`);
  for (const e of errors) console.warn('  ' + e);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
