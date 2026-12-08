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
    stations: ['HOLFUY1451', 'SN59695', 'SN59680'],
    // Holfuy-stasjoner vises som widget direkte fra holfuy.com (ingen nøkkel trengs).
    holfuy: [{ id: 1451, name: 'VØH-Reset', elevation: 655 }],
    cams: [
      { id: 'reset-akkurat-no', name: 'Volda skisenter akkurat nå', url: 'https://kamera.bratteberg.net/kamera1.jpg' },
      { id: 'reset-sandhornet', name: 'Sandhornet', url: 'https://kamera.bratteberg.net/kamera2.jpg' },
      { id: 'reset-kamera1', name: 'Skisenteret, kamera 1', url: 'https://ftp.voldaskisenter.no/ftp/public_html/webcam.jpg' },
      { id: 'reset-kamera2', name: 'Skisenteret, kamera 2', url: 'https://ftp.voldaskisenter.no/ftp/public_html/webcam2.jpg' },
      { id: 'reset-stadion', name: 'Skiskytterarena', url: 'https://vti-ski.no/webcam/nordisk/ss000M.jpg' },
      { id: 'reset-langrenn', name: 'Langrennsstadion', url: 'https://vti-ski.no/webcam/nordisk/000M.jpg' },
    ],
    links: [{ name: 'Timelapse av siste døgn på Volda skisenter', url: 'https://kamera.bratteberg.net/kamera1-timelapse.mp4' }],
  },
  {
    id: 'eitrefjell',
    name: 'Eitrefjell',
    sub: 'Ørsta skisenter, 690 moh.',
    stations: ['SN59695'],
    cams: [
      { id: 'orsta-eitrefjell', name: 'Eitrefjell, Storevatnet og Nottane (691 moh.)', url: 'https://www.orstaskisenter.no/img/webkamera/eitrefjell.jpg' },
      { id: 'orsta-avstiging', name: 'Avstigning stolheisen, Eitrefjell (698 moh.)', url: 'https://www.orstaskisenter.no/img/webkamera/avstiging.jpg' },
      { id: 'eitrefjell-topp', name: 'Toppen, 688 moh. (via yr.no)', url: 'https://www.yr.no/webcams/8/600/1484567050.jpg?v=2' },
      { id: 'orsta-hovudtrase', name: 'Hovudtraséen (323 moh.)', url: 'https://www.orstaskisenter.no/img/webkamera/hovudtrase.jpg' },
      { id: 'orsta-barnetrekk', name: 'Barnetrekket og turløypa (327 moh.)', url: 'https://www.orstaskisenter.no/img/webkamera/barnetrekk.jpg' },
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

// ---- Holfuy ----
// Med passord fra stasjonseieren (secret HOLFUY_PW) brukes Holfuys offisielle API.
// Uten passord leses tallene fra Holfuys offentlige widget.
const DIR_NO = { N: 'N', S: 'S', E: 'Ø', W: 'V' };
const COMPASS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const num = (x) => (x == null ? null : Number(String(x).replace(',', '.')));

async function holfuy(h) {
  const now = new Date();
  const pw = process.env.HOLFUY_PW;
  const base = { name: h.name, elevation: h.elevation, id: `HOLFUY${h.id}`, holfuy: true, series: { temp: [], precip: [] } };
  if (pw) {
    const qs = new URLSearchParams({ s: h.id, pw, m: 'JSON', tu: 'C', su: 'm/s' });
    const res = await fetch(`https://api.holfuy.com/live/?${qs}`);
    if (!res.ok) throw new Error(`Holfuy API: HTTP ${res.status}`);
    const j = await res.json();
    if (j.error) throw new Error(`Holfuy API: ${j.error}`);
    const t = j.dateTime ? new Date(j.dateTime.replace(' ', 'T') + '+01:00').toISOString() : now.toISOString();
    return { ...base,
      temp: j.temperature != null ? { v: num(j.temperature), t } : null,
      wind: j.wind?.speed != null ? { v: num(j.wind.speed), t } : null,
      gust: j.wind?.gust != null ? { v: num(j.wind.gust), t } : null,
      dir: j.wind?.direction != null ? { v: num(j.wind.direction), t } : null };
  }
  const res = await fetch(`https://widget.holfuy.com/?station=${h.id}&su=m/s&t=C&lang=en&mode=detailed`, {
    headers: { 'User-Agent': 'snoforhold-sunnmore/1.0 (github pages)' } });
  if (!res.ok) throw new Error(`Holfuy widget: HTTP ${res.status}`);
  const html = await res.text();
  await mkdir(new URL('debug/', OUT), { recursive: true });
  await writeFile(new URL(`debug/holfuy-${h.id}.txt`, OUT), html);
  // Gjør alt/title på bilder om til tekst, og fjern resten av taggene.
  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<img[^>]*?(?:alt|title)="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&deg;/g, ' ').replace(/\s+/g, ' ');
  const ago = text.match(/Updated\s*:?\s*(\d+)\s*(sec|min)/i);
  const t = new Date(now - (ago ? +ago[1] * (ago[2].toLowerCase() === 'min' ? 60000 : 1000) : 0)).toISOString();
  const temp = text.match(/Air temp[a-z.]*\s*:?\s*(-?\d+(?:[.,]\d+)?)\s*°?\s*C/i);
  const wind = text.match(/Wind now\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:-\s*(\d+(?:[.,]\d+)?))?\s*m\/s\s*([NSEW]{1,3}\b)?/i);
  const tmax = text.replace(/&#0?39;|&rsquo;/g, "'").match(/Today'?s max[a-z.]*\s*:?\s*(-?\d+(?:[.,]\d+)?)/i);
  const deg = html.match(/rotate\((-?\d+(?:\.\d+)?)deg\)/i);
  let dir = null;
  if (wind?.[3] && COMPASS.includes(wind[3].toUpperCase())) dir = { v: COMPASS.indexOf(wind[3].toUpperCase()) * 22.5, t };
  else if (deg) dir = { v: ((num(deg[1]) % 360) + 360) % 360, t };
  if (!temp && !wind) throw new Error('Holfuy widget: fant ingen verdier (formatet kan ha endret seg)');
  return { ...base,
    temp: temp ? { v: num(temp[1]), t } : null,
    wind: wind ? { v: num(wind[1]), t } : null,
    gust: wind?.[2] ? { v: num(wind[2]), t } : null,
    todayMax: tmax ? num(tmax[1]) : null,
    dir };
}

async function main() {
  await mkdir(new URL('cams/', OUT), { recursive: true });
  let prev = null;
  if (process.env.PAGES_URL) {
    try {
      const r = await fetch(new URL('data.json', process.env.PAGES_URL), { cache: 'no-store' });
      if (r.ok) prev = await r.json();
    } catch {}
  }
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
      max24: (() => {
        const r = (raw.temp ?? []).filter((x) => x.sn === sn);
        if (!r.length) return null;
        const m = r.reduce((a, b) => (b.v > a.v ? b : a));
        return { v: m.v, t: m.t };
      })(),
      precip24: hours.size ? { v: Math.round([...hours.values()].reduce((a, b) => a + b, 0) * 10) / 10, hours: hours.size } : null,
      series: {
        temp: hourly(raw.temp ?? [], sn),
        precip: [...hours.entries()].sort().map(([t, v]) => [t, v]),
      },
    };
  }

  for (const p of PLACES) for (const h of p.holfuy ?? []) {
    try {
      const st = await holfuy(h);
      // Holfuy gir ikke historikk uten API-passord, så vi bygger en 24-timers
      // temperaturserie selv ved å ta med punktene fra forrige publiserte data.json.
      const old = prev?.stations?.[st.id]?.series?.temp ?? [];
      const cut = now.getTime() - 24 * 3600 * 1000;
      const series = [...old, ...(st.temp ? [[st.temp.t, st.temp.v]] : [])].filter(([t]) => new Date(t).getTime() >= cut);
      st.series.temp = series;
      const vals = series.map(([, v]) => v).concat(st.todayMax ?? []);
      if (vals.length) {
        const best = series.reduce((a, b) => (b[1] > a[1] ? b : a), series[0] ?? [null, -Infinity]);
        st.max24 = st.todayMax != null && st.todayMax > best[1] ? { v: st.todayMax, t: null } : { v: best[1], t: best[0] };
      }
      stations[st.id] = st;
    } catch (e) {
      errors.push(e.message);
    }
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
