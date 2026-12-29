// A source may support multiple statements with different quotes.
export function answerParts(answer: string, citations: {ref: string}[]) {
  const parts: (string | number)[] = [];
  let start = 0, next = 0;
  for (const hit of answer.matchAll(/\[([KP]\d+)\]/g)) {
    if (hit[1] !== citations[next]?.ref) continue;
    parts.push(answer.slice(start, hit.index), next++);
    start = hit.index + hit[0].length;
  }
  parts.push(answer.slice(start));
  return parts;
}
