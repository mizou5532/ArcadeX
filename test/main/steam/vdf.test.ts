import { describe, expect, it } from 'vitest';
import { parseVdf } from '../../../src/main/steam/vdf';

describe('parseVdf', () => {
  it('parses nested blocks with lowercased keys', () => {
    const r = parseVdf('"AppState" { "AppID" "10" "Inner" { "Name" "x" } }');
    expect(r).toEqual({ appstate: { appid: '10', inner: { name: 'x' } } });
  });
  it('handles escaped quotes and backslashes', () => {
    const r = parseVdf('"a" { "name" "Say \\"hi\\"" "path" "C:\\\\Games" }');
    expect(r.a.name).toBe('Say "hi"');
    expect(r.a.path).toBe('C:\\Games');
  });
  it('ignores // comments', () => {
    const r = parseVdf('// header\n"a" { // c\n "k" "v" // tail\n }');
    expect(r).toEqual({ a: { k: 'v' } });
  });
});
