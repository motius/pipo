import { describe, expect, test } from 'bun:test';
import {
  channelAllowList,
  channelAllowListUsable,
  channelOwnerId,
  discordAllowList,
  isDiscordSnowflake,
  isTelegramUserId,
  telegramAllowList,
} from './allow-list.ts';

const SNOWFLAKE = '123456789012345678';

describe('telegramAllowList', () => {
  test('valid positive integers are kept, in order and deduplicated', () => {
    const list = telegramAllowList([42, 7, 42]);
    expect(list.ids).toEqual([42, 7]);
    expect(list.restricted).toBe(true);
    expect(list.problems).toEqual([]);
    expect(list.entries).toEqual(['42', '7']);
  });

  test('a string is not treated as a list or a substring match: it locks the channel', () => {
    const list = telegramAllowList('12345');
    expect(list.restricted).toBe(true);
    expect(list.ids).toEqual([]);
    expect(channelAllowListUsable(list)).toBe(false);
    expect(list.problems[0]).toContain('must be a list');
    expect(list.entries).toEqual(['12345']);
  });

  test('malformed entries are reported and ignored, valid ones still work', () => {
    const list = telegramAllowList(['42', -5, 7.5, 99, null]);
    expect(list.ids).toEqual([99]);
    expect(list.restricted).toBe(true);
    expect(list.problems.length).toBe(4);
    expect(list.rejected).toEqual(['42', '-5', '7.5', 'null']);
    expect(list.entries).toEqual(['42', '-5', '7.5', '99', 'null']);
  });

  test('absent or empty list is not restricted, and therefore not usable', () => {
    for (const raw of [undefined, null, []]) {
      const list = telegramAllowList(raw);
      expect(list.restricted).toBe(false);
      expect(list.ids).toEqual([]);
      expect(channelAllowListUsable(list)).toBe(false);
    }
  });
});

describe('discordAllowList', () => {
  test('accepts 17-20 digit quoted snowflakes', () => {
    const list = discordAllowList([SNOWFLAKE, '12345678901234567']);
    expect(list.ids).toEqual([SNOWFLAKE, '12345678901234567']);
    expect(list.problems).toEqual([]);
  });

  test('rejects numbers, short strings, leading zeros and oversized values', () => {
    expect(isDiscordSnowflake(Number(SNOWFLAKE))).toBe(false);
    expect(isDiscordSnowflake('123')).toBe(false);
    expect(isDiscordSnowflake('0123456789012345678')).toBe(false);
    expect(isDiscordSnowflake('99999999999999999999')).toBe(false);
    const list = discordAllowList([123, '123', SNOWFLAKE]);
    expect(list.ids).toEqual([SNOWFLAKE]);
    expect(list.problems.length).toBe(2);
    expect(channelAllowListUsable(list)).toBe(true);
  });
});

describe('channelOwnerId', () => {
  test('is the first entry only when valid — a typo never passes ownership down', () => {
    expect(channelOwnerId('telegram', [42, 7])).toBe(42);
    expect(channelOwnerId('telegram', ['42', 7])).toBeNull();
    expect(channelOwnerId('discord', [SNOWFLAKE])).toBe(SNOWFLAKE);
    expect(channelOwnerId('discord', [123, SNOWFLAKE])).toBeNull();
    expect(channelOwnerId('telegram', [])).toBeNull();
  });
});

describe('channelAllowList / usability', () => {
  test('unknown channels have no allow-list', () => {
    expect(channelAllowList('slack', [1])).toBeNull();
    expect(channelAllowListUsable(null)).toBe(false);
  });
  test('valid list usable', () => {
    expect(isTelegramUserId(1)).toBe(true);
    expect(isTelegramUserId(0)).toBe(false);
    expect(channelAllowListUsable(channelAllowList('telegram', [42]))).toBe(true);
    expect(channelAllowListUsable(channelAllowList('discord', [SNOWFLAKE]))).toBe(true);
  });
});
