import { describe, expect, test } from 'bun:test';
import { containsStopPhrase, containsWakePhrase, hasSpokenContent, wakeCommandFrom } from './wake-phrase.ts';

describe('containsWakePhrase', () => {
  test('matches the bare wake phrase', () => {
    expect(containsWakePhrase('ignatius')).toBe(true);
    expect(containsWakePhrase('ignatius')).toBe(true);
    expect(containsWakePhrase('ignatius')).toBe(true);
  });

  test('matches when the wake phrase appears mid-sentence', () => {
    expect(containsWakePhrase('Hey ignatius, how are you')).toBe(true);
    expect(containsWakePhrase('Tell ignatius to send the email')).toBe(true);
    expect(containsWakePhrase('I told ignatius already')).toBe(true);
  });

  test('respects word boundaries (does not match substrings)', () => {
    expect(containsWakePhrase('ignatiusson')).toBe(false);
    expect(containsWakePhrase('starignatius')).toBe(false);
    expect(containsWakePhrase('antiignatiust')).toBe(false);
  });

  test('treats punctuation as a word boundary', () => {
    expect(containsWakePhrase('Hello, ignatius.')).toBe(true);
    expect(containsWakePhrase('"ignatius!"')).toBe(true);
    expect(containsWakePhrase('(ignatius)')).toBe(true);
    expect(containsWakePhrase('ignatius?')).toBe(true);
  });

  test('handles empty / null-ish input safely', () => {
    expect(containsWakePhrase('')).toBe(false);
    // The function takes string only, but we exercise the early-exit
    // branch by passing an empty string explicitly.
    expect(containsWakePhrase(' ')).toBe(false);
  });

  test('handles whitespace-only and unrelated text', () => {
    expect(containsWakePhrase('hello world')).toBe(false);
    expect(containsWakePhrase('the assistant said hello')).toBe(false);
    expect(containsWakePhrase('   ')).toBe(false);
  });

  test('is robust to multiline TTS input (the daemon flag-on-tts_text use case)', () => {
    expect(containsWakePhrase('First sentence.\nSecond sentence with ignatius.')).toBe(true);
    expect(containsWakePhrase('Line one.\nLine two.\nLine three.')).toBe(false);
  });

  test('matches multiple occurrences (still returns true; not a count)', () => {
    expect(containsWakePhrase('ignatius told ignatius about ignatius')).toBe(true);
  });
});

describe('containsStopPhrase', () => {
  test('matches spoken stop phrases with TTS punctuation', () => {
    expect(containsStopPhrase("Say 'ignatius, stop' to interrupt me.")).toBe(true);
    expect(containsStopPhrase('ignatius stop')).toBe(true);
    expect(containsStopPhrase('You can say "ignatius... be quiet" anytime.')).toBe(true);
    expect(containsStopPhrase('ignatius quiet')).toBe(true);
  });

  test('does not match ordinary mentions of ignatius or stop', () => {
    expect(containsStopPhrase('ignatius stopped the timer for you')).toBe(false);
    expect(containsStopPhrase('Ask ignatius about the bus stop')).toBe(false);
    expect(containsStopPhrase('Please stop by tomorrow')).toBe(false);
    expect(containsStopPhrase('')).toBe(false);
  });
});

describe('wakeCommandFrom', () => {
  test('returns the command that follows the wake word', () => {
    expect(wakeCommandFrom('ignatius play music')).toBe('play music');
    expect(wakeCommandFrom('Hey ignatius, what are you working on?')).toBe('what are you working on?');
    expect(wakeCommandFrom('ignatius: open the dashboard')).toBe('open the dashboard');
  });

  test('uses the LAST wake word so lead-in chatter is dropped', () => {
    expect(wakeCommandFrom("I'm at home, ignatius play music")).toBe('play music');
    expect(wakeCommandFrom('I told ignatius already. ignatius, mute yourself')).toBe('mute yourself');
  });

  test('returns "" for a bare summon, whatever punctuation STT tacks on', () => {
    // The bug: "Hey ignatius!" left a "!" behind, which was run as the whole
    // user turn and answered with three hundred lines of counting.
    expect(wakeCommandFrom('Hey ignatius!')).toBe('');
    expect(wakeCommandFrom('Hey ignatius?')).toBe('');
    expect(wakeCommandFrom('Hey ignatius.')).toBe('');
    expect(wakeCommandFrom('ignatius!!')).toBe('');
    expect(wakeCommandFrom('ignatius...')).toBe('');
    expect(wakeCommandFrom('ignatius')).toBe('');
    expect(wakeCommandFrom('ignatius —')).toBe('');
    expect(wakeCommandFrom('"ignatius?!"')).toBe('');
  });

  test('keeps a command that merely opens with punctuation', () => {
    expect(wakeCommandFrom('ignatius, "play music"')).toBe('play music"');
    expect(wakeCommandFrom('ignatius \u2014 5 minute timer')).toBe('5 minute timer');
  });

  test('keeps punctuation that belongs to the command, not to the gap', () => {
    // The mirror of the bug: stripping every leading symbol would quietly
    // rewrite these. Only separators come off.
    expect(wakeCommandFrom('ignatius, $100 budget for the trip')).toBe('$100 budget for the trip');
    expect(wakeCommandFrom('ignatius, #general is muted')).toBe('#general is muted');
    expect(wakeCommandFrom('ignatius +5 minutes on the timer')).toBe('+5 minutes on the timer');
    expect(wakeCommandFrom('ignatius, @dad called')).toBe('@dad called');
  });

  test('accepts non-Latin commands', () => {
    expect(wakeCommandFrom('ignatius, che ore sono?')).toBe('che ore sono?');
    expect(wakeCommandFrom('ignatius, 天気は?')).toBe('天気は?');
  });

  test('returns "" when there is no wake word at all', () => {
    expect(wakeCommandFrom('play music')).toBe('');
    expect(wakeCommandFrom('ignatiusson play music')).toBe('');
    expect(wakeCommandFrom('')).toBe('');
  });
});

describe('hasSpokenContent', () => {
  test('accepts anything with a letter or a digit', () => {
    expect(hasSpokenContent('what are you working on?')).toBe(true);
    expect(hasSpokenContent('5')).toBe(true);
    expect(hasSpokenContent('...ok')).toBe(true);
    expect(hasSpokenContent('\u5929\u6c17\u306f?')).toBe(true);
  });

  test('rejects the punctuation STT invents out of silence', () => {
    expect(hasSpokenContent('.')).toBe(false);
    expect(hasSpokenContent('!')).toBe(false);
    expect(hasSpokenContent('?!')).toBe(false);
    expect(hasSpokenContent('...')).toBe(false);
    expect(hasSpokenContent('  ')).toBe(false);
    expect(hasSpokenContent('')).toBe(false);
  });
});
