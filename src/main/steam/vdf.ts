/** Minimal Valve KeyValues (VDF/ACF) parser. Keys are lowercased; values stay strings. */
export function parseVdf(text: string): Record<string, any> {
  let i = 0;
  const n = text.length;

  const skipSpace = (): void => {
    while (i < n) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '﻿') i++;
      else if (c === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') i++;
      } else break;
    }
  };

  const readToken = (): string | null => {
    skipSpace();
    if (i >= n) return null;
    const c = text[i];
    if (c === '{' || c === '}') return null;
    if (c === '"') {
      i++;
      let out = '';
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const e = text[i + 1];
          out += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
        } else out += text[i++];
      }
      i++; // closing quote
      return out;
    }
    let out = '';
    while (i < n && !/[\s{}"]/.test(text[i])) out += text[i++];
    return out;
  };

  const readBlock = (): Record<string, any> => {
    const obj: Record<string, any> = {};
    for (;;) {
      skipSpace();
      if (i >= n) return obj;
      if (text[i] === '}') { i++; return obj; }
      const key = readToken();
      if (key === null) { i++; continue; }
      skipSpace();
      if (text[i] === '{') {
        i++;
        obj[key.toLowerCase()] = readBlock();
      } else {
        const value = readToken();
        if (value === null) return obj;
        obj[key.toLowerCase()] = value;
      }
    }
  };

  return readBlock();
}
