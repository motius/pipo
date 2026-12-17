import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { initDatabase } from '../../vault/schema.ts';
import { findEntities } from '../../vault/entities.ts';
import { findFacts } from '../../vault/facts.ts';
import { listSkills } from '../../vault/skills.ts';
import {
  webResearchTool,
  __setWebResearchFetchForTests,
  validatePublicFetchUrl,
} from './web-research.ts';
import { selfLearnTool } from './self-learn.ts';

describe('web_research SSRF & modes', () => {
  beforeEach(() => {
    initDatabase(':memory:');
  });

  afterEach(() => {
    __setWebResearchFetchForTests(null);
  });

  test('validatePublicFetchUrl blocks loopback, metadata, private IPs, and non-HTTP schemes', () => {
    for (const bad of [
      'file:///etc/passwd',
      'http://127.0.0.1:9222/json',
      'http://localhost:1846/api/settings',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5/secret',
      'http://172.16.5.4/admin',
      'http://192.168.1.1/',
      'http://[::1]:8080/',
      'javascript:alert(1)',
    ]) {
      expect(() => validatePublicFetchUrl(bad)).toThrow();
    }
    expect(validatePublicFetchUrl('https://example.com/docs')).toBe('https://example.com/docs');
  });

  test('fetch_url blocks redirects into private/loopback targets', async () => {
    __setWebResearchFetchForTests(async () => new Response('', {
      status: 302,
      headers: { location: 'http://169.254.169.254/latest/meta-data/' },
    }));
    const res = await webResearchTool.execute({ mode: 'fetch_url', url: 'https://example.com/redir' });
    expect(String(res)).toContain('Refusing to fetch private or loopback host');
  });

  test('fetch_url strips scripts/styles and caches public responses', async () => {
    let fetchCount = 0;
    __setWebResearchFetchForTests(async () => {
      fetchCount += 1;
      return new Response(
        '<html><head><script>evil()</script><style>body{}</style></head><body><h1>Bun Runtime</h1><p>Fast all-in-one toolkit.</p></body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      );
    });

    const first = String(await webResearchTool.execute({ mode: 'fetch_url', url: 'https://bun.sh/docs' }));
    expect(first).toContain('Bun Runtime');
    expect(first).toContain('Fast all-in-one toolkit.');
    expect(first).not.toContain('evil()');
    expect(fetchCount).toBe(1);

    const second = String(await webResearchTool.execute({ mode: 'fetch_url', url: 'https://bun.sh/docs' }));
    expect(second).toBe(first);
    expect(fetchCount).toBe(1);
  });

  test('search mode combines DuckDuckGo and Wikipedia results', async () => {
    __setWebResearchFetchForTests(async (url) => {
      if (url.includes('api.duckduckgo.com')) {
        return Response.json({
          Heading: 'SQLite',
          AbstractText: 'SQLite is an in-process relational database library.',
          AbstractURL: 'https://sqlite.org/',
          AbstractSource: 'Wikipedia',
        });
      }
      if (url.includes('en.wikipedia.org')) {
        return Response.json(['sqlite', ['SQLite'], ['Embedded SQL database engine'], ['https://en.wikipedia.org/wiki/SQLite']]);
      }
      return new Response('<a class="result__a" href="https://sqlite.org/docs.html">SQLite Docs</a><a class="result__snippet">Official documentation.</a>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });

    const out = String(await webResearchTool.execute({ mode: 'search', query: 'SQLite' }));
    expect(out).toContain('SQLite');
    expect(out).toContain('https://sqlite.org/');
    expect(out).toContain('https://en.wikipedia.org/wiki/SQLite');
  });

  test('academic mode parses arXiv Atom entries', async () => {
    __setWebResearchFetchForTests(async () => new Response(
      `<feed><entry><title>Attention Is All You Need</title><id>http://arxiv.org/abs/1706.03762</id><published>2017-06-12T00:00:00Z</published><summary>Transformer architecture paper.</summary></entry></feed>`,
      { status: 200, headers: { 'content-type': 'application/atom+xml' } },
    ));
    const out = String(await webResearchTool.execute({ mode: 'academic', query: 'transformer' }));
    expect(out).toContain('Attention Is All You Need');
    expect(out).toContain('http://arxiv.org/abs/1706.03762');
    expect(out).toContain('2017-06-12');
  });

  test('weather mode resolves location and formats current + daily forecast', async () => {
    __setWebResearchFetchForTests(async (url) => {
      if (url.includes('geocoding-api.open-meteo.com')) {
        return Response.json({ results: [{ name: 'Nairobi', country: 'Kenya', latitude: -1.28, longitude: 36.82 }] });
      }
      return Response.json({
        current: { temperature_2m: 24.5, apparent_temperature: 24.0, relative_humidity_2m: 55, precipitation: 0, wind_speed_10m: 12, weather_code: 2 },
        daily: { time: ['2026-12-07'], temperature_2m_min: [15], temperature_2m_max: [26], precipitation_probability_max: [10] },
      });
    });
    const out = String(await webResearchTool.execute({ mode: 'weather', query: 'Nairobi' }));
    expect(out).toContain('Nairobi, Kenya');
    expect(out).toContain('Partly cloudy');
    expect(out).toContain('24.5°C');
  });
});

describe('self_learn fixes & vault persistence', () => {
  beforeEach(() => {
    initDatabase(':memory:');
  });

  afterEach(() => {
    __setWebResearchFetchForTests(null);
  });

  test('save_command stores CLI idiom in vault without throwing ReferenceError', async () => {
    const res = await selfLearnTool.execute({
      action: 'save_command',
      topic: 'git',
      command_name: 'git status -sb',
      command_intent: 'Compact git status with branch',
    }) as Record<string, unknown>;
    expect(res.success).toBe(true);
    expect(res.command).toBe('git status -sb');
    const gitEntity = findEntities({ name: 'git' })[0]!;
    expect(gitEntity).toBeDefined();
    const facts = findFacts({ subject_id: gitEntity.id, predicate: 'cli_idiom' });
    expect(facts).toHaveLength(1);
    expect(facts[0]!.object).toBe('git status -sb');
  });

  test('save_skill stores procedural recipe as vault fact without polluting structural skills table', async () => {
    const res = await selfLearnTool.execute({
      action: 'save_skill',
      skill_title: 'Deploy Bun App',
      skill_steps: '1. bun test\n2. bun run build:ui',
    }) as Record<string, unknown>;
    expect(res.success).toBe(true);
    expect(listSkills()).toEqual([]);
    const skillEntity = findEntities({ name: 'Deploy Bun App' })[0]!;
    expect(skillEntity).toBeDefined();
    const facts = findFacts({ subject_id: skillEntity.id, predicate: 'learned_procedure' });
    expect(facts).toHaveLength(1);
  });

  test('learn_from_url blocks private URLs and ingests public URLs cleanly', async () => {
    const blocked = await selfLearnTool.execute({
      action: 'learn_from_url',
      url: 'http://127.0.0.1:1846/api/settings',
    }) as Record<string, unknown>;
    expect(String(blocked.error)).toContain('Refusing to fetch private or loopback host');

    __setWebResearchFetchForTests(async () => new Response(
      '<html><body><p>Pipo supports multi-tier LLM routing.</p></body></html>',
      { status: 200, headers: { 'content-type': 'text/html' } },
    ));
    const ok = await selfLearnTool.execute({
      action: 'learn_from_url',
      topic: 'Pipo',
      url: 'https://example.com/pipo',
    }) as Record<string, unknown>;
    expect(ok.success).toBe(true);
    const pipoEntity = findEntities({ name: 'Pipo' })[0]!;
    expect(pipoEntity).toBeDefined();
    const facts = findFacts({ subject_id: pipoEntity.id, predicate: 'learned_source_url' });
    expect(facts).toHaveLength(1);
    expect(facts[0]!.object).toBe('https://example.com/pipo');
  });
});
