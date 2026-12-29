export function embeddingRequest(
	input: string | string[],
	env?: NodeJS.ProcessEnv,
): { url: string; headers: Headers; body: string };
