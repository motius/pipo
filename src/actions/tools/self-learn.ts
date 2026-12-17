/**
 * Autonomous Self-Update & Internet Learning Tool
 *
 * Enables Pipo to continuously update its persistent knowledge vault from
 * public web pages, search queries, and verified findings:
 * - "learn_from_url": SSRF-safe public URL fetch + text extraction + fact storage
 * - "search_and_learn": live search + fact storage
 * - "save_fact": record a subject -> predicate -> value triple in the Vault
 * - "save_skill": record a reusable procedural recipe in the Vault
 * - "save_command": record a CLI idiom & intent in the Vault
 *
 * Security:
 * - All network fetches go through `safePublicFetch` (SSRF / private-IP /
 *   redirect-safe).
 * - Listed in UNTRUSTED_TOOL_NAMES so fetched web text is 128-bit nonce-framed
 *   and taints the turn.
 * - Does not bypass `learn_command`'s replay safety gate (`teachRefuses`) or
 *   inject non-executable steps into the HMAC-signed structural `skills` table.
 */

import type { ToolDefinition } from './registry.ts';
import { createEntity, findEntities, type EntityType } from '../../vault/entities.ts';
import { createFact } from '../../vault/facts.ts';
import { htmlToCleanText, safePublicFetch } from './web-research.ts';

function ensureEntityId(name: string, type: EntityType = 'concept', source = 'self_learn'): string {
  const clean = name.trim().slice(0, 200);
  const existing = findEntities({ name: clean })[0]
    ?? findEntities({ nameContains: clean }).find((e) => e.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing.id;
  return createEntity(type, clean, undefined, source).id;
}

export const selfLearnTool: ToolDefinition = {
  name: 'self_learn',
  description:
    'Save and update persistent knowledge in Pipo\'s memory vault from internet sources or verified facts. ' +
    'Fetches public URLs (SSRF-guarded), searches the web, and stores structured facts, procedural recipes, or CLI idioms into SQLite.',
  category: 'productivity',
  parameters: {
    action: {
      type: 'string',
      description:
        'Action: "learn_from_url", "search_and_learn", "save_fact", "save_skill", or "save_command"',
      required: true,
      enum: ['learn_from_url', 'search_and_learn', 'save_fact', 'save_skill', 'save_command'],
    },
    topic: {
      type: 'string',
      description: 'The primary subject or entity being learned (e.g. "Docker", "Bun", "React")',
      required: false,
    },
    url: {
      type: 'string',
      description: 'Public http/https URL to fetch and learn from (required for "learn_from_url")',
      required: false,
    },
    query: {
      type: 'string',
      description: 'Search query to research on the internet (required for "search_and_learn")',
      required: false,
    },
    predicate: {
      type: 'string',
      description: 'Fact predicate/relation (e.g. "config_path", "supported_version", "api_endpoint")',
      required: false,
    },
    value: {
      type: 'string',
      description: 'Fact value or knowledge content',
      required: false,
    },
    skill_title: {
      type: 'string',
      description: 'Title of the learned procedural recipe (for "save_skill")',
      required: false,
    },
    skill_steps: {
      type: 'string',
      description: 'Step-by-step procedure or recipe (for "save_skill")',
      required: false,
    },
    command_name: {
      type: 'string',
      description: 'CLI command or idiom (for "save_command")',
      required: false,
    },
    command_intent: {
      type: 'string',
      description: 'What the command accomplishes (for "save_command")',
      required: false,
    },
  },
  execute: async (params) => {
    const action = String(params.action ?? '').trim();

    switch (action) {
      case 'learn_from_url': {
        const urlStr = String(params.url ?? '').trim();
        if (!urlStr) return { error: 'Missing "url" parameter' };

        try {
          const res = await safePublicFetch(urlStr, { timeoutMs: 12000 });
          const isHtml = res.contentType.includes('html');
          const cleanedText = (isHtml ? htmlToCleanText(res.text) : res.text.trim()).slice(0, 15000);
          const topic = String(params.topic ?? res.url).trim();
          const entityId = ensureEntityId(topic, 'concept', 'internet_self_update');

          const fact = createFact(entityId, 'learned_source_url', res.url, {
            source: 'internet_self_update',
            sourceRef: res.url,
            basis: 'reported',
            quote: cleanedText.slice(0, 500) || res.url,
          });

          return {
            success: true,
            fact_id: fact.id,
            url: res.url,
            topic,
            bytes_read: res.text.length,
            extracted_excerpt: cleanedText.slice(0, 1200) + (cleanedText.length > 1200 ? '...' : ''),
            message: `Ingested ${cleanedText.length} characters from ${res.url} and recorded source into memory vault.`,
          };
        } catch (err) {
          return { error: `Error fetching URL: ${err instanceof Error ? err.message : String(err)}` };
        }
      }

      case 'search_and_learn': {
        const query = String(params.query ?? '').trim();
        if (!query) return { error: 'Missing "query" parameter' };

        try {
          const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
          const res = await safePublicFetch(searchUrl, { timeoutMs: 8000 });
          const snippets: string[] = [];
          const matches = [...res.text.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)];
          for (const m of matches) {
            const clean = htmlToCleanText(m[1] ?? '');
            if (clean) snippets.push(clean);
            if (snippets.length >= 5) break;
          }

          const topic = String(params.topic ?? query).trim();
          let factId: string | undefined;
          if (snippets.length > 0) {
            const entityId = ensureEntityId(topic, 'concept', 'internet_search_learning');
            const fact = createFact(entityId, 'internet_research_summary', snippets.join(' | ').slice(0, 3800), {
              source: 'internet_search_learning',
              basis: 'reported',
            });
            factId = fact.id;
          }

          return {
            success: true,
            ...(factId ? { fact_id: factId } : {}),
            query,
            topic,
            results_found: snippets.length,
            snippets,
            message: snippets.length > 0
              ? `Learned ${snippets.length} findings for "${query}" and updated memory vault.`
              : `No snippets extracted for "${query}".`,
          };
        } catch (err) {
          return { error: `Search error: ${err instanceof Error ? err.message : String(err)}` };
        }
      }

      case 'save_fact': {
        const subject = String(params.topic ?? '').trim();
        const predicate = String(params.predicate ?? '').trim();
        const value = String(params.value ?? '').trim();
        if (!subject || !predicate || !value) {
          return { error: 'Missing required "topic", "predicate", or "value"' };
        }

        try {
          const entityId = ensureEntityId(subject, 'concept', 'agent_self_update');
          const fact = createFact(entityId, predicate, value, {
            source: 'agent_self_update',
            basis: 'reported',
          });
          return {
            success: true,
            id: fact.id,
            fact: `${subject} -> ${predicate} -> ${value}`,
            message: 'Durable fact saved into SQLite vault.',
          };
        } catch (err) {
          return { error: `Failed to save fact: ${err instanceof Error ? err.message : String(err)}` };
        }
      }

      case 'save_skill': {
        const title = String(params.skill_title ?? params.topic ?? '').trim();
        const steps = String(params.skill_steps ?? params.value ?? '').trim();
        if (!title || !steps) {
          return { error: 'Missing "skill_title" or "skill_steps"' };
        }

        try {
          const entityId = ensureEntityId(title, 'concept', 'agent_self_update');
          const fact = createFact(entityId, 'learned_procedure', steps, {
            source: 'agent_self_update',
            basis: 'reported',
          });
          return {
            success: true,
            id: fact.id,
            title,
            message: 'Learned procedural recipe saved into SQLite vault.',
          };
        } catch (err) {
          return { error: `Failed to save procedural recipe: ${err instanceof Error ? err.message : String(err)}` };
        }
      }

      case 'save_command': {
        const command = String(params.command_name ?? params.value ?? '').trim();
        const intent = String(params.command_intent ?? params.topic ?? '').trim();
        if (!command || !intent) {
          return { error: 'Missing "command_name" or "command_intent"' };
        }

        try {
          const subject = String(params.topic ?? intent).trim();
          const entityId = ensureEntityId(subject, 'tool', 'internet_learning');
          const fact = createFact(entityId, 'cli_idiom', command, {
            source: 'internet_learning',
            quote: intent,
            basis: 'reported',
          });
          return {
            success: true,
            id: fact.id,
            command,
            intent,
            message: 'CLI idiom persisted to SQLite vault.',
          };
        } catch (err) {
          return { error: `Failed to save command idiom: ${err instanceof Error ? err.message : String(err)}` };
        }
      }

      default:
        return {
          error: `Unknown action "${action}". Valid actions: "learn_from_url", "search_and_learn", "save_fact", "save_skill", "save_command"`,
        };
    }
  },
};
