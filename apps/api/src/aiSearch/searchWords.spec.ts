import { describe, expect, it } from 'vitest';
import { wordPairs } from './searchWords.js';

describe('wordPairs', () => {
  it.each([
    ['sad songs for a rainy night', ['sad rainy', 'rainy night']],
    ['Something like Daft Punk!', ['daft punk']],
    ['90s hip hop, with jazz samples', ['90s hip', 'hip hop', 'hop jazz']],
    ['play some JAZZ', ['jazz']],
    ['I’d like r&b', ['r&b']],
    ['వర్షం పాటలు', ['వర్షం పాటలు']],
    ['la la la la', ['la la']],
    ['some music for me', []],
    ['?! - &', []],
  ])('turns "%s" into %j', (text, expected) => {
    expect(wordPairs(text)).toEqual(expected);
  });
});
