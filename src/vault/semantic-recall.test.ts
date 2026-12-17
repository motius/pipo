import { beforeEach, describe, expect, test } from 'bun:test';
import { initDatabase } from './schema.ts';
import { createEntity } from './entities.ts';
import { createFact, deleteFact } from './facts.ts';
import { retrieveForMessage, getKnowledgeForMessage } from './retrieval.ts';
import { countVectors, searchSemanticFacts } from './vectors.ts';

describe('semantic vector recall integration', () => {
  beforeEach(() => {
    initDatabase(':memory:');
  });

  test('createFact indexes a local vector and deleteFact cleans it up', () => {
    const alice = createEntity('person', 'Alice');
    const fact = createFact(alice.id, 'deployment_process', 'Kubernetes cluster configuration');
    expect(countVectors()).toBe(1);

    const hits = searchSemanticFacts('deploying kubernetes config', { minScore: 0.3 });
    expect(hits.length).toBe(1);
    expect(hits[0]!.factId).toBe(fact.id);

    expect(deleteFact(fact.id)).toBe(true);
    expect(countVectors()).toBe(0);
  });

  test('retrieveForMessage falls back to semantic vector recall on morphological mismatch', () => {
    const svc = createEntity('project', 'BillingService');
    createFact(svc.id, 'architecture_note', 'kubernetes orchestrator deployment pipeline');

    // Query shares no exact whole-word tokens with the fact or entity name,
    // so lexical recallTerms() finds nothing while local char3/prefix vectors match.
    const profiles = retrieveForMessage('orchestrating deployments');
    expect(profiles.length).toBe(1);
    expect(profiles[0]!.entity.name).toBe('BillingService');

    const ctx = getKnowledgeForMessage('orchestrating deployments');
    expect(ctx).toContain('BillingService');
    expect(ctx).toContain('kubernetes orchestrator deployment pipeline');
  });
});
