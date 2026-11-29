export interface TextHighlightSegment {
  text: string;
  isHighlight: boolean;
}

/**
 * Splits wrapped lines into contiguous highlighted/normal text segments.
 * Supports multiple comma/pipe-separated highlight phrases and phrases wrapping across line breaks.
 */
export function splitLinesWithHighlights(
  lines: string[],
  highlightPhrase?: string | null
): TextHighlightSegment[][] {
  if (!Array.isArray(lines) || lines.length === 0) return [];

  const rawPhrase = (highlightPhrase || '').trim();
  if (!rawPhrase) {
    return lines.map((line) => [{ text: line, isHighlight: false }]);
  }

  const phrases = rawPhrase
    .split(/[,|]+/)
    .map((p) => p.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (phrases.length === 0) {
    return lines.map((line) => [{ text: line, isHighlight: false }]);
  }

  const fullText = lines.join(' ');
  const lowerFull = fullText.toLowerCase();
  const mask = new Uint8Array(fullText.length);

  for (const phrase of phrases) {
    const lowerPhrase = phrase.toLowerCase();
    let searchFrom = 0;
    while (searchFrom < lowerFull.length) {
      const idx = lowerFull.indexOf(lowerPhrase, searchFrom);
      if (idx === -1) break;
      for (let k = idx; k < idx + phrase.length && k < mask.length; k++) {
        mask[k] = 1;
      }
      searchFrom = idx + phrase.length;
    }
  }

  const result: TextHighlightSegment[][] = [];
  let cursor = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const segments: TextHighlightSegment[] = [];

    if (line.length === 0) {
      result.push([{ text: '', isHighlight: false }]);
      cursor += 1;
      continue;
    }

    let segStart = 0;
    let currentFlag = mask[cursor] === 1;

    for (let j = 1; j < line.length; j++) {
      const flag = mask[cursor + j] === 1;
      if (flag !== currentFlag) {
        segments.push({
          text: line.slice(segStart, j),
          isHighlight: currentFlag,
        });
        segStart = j;
        currentFlag = flag;
      }
    }

    segments.push({
      text: line.slice(segStart),
      isHighlight: currentFlag,
    });

    result.push(segments);
    cursor += line.length + 1; // +1 for joining space
  }

  return result;
}
