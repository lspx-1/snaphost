/** Short, readable differences between two texts. Lines are compared, long lines are shown around the change. */

const CELLS = 2e6; // work per comparison, about 10 ms
const LINE = 200;

const linesOf = (text) => {
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

/** [{ t: ' ' | '-' | '+', a, b, text }], a and b = line numbers before and after */
function compare(textA, textB) {
  const [A, B] = [linesOf(textA), linesOf(textB)];
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let end = 0;
  while (end < A.length - start && end < B.length - start && A[A.length - 1 - end] === B[B.length - 1 - end]) end++;

  const out = [];
  for (let i = 0; i < start; i++) out.push({ t: ' ', b: i + 1, text: A[i] });
  const a = A.slice(start, A.length - end);
  const b = B.slice(start, B.length - end);
  const removed = (i) => out.push({ t: '-', b: 0, text: a[i] });
  const added = (j) => out.push({ t: '+', b: start + j + 1, text: b[j] });
  if (a.length * b.length > CELLS) {
    a.forEach((_, i) => removed(i));
    b.forEach((_, j) => added(j));
  } else {
    // Longest common sequence of lines, from the end
    const w = b.length + 1;
    const best = new Uint32Array((a.length + 1) * w);
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) best[i * w + j] = a[i] === b[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
    }
    let [i, j] = [0, 0];
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        out.push({ t: ' ', b: start + j + 1, text: a[i] });
        i++;
        j++;
      } else if (i < a.length && (j >= b.length || best[(i + 1) * w + j] >= best[i * w + j + 1])) removed(i++);
      else added(j++);
    }
  }
  for (let k = B.length - end; k < B.length; k++) out.push({ t: ' ', b: k + 1, text: B[k] });
  return out;
}

/** Part of a long line around the place where it differs from its counterpart. */
function shorten(text, other) {
  if (text.length <= LINE) return text;
  let same = 0;
  while (other !== undefined && same < text.length && text[same] === other[same]) same++;
  const from = Math.max(0, Math.min(same - 60, text.length - LINE));
  return `${from ? '…' : ''}${text.slice(from, from + LINE)}${from + LINE < text.length ? '…' : ''}`;
}

/**
 * { added, removed, diff }. diff: "Zeile 12:" followed by lines with "-", "+" and two unchanged ones around
 * them, "" if nothing differs. maxLines: 0 = only count.
 */
export function compareTexts(textA, textB, { maxLines = 60, context = 2 } = {}) {
  const lines = compare(textA, textB);
  const near = new Uint8Array(lines.length);
  let added = 0;
  let removed = 0;
  lines.forEach((l, i) => {
    if (l.t === ' ') return;
    if (l.t === '+') added++;
    else removed++;
    near.fill(1, Math.max(0, i - context), i + context + 1);
  });
  if (!maxLines) return { added, removed };

  const out = [];
  let shown = 0;
  for (let i = 0; i < lines.length && out.length < maxLines; i++) {
    if (!near[i]) continue;
    if (!i || !near[i - 1]) {
      let k = i;
      while (k < lines.length && !lines[k].b) k++;
      out.push(k < lines.length ? `Zeile ${lines[k].b}:` : 'Am Ende:');
    }
    if (lines[i].t === ' ') {
      out.push(` ${shorten(lines[i].text)}`);
      continue;
    }
    // A block of changes: the n-th removed line belongs to the n-th added one
    let end = i;
    while (end < lines.length && lines[end].t !== ' ') end++;
    const block = lines.slice(i, end);
    const sides = { '-': block.filter((l) => l.t === '-'), '+': block.filter((l) => l.t === '+') };
    const at = { '-': 0, '+': 0 };
    for (const l of block) {
      if (out.length >= maxLines) break;
      out.push(l.t + shorten(l.text, sides[l.t === '-' ? '+' : '-'][at[l.t]++]?.text));
      shown++;
    }
    i = end - 1;
  }
  if (shown < added + removed) out.push(`… noch ${added + removed - shown} geänderte Zeilen`);
  return { added, removed, diff: out.join('\n') };
}
