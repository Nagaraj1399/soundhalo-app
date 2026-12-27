import test from 'node:test';
import assert from 'node:assert/strict';
import {
  callGeminiJson,
  lowestThinkingLevel,
  resolveGeminiModels,
  type GeminiClientLike,
} from './gemini';

const SAMPLE_SCHEMA = {
  type: 'text' as const,
  mime_type: 'application/json' as const,
  schema: {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
  },
};

test('resolveGeminiModels puts GEMINI_MODEL first without duplicates, followed by flash-lite and 3.8-flash', () => {
  assert.deepEqual(resolveGeminiModels(undefined), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
  assert.deepEqual(resolveGeminiModels('  '), ['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
  assert.deepEqual(resolveGeminiModels('gemini-custom'), [
    'gemini-custom',
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
  ]);
  assert.deepEqual(resolveGeminiModels('gemini-3.5-flash-lite'), [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
  ]);
  assert.equal(lowestThinkingLevel('gemini-3.5-flash-lite'), 'minimal');
  assert.equal(lowestThinkingLevel('gemini-3.8-flash'), 'low');
});

test('callGeminiJson falls back in order on 404, 429, and 5xx, passes store=false and maxRetries=0, and logs safely', async () => {
  const seen: { model: unknown; store: unknown; maxRetries: unknown; hasSignal: boolean }[] = [];
  const logs: string[] = [];

  const fakeClient: GeminiClientLike = {
    interactions: {
      create: async (params, opts) => {
        seen.push({
          model: params.model,
          store: params.store,
          maxRetries: opts?.maxRetries,
          hasSignal: Boolean(opts?.signal),
        });
        if (params.model === 'model-a') {
          const e = new Error('Not found');
          (e as { status?: number }).status = 404;
          throw e;
        }
        if (params.model === 'model-b') {
          const e = new Error('Rate limited');
          (e as { status?: number }).status = 429;
          throw e;
        }
        if (params.model === 'model-c') {
          const e = new Error('Overloaded');
          (e as { status?: number }).status = 503;
          throw e;
        }
        return { output_text: '{"ok":true}' };
      },
    },
  };

  const res = await callGeminiJson({
    apiKey: 'SECRET-KEY-NEVER-LOG',
    tag: 'test-fallback',
    systemInstruction: 'sys',
    input: 'SECRET-PAYLOAD',
    responseFormat: SAMPLE_SCHEMA,
    client: fakeClient,
    models: ['model-a', 'model-b', 'model-c', 'model-d'],
    timeoutsMs: [500, 500, 500, 500],
    logger: (l) => logs.push(l),
  });

  assert.equal(res.model, 'model-d');
  assert.equal(res.outputText, '{"ok":true}');
  assert.deepEqual(
    seen.map((s) => s.model),
    ['model-a', 'model-b', 'model-c', 'model-d'],
  );
  for (const s of seen) {
    assert.equal(s.store, false);
    assert.equal(s.maxRetries, 0);
    assert.equal(s.hasSignal, true);
  }
  assert.equal(logs.length, 4);
  assert.match(logs[0], /model=model-a.*status=404/);
  assert.match(logs[1], /model=model-b.*status=429/);
  assert.match(logs[2], /model=model-c.*status=503/);
  assert.match(logs[3], /model=model-d.*status=ok/);
  for (const line of logs) {
    assert.equal(line.includes('SECRET-KEY'), false);
    assert.equal(line.includes('SECRET-PAYLOAD'), false);
  }
});

test('callGeminiJson aborts on hard timeout and falls back to next model', async () => {
  const aborted: string[] = [];
  const logs: string[] = [];

  const fakeClient: GeminiClientLike = {
    interactions: {
      create: async (params, opts) => {
        if (params.model === 'slow-model') {
          return await new Promise((_, reject) => {
            opts?.signal?.addEventListener('abort', () => {
              aborted.push('slow-model');
              const e = new Error('Aborted');
              e.name = 'AbortError';
              reject(e);
            });
          });
        }
        return { output_text: '{"ok":true}' };
      },
    },
  };

  const res = await callGeminiJson({
    apiKey: 'fake',
    tag: 'test-timeout',
    systemInstruction: 'sys',
    input: 'hello',
    responseFormat: SAMPLE_SCHEMA,
    client: fakeClient,
    models: ['slow-model', 'fast-model'],
    timeoutsMs: [40, 500],
    logger: (l) => logs.push(l),
  });

  assert.equal(res.model, 'fast-model');
  assert.deepEqual(aborted, ['slow-model']);
  assert.match(logs[0], /model=slow-model.*status=timeout/);
  assert.match(logs[1], /model=fast-model.*status=ok/);
});

test('callGeminiJson retries the same model without thinking_level when rejected with 400', async () => {
  const calls: { model: unknown; hasThinking: boolean }[] = [];

  const fakeClient: GeminiClientLike = {
    interactions: {
      create: async (params) => {
        const hasThinking = Boolean(
          params.generation_config &&
            typeof params.generation_config === 'object' &&
            'thinking_level' in params.generation_config,
        );
        calls.push({ model: params.model, hasThinking });
        if (hasThinking) {
          const e = new Error('Thinking level THINKING_LEVEL_MINIMAL is not supported for this model.');
          (e as { status?: number }).status = 400;
          throw e;
        }
        return { output_text: '{"ok":true}' };
      },
    },
  };

  const res = await callGeminiJson({
    apiKey: 'fake',
    tag: 'test-thinking',
    systemInstruction: 'sys',
    input: 'hello',
    responseFormat: SAMPLE_SCHEMA,
    client: fakeClient,
    models: ['model-no-think', 'backup-model'],
    timeoutsMs: [500, 500],
    logger: () => {},
  });

  assert.equal(res.model, 'model-no-think');
  assert.deepEqual(calls, [
    { model: 'model-no-think', hasThinking: true },
    { model: 'model-no-think', hasThinking: false },
  ]);
});

test('callGeminiJson throws when all models fail and does not fall back on 403', async () => {
  const tried: string[] = [];

  const forbiddenClient: GeminiClientLike = {
    interactions: {
      create: async (params) => {
        tried.push(String(params.model));
        const e = new Error('Permission denied');
        (e as { status?: number }).status = 403;
        throw e;
      },
    },
  };

  await assert.rejects(
    () =>
      callGeminiJson({
        apiKey: 'fake',
        tag: 'test-403',
        systemInstruction: 'sys',
        input: 'hello',
        responseFormat: SAMPLE_SCHEMA,
        client: forbiddenClient,
        models: ['m1', 'm2'],
        timeoutsMs: [200, 200],
        logger: () => {},
      }),
    /Permission denied/,
  );
  assert.deepEqual(tried, ['m1']);

  const allFailClient: GeminiClientLike = {
    interactions: {
      create: async () => {
        const e = new Error('Service unavailable');
        (e as { status?: number }).status = 503;
        throw e;
      },
    },
  };

  await assert.rejects(
    () =>
      callGeminiJson({
        apiKey: 'fake',
        tag: 'test-all-fail',
        systemInstruction: 'sys',
        input: 'hello',
        responseFormat: SAMPLE_SCHEMA,
        client: allFailClient,
        models: ['m1', 'm2'],
        timeoutsMs: [200, 200],
        logger: () => {},
      }),
    /Service unavailable/,
  );
});
