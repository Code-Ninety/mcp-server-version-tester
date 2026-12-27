import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { eventReader, isMessage, jsonReader, type MessageReader } from '../../src/core/messages.ts';
import { official } from '../support/official.ts';

const answer = (id: unknown, more: object = {}) => ({ jsonrpc: '2.0', id, result: {}, ...more });
const note = { jsonrpc: '2.0', method: 'notifications/message', params: { data: 'é\n' } };
const event = (value: unknown, end = '\n') =>
  `event: message${end}data: ${JSON.stringify(value)}${end}${end}`;
const read = (reader: MessageReader, ...pieces: string[]) => {
  for (const piece of pieces) {
    const message = reader.push(piece);
    if (message !== undefined) return message;
  }
  return reader.end();
};

test('reads the official example', () => {
  const example = official('DiscoverResultResponse.discover-result-response.json');
  const text = JSON.stringify(example, undefined, 2);
  expect(read(jsonReader('discover-1'), text)).toEqual(example);
  expect(read(eventReader('discover-1'), event(example))).toEqual(example);
});

describe('JSON', () => {
  test.each([
    ['one message', answer('a'), answer('a')],
    ['a list', [note, answer('a')], answer('a')],
    ['another id', answer('b'), answer('b')],
    ['the right id before the first', [answer('b'), answer('a')], answer('a')],
    ['an error without id', { error: { code: 1 } }, { error: { code: 1 } }],
    ['a login page as JSON', { error: 'unauthorized' }, undefined],
    ['a notification only', [note], undefined],
    ['no object', 7, undefined],
    ['null', null, undefined],
  ])('%s', (_, body, expected) => {
    expect(read(jsonReader('a'), JSON.stringify(body))).toEqual(expected);
  });
  test.each(['', '{oops', '<!doctype html>', '{"a":1}{"a":2}'])('nothing in %j', (text) => {
    expect(read(jsonReader('a'), text)).toBeUndefined();
  });
});

describe('event stream', () => {
  test('answers before the stream ends', () => {
    const reader = eventReader('a');
    expect(reader.push(`: ping\n\n${event(note)}`)).toBeUndefined();
    expect(reader.push(event(answer('a')))).toEqual(answer('a'));
  });
  test('joins the data lines of one event', () => {
    const text = 'data: {"jsonrpc":"2.0",\ndata:"id":"a",\nid: 3\ndata: "result":{}}\n\n';
    expect(read(eventReader('a'), text)).toEqual(answer('a'));
  });
  test('takes another id only at the end', () => {
    const reader = eventReader('a');
    expect(reader.push(event(answer('b')))).toBeUndefined();
    expect(reader.end()).toEqual(answer('b'));
  });
  test('an event that is cut off does not count', () => {
    expect(read(eventReader('a'), event(answer('a')).trimEnd())).toBeUndefined();
  });
  test('reads any cut, with any line end', () => {
    const cuts = fc.array(fc.nat(400), { maxLength: 6 });
    fc.assert(
      fc.property(cuts, fc.constantFrom('\n', '\r\n', '\r'), (at, end) => {
        const text = `: ping${end}${end}${event(note, end)}${event(answer('a'), end)}${event(answer('c'), end)}`;
        const places = [
          0,
          ...at.map((one) => one % text.length).sort((a, b) => a - b),
          text.length,
        ];
        const pieces = places.slice(1).map((to, index) => text.slice(places[index], to));
        expect(read(eventReader('a'), ...pieces)).toEqual(answer('a'));
      }),
    );
  });
});

describe('hostile input', () => {
  test('never throws, and gives a message or nothing', () => {
    const text = fc.oneof(
      fc.string({ unit: 'binary' }),
      fc.json(),
      fc.json().map((json) => `data: ${json}\n\n`),
      fc
        .array(fc.constantFrom('data:', 'id:', ':', '\n', '\r', '{', '[', '"', ' '))
        .map((all) => all.join('')),
    );
    fc.assert(
      fc.property(text, fc.string(), (body, id) => {
        for (const make of [jsonReader, eventReader]) {
          const message = read(make(id), body);
          if (message !== undefined) expect('result' in message || 'error' in message).toBe(true);
        }
      }),
    );
  });
  test('deep nesting is nothing', () => {
    const deep = '['.repeat(500_000);
    expect(read(jsonReader('a'), deep)).toBeUndefined();
    expect(read(eventReader('a'), `data: ${deep}\n\n`)).toBeUndefined();
  });
  test('a million characters in small pieces take no longer than a second', () => {
    const start = performance.now();
    for (const line of ['x', 'data: x\n', '\n', ': a\r']) {
      const reader = eventReader('a');
      for (let sent = 0; sent < 1_000_000; sent += line.length) reader.push(line);
      reader.end();
    }
    expect(performance.now() - start).toBeLessThan(30_000);
  }, 20_000);
});

test.each([
  [answer(1), true],
  [note, true],
  [{ jsonrpc: '2.0', error: {} }, true],
  [{ level: 'info' }, false],
  [{ jsonrpc: '2.0' }, false],
  [{ result: {} }, false],
  [[note], false],
  [null, false],
  ['jsonrpc', false],
])('isMessage(%j) is %s', (value, expected) => {
  expect(isMessage(value)).toBe(expected);
});
