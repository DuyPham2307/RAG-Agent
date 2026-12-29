export function generationReady(env?: NodeJS.ProcessEnv): boolean;
export function generationRequest(
	input: { instructions: string; input: string; schema: object },
	env?: NodeJS.ProcessEnv,
): { url: string; headers: Record<string, string>; body: string };
