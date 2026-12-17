/**
 * Fast Multi-Engine Web Research Tool
 *
 * Sub-second internet intelligence without launching headless Chrome:
 * - "search": Concurrent DuckDuckGo Instant Answer + DDG HTML + Wikipedia
 * - "academic": arXiv scholarly papers & abstracts
 * - "news": Recent stories via Hacker News Algolia + DDG
 * - "weather": Live weather & forecast via Open-Meteo (free, no key)
 * - "fetch_url": SSRF-safe public webpage / JSON / text reader
 *
 * Security:
 * - Every HTTP fetch (and every redirect hop) is validated against
 *   checkNavigationUrl + private/loopback/link-local IP blocks.
 * - Registered in UNTRUSTED_TOOL_NAMES so all returned web content is
 *   128-bit nonce-framed and taints the turn.
 */

import type { ToolDefinition } from './registry.ts';
import { checkNavigationUrl, isLoopbackHost } from '../browser/url-policy.ts';

export type ResearchMode = 'search' | 'academic' | 'news' | 'weather' | 'fetch_url';

export type SearchHit = {
  title: string;
  url: string;
  snippet: string;
  source: string;
  published?: string;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

let fetchImpl: FetchLike = (url, init) => fetch(url, init);

/** Test seam: inject a deterministic fetch stub in unit tests. */
export function __setWebResearchFetchForTests(fn: FetchLike | null): void {
  fetchImpl = fn ?? ((url, init) => fetch(url, init));
  researchCache.clear();
}

const CACHE_MAX_ENTRIES = 100;
const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const WEATHER_CACHE_TTL_MS = 2 * 60_000;
const MAX_REDIRECT_HOPS = 4;
const MAX_FETCH_BODY_BYTES = 512 * 1024;
const USER_AGENT = 'Mozilla/5.0 (compatible; PipoResearch/1.0; +https://pipo-ke.com)';

const researchCache = new Map<string, { expiresAt: number; value: string }>();

function getCached(key: string): string | null {
  const entry = researchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    researchCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key: string, value: string, ttlMs: number): void {
  if (researchCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = researchCache.keys().next().value;
    if (oldest !== undefined) researchCache.delete(oldest);
  }
  researchCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

/**
 * Return true if hostname is a private, loopback, link-local, or metadata IP/host.
 * Prevents SSRF from web_research / self_learn HTTP fetches.
 */
export function isPrivateOrInternalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return true;
  if (isLoopbackHost(hostname) || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  // IPv4 literal checks
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }
  // IPv6 ULA / link-local / unspecified / IPv4-mapped private
  if (h === '::' || h === '::1') return true;
  if (/^(fc|fd)[0-9a-f]{2}:/i.test(h)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(h)) return true;
  if (h.startsWith('::ffff:')) {
    const mapped = h.slice(7);
    if (isPrivateOrInternalHost(mapped)) return true;
  }
  return false;
}

/**
 * Validate that a URL is a public http:// or https:// address safe for server-side fetch.
 */
export function validatePublicFetchUrl(raw: string): string {
  const normalized = checkNavigationUrl(raw);
  const parsed = new URL(normalized);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Refusing non-HTTP URL "${parsed.protocol}" for web fetch. Only http:// and https:// are allowed.`);
  }
  if (isPrivateOrInternalHost(parsed.hostname)) {
    throw new Error(`Refusing to fetch private or loopback host "${parsed.hostname}".`);
  }
  return parsed.href;
}

/**
 * SSRF-safe fetch wrapper: validates initial URL and every redirect hop,
 * enforces timeout, and caps response body bytes.
 */
export async function safePublicFetch(
  rawUrl: string,
  opts: { timeoutMs?: number; accept?: string } = {},
): Promise<{ url: string; status: number; contentType: string; text: string }> {
  let currentUrl = validatePublicFetchUrl(rawUrl);
  const timeoutMs = opts.timeoutMs ?? 8000;
  const accept = opts.accept ?? 'text/html,application/xhtml+xml,application/json,text/plain,application/xml;q=0.9,*/*;q=0.8';

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const resp = await fetchImpl(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': USER_AGENT, Accept: accept },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error(`HTTP ${resp.status} redirect with no Location header`);
      }
      const nextUrl = new URL(location, currentUrl).href;
      currentUrl = validatePublicFetchUrl(nextUrl);
      continue;
    }

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
    }

    const contentType = resp.headers.get('content-type') ?? 'text/plain';
    const buf = await resp.arrayBuffer();
    const slice = buf.byteLength > MAX_FETCH_BODY_BYTES ? buf.slice(0, MAX_FETCH_BODY_BYTES) : buf;
    const text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
    return { url: currentUrl, status: resp.status, contentType, text };
  }

  throw new Error(`Too many redirects (>${MAX_REDIRECT_HOPS})`);
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

/** Convert raw HTML into clean readable text while preserving structure. */
export function htmlToCleanText(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const withBreaks = withoutNoise
    .replace(/<(?:h[1-6]|p|div|li|tr|blockquote|section|article|br)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:h[1-6]|p|li|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return decodeHtmlEntities(withBreaks)
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function unwrapDuckDuckGoHref(rawHref: string): string {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return '';
  try {
    const resolved = decoded.startsWith('//') ? `https:${decoded}` : decoded.startsWith('/') ? `https://duckduckgo.com${decoded}` : decoded;
    const u = new URL(resolved);
    const uddg = u.searchParams.get('uddg');
    if (uddg && /^https?:\/\//i.test(uddg)) return uddg;
    if (/^https?:\/\//i.test(resolved) && !u.hostname.endsWith('duckduckgo.com')) return resolved;
  } catch {
    // ignore invalid URLs
  }
  return /^https?:\/\//i.test(decoded) ? decoded : '';
}

async function searchDuckDuckGoInstant(query: string): Promise<SearchHit[]> {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await safePublicFetch(url, { timeoutMs: 3000, accept: 'application/json' });
    const data = JSON.parse(res.text) as {
      Heading?: string;
      AbstractText?: string;
      AbstractURL?: string;
      AbstractSource?: string;
      RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
    };
    const hits: SearchHit[] = [];
    if (data.AbstractText) {
      hits.push({
        title: data.Heading || query,
        url: data.AbstractURL || 'https://duckduckgo.com',
        snippet: data.AbstractText,
        source: data.AbstractSource || 'DuckDuckGo Instant',
      });
    }
    for (const topic of (data.RelatedTopics ?? []).slice(0, 2)) {
      if (topic?.Text && topic.Text.length > 20) {
        hits.push({
          title: data.Heading || 'Related',
          url: topic.FirstURL || data.AbstractURL || 'https://duckduckgo.com',
          snippet: topic.Text,
          source: data.AbstractSource ? `${data.AbstractSource} Topic` : 'DuckDuckGo',
        });
      }
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchDuckDuckGoHtml(query: string, maxResults = 5): Promise<SearchHit[]> {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await safePublicFetch(url, { timeoutMs: 4500 });
    const hits: SearchHit[] = [];
    const blockRe = /<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>)/gi;
    for (const m of res.text.matchAll(blockRe)) {
      const href = unwrapDuckDuckGoHref(m[1] ?? '');
      const title = htmlToCleanText(m[2] ?? '');
      const snippet = htmlToCleanText(m[3] ?? m[4] ?? '');
      if (title && (href || snippet)) {
        hits.push({
          title,
          url: href || 'https://duckduckgo.com',
          snippet: snippet || title,
          source: href ? (() => { try { return new URL(href).hostname; } catch { return 'Web'; } })() : 'Web',
        });
      }
      if (hits.length >= maxResults) break;
    }
    // Fallback snippet-only extraction if layout varied
    if (hits.length === 0) {
      for (const m of res.text.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const snippet = htmlToCleanText(m[1] ?? '');
        if (snippet) {
          hits.push({ title: query, url: 'https://duckduckgo.com', snippet, source: 'DuckDuckGo' });
        }
        if (hits.length >= maxResults) break;
      }
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchWikipedia(query: string, maxResults = 3): Promise<SearchHit[]> {
  try {
    const openUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=${maxResults}&namespace=0&format=json`;
    const res = await safePublicFetch(openUrl, { timeoutMs: 3000, accept: 'application/json' });
    const data = JSON.parse(res.text) as [string, string[], string[], string[]];
    const titles = Array.isArray(data[1]) ? data[1] : [];
    const descs = Array.isArray(data[2]) ? data[2] : [];
    const links = Array.isArray(data[3]) ? data[3] : [];
    const hits: SearchHit[] = [];
    for (let i = 0; i < titles.length; i++) {
      const title = titles[i];
      const url = links[i];
      if (!title || !url) continue;
      hits.push({
        title,
        url,
        snippet: descs[i]?.trim() || `Wikipedia article on ${title}.`,
        source: 'Wikipedia',
      });
    }
    if (hits.length > 0) return hits;

    const ftUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&utf8=1&srlimit=${maxResults}`;
    const ftRes = await safePublicFetch(ftUrl, { timeoutMs: 3000, accept: 'application/json' });
    const ftData = JSON.parse(ftRes.text) as { query?: { search?: Array<{ title?: string; snippet?: string }> } };
    for (const item of ftData.query?.search ?? []) {
      if (!item.title) continue;
      hits.push({
        title: item.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
        snippet: htmlToCleanText(item.snippet ?? ''),
        source: 'Wikipedia',
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchArxiv(query: string, maxResults = 5): Promise<SearchHit[]> {
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=${maxResults}&sortBy=relevance&sortOrder=descending`;
  const res = await safePublicFetch(url, { timeoutMs: 6000, accept: 'application/atom+xml,application/xml,text/xml' });
  const hits: SearchHit[] = [];
  for (const entryMatch of res.text.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
    const entry = entryMatch[1] ?? '';
    const title = htmlToCleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(entry)?.[1] ?? '');
    const summary = htmlToCleanText(/<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(entry)?.[1] ?? '');
    const idUrl = htmlToCleanText(/<id[^>]*>([\s\S]*?)<\/id>/i.exec(entry)?.[1] ?? '');
    const published = htmlToCleanText(/<published[^>]*>([\s\S]*?)<\/published>/i.exec(entry)?.[1] ?? '').slice(0, 10);
    if (title) {
      hits.push({
        title,
        url: idUrl || 'https://arxiv.org',
        snippet: summary.slice(0, 400),
        source: 'arXiv',
        published: published || undefined,
      });
    }
  }
  return hits;
}

async function searchHackerNews(query: string, maxResults = 5): Promise<SearchHit[]> {
  try {
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${maxResults}`;
    const res = await safePublicFetch(url, { timeoutMs: 4000, accept: 'application/json' });
    const data = JSON.parse(res.text) as {
      hits?: Array<{ title?: string; url?: string; objectID?: string; created_at?: string; points?: number; num_comments?: number }>;
    };
    const hits: SearchHit[] = [];
    for (const h of data.hits ?? []) {
      if (!h.title) continue;
      const targetUrl = h.url || (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : 'https://news.ycombinator.com');
      hits.push({
        title: h.title,
        url: targetUrl,
        snippet: `Points: ${h.points ?? 0}, Comments: ${h.num_comments ?? 0}`,
        source: 'Hacker News',
        published: h.created_at?.slice(0, 10),
      });
    }
    return hits;
  } catch {
    return [];
  }
}

const WMO_WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Depositing rime fog',
  51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle',
  61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain',
  71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow',
  80: 'Slight rain showers', 81: 'Moderate rain showers', 82: 'Violent rain showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with slight hail', 99: 'Thunderstorm with heavy hail',
};

async function fetchWeatherReport(locationQuery: string): Promise<string> {
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(locationQuery)}&count=1&language=en&format=json`;
  const geoRes = await safePublicFetch(geoUrl, { timeoutMs: 4000, accept: 'application/json' });
  const geoData = JSON.parse(geoRes.text) as {
    results?: Array<{ name: string; country?: string; admin1?: string; latitude: number; longitude: number }>;
  };
  const place = geoData.results?.[0];
  if (!place) {
    return `No location found matching "${locationQuery}". Try a city name like "London" or "Nairobi".`;
  }

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`;
  const wRes = await safePublicFetch(forecastUrl, { timeoutMs: 4000, accept: 'application/json' });
  const w = JSON.parse(wRes.text) as {
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      precipitation?: number;
      wind_speed_10m?: number;
      weather_code?: number;
    };
    daily?: {
      time?: string[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
    };
  };

  const label = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
  const cur = w.current ?? {};
  const cond = cur.weather_code !== undefined ? (WMO_WEATHER_CODES[cur.weather_code] ?? `Code ${cur.weather_code}`) : 'Unknown';
  const lines = [
    `Weather for ${label} (source: Open-Meteo):`,
    `- Current: ${cond}, ${cur.temperature_2m ?? '?'}°C (feels like ${cur.apparent_temperature ?? '?'}°C), humidity ${cur.relative_humidity_2m ?? '?'}%, wind ${cur.wind_speed_10m ?? '?'} km/h, precipitation ${cur.precipitation ?? 0} mm`,
  ];
  const days = w.daily?.time ?? [];
  for (let i = 0; i < days.length; i++) {
    lines.push(
      `- ${days[i]}: ${w.daily?.temperature_2m_min?.[i] ?? '?'}°C – ${w.daily?.temperature_2m_max?.[i] ?? '?'}°C, rain chance ${w.daily?.precipitation_probability_max?.[i] ?? '?'}%`,
    );
  }
  return lines.join('\n');
}

function dedupeHits(hits: SearchHit[], maxResults: number): SearchHit[] {
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const hit of hits) {
    const key = `${hit.url.toLowerCase()}|${hit.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
    if (out.length >= maxResults) break;
  }
  return out;
}

function formatHits(mode: ResearchMode, query: string, hits: SearchHit[]): string {
  if (hits.length === 0) {
    return `No live ${mode} results found for "${query}". Try a broader query or use browser_navigate if the site requires JavaScript rendering.`;
  }
  const lines = [`Web research (${mode}) for "${query}" — ${hits.length} result(s):`];
  for (const [i, h] of hits.entries()) {
    const datePart = h.published ? ` [${h.published}]` : '';
    lines.push(`${i + 1}. ${h.title} (${h.source}${datePart})`);
    lines.push(`   URL: ${h.url}`);
    lines.push(`   ${h.snippet}`);
  }
  return lines.join('\n');
}

export const webResearchTool: ToolDefinition = {
  name: 'web_research',
  description:
    'Fast, browser-free internet research and URL reading. Use for web search, arXiv papers, recent news, live weather, or reading a public webpage/API without spinning up Chrome. For interactive login-gated SPAs or clicking buttons, use browser_navigate instead.',
  category: 'productivity',
  parameters: {
    mode: {
      type: 'string',
      description: 'Research mode: "search", "academic", "news", "weather", or "fetch_url"',
      required: true,
      enum: ['search', 'academic', 'news', 'weather', 'fetch_url'],
    },
    query: {
      type: 'string',
      description: 'Search query or city name (required for search, academic, news, weather)',
      required: false,
    },
    url: {
      type: 'string',
      description: 'Public http/https URL to fetch and extract text from (required for fetch_url)',
      required: false,
    },
    max_results: {
      type: 'number',
      description: 'Maximum results to return for search/academic/news (1-10, default 5)',
      required: false,
    },
  },
  execute: async (params) => {
    const mode = String(params.mode ?? 'search').trim() as ResearchMode;
    const query = String(params.query ?? '').trim();
    const urlStr = String(params.url ?? '').trim();
    const maxResults = Math.min(10, Math.max(1, Number(params.max_results ?? 5) || 5));

    try {
      if (mode === 'fetch_url') {
        if (!urlStr) return 'Error: mode "fetch_url" requires the `url` parameter.';
        const cacheKey = `fetch_url:${urlStr}`;
        const cached = getCached(cacheKey);
        if (cached) return cached;

        const res = await safePublicFetch(urlStr, { timeoutMs: 10000 });
        const isHtml = res.contentType.includes('html');
        const cleaned = isHtml ? htmlToCleanText(res.text) : res.text.trim();
        const truncated = cleaned.length > 12000;
        const body = truncated ? `${cleaned.slice(0, 12000)}\n... [truncated, ${cleaned.length} chars total]` : cleaned;
        const out = `Fetched ${res.url} (HTTP ${res.status}, ${res.contentType}):\n\n${body}`;
        setCached(cacheKey, out, SEARCH_CACHE_TTL_MS);
        return out;
      }

      if (!query) {
        return `Error: mode "${mode}" requires the \`query\` parameter.`;
      }

      if (mode === 'weather') {
        const cacheKey = `weather:${query.toLowerCase()}`;
        const cached = getCached(cacheKey);
        if (cached) return cached;
        const out = await fetchWeatherReport(query);
        setCached(cacheKey, out, WEATHER_CACHE_TTL_MS);
        return out;
      }

      const cacheKey = `${mode}:${maxResults}:${query.toLowerCase()}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;

      let hits: SearchHit[];
      if (mode === 'academic') {
        hits = await searchArxiv(query, maxResults);
      } else if (mode === 'news') {
        const [hn, ddg] = await Promise.all([
          searchHackerNews(query, maxResults),
          searchDuckDuckGoHtml(`${query} news`, maxResults),
        ]);
        hits = dedupeHits([...ddg, ...hn], maxResults);
      } else {
        const [instant, ddg, wiki] = await Promise.all([
          searchDuckDuckGoInstant(query),
          searchDuckDuckGoHtml(query, maxResults),
          searchWikipedia(query, 3),
        ]);
        hits = dedupeHits([...instant, ...ddg, ...wiki], maxResults);
      }

      const out = formatHits(mode, query, hits);
      if (hits.length > 0) setCached(cacheKey, out, SEARCH_CACHE_TTL_MS);
      return out;
    } catch (err) {
      return `Error in web_research (${mode}): ${err instanceof Error ? err.message : String(err)}`;
    }
  },
};
