type Chunk = {
	ordinal: number;
	start: number;
	end: number;
	section: string | null;
	body: string;
	input: string;
};

function safeBoundary(text: string, offset: number) {
	const before = text.charCodeAt(offset - 1);
	const after = text.charCodeAt(offset);
	return before >= 0xd800 &&
		before <= 0xdbff &&
		after >= 0xdc00 &&
		after <= 0xdfff
		? offset - 1
		: offset;
}

export function chunkDocument(text: string): { text: string; chunks: Chunk[] } {
	const chunks: Chunk[] = [];
	const sections: { start: number; title: string | null }[] = [
		{ start: 0, title: null },
	];
	for (const match of text.matchAll(/^#{1,6}[ \t]+([^\r\n]+)\r?$/gm)) {
		const title = match[1].trim().replace(/[ \t]+#+$/, "");
		if (title) sections.push({ start: match.index, title });
	}
	for (const [i, { start: first, title: section }] of sections.entries()) {
		const limit = sections[i + 1]?.start ?? text.length;
		let previousStart = first;
		for (let start = first; start < limit; ) {
			let end = limit;
			if (limit - start > 1440) {
				const window = text.slice(start, start + 1440);
				let best: [number, number] | undefined;
				for (const match of window.matchAll(
					/\r?\n[ \t]*\r?\n|[.!?。！？][”’"')\]]*\s+|\s+/gu,
				)) {
					const offset = match.index + match[0].length;
					if (offset < 960) continue;
					const priority = /\n[^\S\n]*\n/.test(match[0])
						? 0
						: /\S/.test(match[0])
							? 1
							: 2;
					const score = priority * 500 + Math.abs(offset - 1200);
					if (!best || score < best[0]) best = [score, offset];
				}
				end = safeBoundary(text, start + (best?.[1] ?? 1200));
			}
			let overlapStart = start;
			if (start !== first) {
				const candidate = Math.max(previousStart, start - 200);
				overlapStart =
					safeBoundary(text, candidate) < candidate ? candidate + 1 : candidate;
			}
			const body = text.slice(start, end);
			const heading = section && start !== first ? `${section}\n` : "";
			chunks.push({
				ordinal: chunks.length,
				start,
				end,
				section,
				body,
				input: heading + text.slice(overlapStart, start) + body,
			});
			previousStart = start;
			start = end;
		}
	}
	return { text, chunks };
}
