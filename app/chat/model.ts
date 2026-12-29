export function evidence(value: unknown): { title: string; url: string | null }[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item) => {
		if (
			typeof item?.title !== "string" ||
			!item.title.trim() ||
			(item.url !== null && typeof item.url !== "string")
		)
			return false;
		if (item.url === null) return true;
		try {
			return new URL(item.url).protocol === "https:";
		} catch {
			return false;
		}
	});
}

export type Turn = { role: string; content: string };
export function payload(
	text: string,
	conversationId: string | null,
	history: Turn[],
) {
	return {
		text,
		conversationId,
		history: conversationId
			? []
			: history.slice(-10).map(({ role, content }) => ({ role, content })),
	};
}
