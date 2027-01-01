import { describe, expect, it, vi } from 'vitest';
import { aiSearchSettings } from './aiSearchSettings.js';
import {
  answerShape,
  GeminiInterpreter,
  instructions,
} from './geminiInterpreter.js';
import { InterpretationError } from './interpretation.js';

const apiKey = 'test-key-that-must-not-leak';
const sentence = 'calm piano for studying';

const answering = (text: string): object => ({
  candidates: [{ content: { parts: [{ text }] } }],
});
const good = {
  searches: ['calm piano', 'study music'],
  genre: 'Classical',
  mood: 'calm',
};

function gemini(respond: (init: RequestInit) => Promise<Response>) {
  const fetchImpl = vi.fn((_url: string, init: RequestInit) => respond(init));
  const interpreter = new GeminiInterpreter({
    apiKey,
    model: 'test-model',
    fetchImpl,
  });
  return { interpreter, fetchImpl };
}
const replying = (body: object, status = 200) =>
  gemini(() => Promise.resolve(Response.json(body, { status })));

describe('GeminiInterpreter', () => {
  it('gives the searches and the genre', async () => {
    const { interpreter } = replying(answering(JSON.stringify(good)));
    await expect(interpreter.interpret(sentence)).resolves.toEqual(good);
  });

  it('sends exactly our instructions and the sentence, and nothing else', async () => {
    const { interpreter, fetchImpl } = replying(
      answering(JSON.stringify(good)),
    );
    await interpreter.interpret(sentence);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent',
    );
    expect(init?.headers).toEqual({
      'x-goog-api-key': apiKey,
      'content-type': 'application/json',
    });
    const body: unknown = JSON.parse(
      typeof init?.body === 'string' ? init.body : '',
    );
    expect(body).toEqual({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: [{ role: 'user', parts: [{ text: sentence }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: answerShape,
        maxOutputTokens: aiSearchSettings.maxOutputTokens,
      },
    });
  });

  it('understands "not about music"', async () => {
    const { interpreter } = replying(answering('{"searches":[],"genre":null}'));
    await expect(interpreter.interpret(sentence)).resolves.toEqual({
      searches: [],
      genre: null,
      mood: null,
    });
  });

  it('drops a genre or mood that does not exist but keeps the searches', async () => {
    const { interpreter } = replying(
      answering(
        '{"searches":["calm piano"],"genre":"Invented","mood":"Invented"}',
      ),
    );
    await expect(interpreter.interpret(sentence)).resolves.toEqual({
      searches: ['calm piano'],
      genre: null,
      mood: null,
    });
  });

  it('tidies line breaks out of a phrase', async () => {
    const { interpreter } = replying(
      answering(
        JSON.stringify({ searches: [' calm\n\u0000piano '], genre: null }),
      ),
    );
    await expect(interpreter.interpret(sentence)).resolves.toMatchObject({
      searches: ['calm piano'],
    });
  });

  it.each([
    ['plain words', answering('Here are some songs!')],
    ['a cut-off answer', answering('{"searches":["calm')],
    [
      'too many searches',
      answering('{"searches":["a","b","c","d"],"genre":null}'),
    ],
    ['an empty phrase', answering('{"searches":[" "],"genre":null}')],
    [
      'an endless phrase',
      answering(JSON.stringify({ searches: ['a'.repeat(61)], genre: null })),
    ],
    ['a blocked sentence', { promptFeedback: { blockReason: 'SAFETY' } }],
    ['no candidates', { candidates: [] }],
  ])('refuses %s', async (_what, body) => {
    const { interpreter } = replying(body);
    await expect(interpreter.interpret(sentence)).rejects.toBeInstanceOf(
      InterpretationError,
    );
  });

  it.each([429, 403, 500])(
    'reports a %i by its number only, without trying again',
    async (status) => {
      const { interpreter, fetchImpl } = replying(
        { error: { message: `${apiKey} ${sentence}` } },
        status,
      );
      await expect(interpreter.interpret(sentence)).rejects.toThrow(
        new InterpretationError(`Gemini answered ${status}.`),
      );
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );

  it('does not repeat the key or the sentence when the connection fails', async () => {
    const { interpreter } = gemini(() =>
      Promise.reject(new TypeError(`failed: ${apiKey} ${sentence}`)),
    );
    await expect(interpreter.interpret(sentence)).rejects.toThrow(
      /^Gemini could not be reached or sent something unreadable\.$/,
    );
  });

  it('gives up when the time is over', async () => {
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort());
    const { interpreter } = gemini((init) => {
      init.signal?.throwIfAborted();
      return Promise.resolve(Response.json({}));
    });
    await expect(interpreter.interpret(sentence)).rejects.toThrow(
      'Gemini took too long.',
    );
    expect(timeout).toHaveBeenCalledWith(aiSearchSettings.timeoutMs);
    timeout.mockRestore();
  });
});
