import type { ReactNode } from 'react';

/**
 * N° 55 : mise en forme simple et sûre du journal (jamais de HTML) :
 * **gras**, *italique*, lignes « - » en liste à puces, adresses https en liens.
 */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|https:\/\/[^\s<>"')\]]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith('**')) out.push(<strong key={key} className="font-bold text-text">{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('*')) out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    else out.push(<a key={key} href={tok} target="_blank" rel="noreferrer" className="break-all font-semibold text-accent-ink hover:underline">{tok}</a>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split(/\r?\n/);
  let list: string[] = [];
  const flush = (k: number) => {
    if (list.length === 0) return;
    blocks.push(
      <ul key={`ul-${k}`} className="m-0 list-disc pl-5">
        {list.map((l, j) => <li key={j}>{inline(l, `li-${k}-${j}`)}</li>)}
      </ul>,
    );
    list = [];
  };
  lines.forEach((line, k) => {
    const item = /^\s*[-•]\s+(.*)$/.exec(line);
    if (item) {
      list.push(item[1]);
      return;
    }
    flush(k);
    if (line.trim()) blocks.push(<p key={`p-${k}`} className="m-0">{inline(line, `p-${k}`)}</p>);
  });
  flush(lines.length);
  return <div className="flex flex-col gap-1.5 text-sm leading-relaxed text-soft">{blocks}</div>;
}
