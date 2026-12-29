import { extractDocument } from "@/lib/knowledge/extract";
import { signPreview, verifyPreview } from "@/lib/knowledge/preview.mjs";
import {
	adminRequest,
	ApiError,
	boundedBody,
	json,
	metadata,
	preparedChunks,
	sha,
	stage,
} from "@/lib/knowledge/api";

export const runtime = "nodejs";
const maxFile = 10 * 1024 * 1024;

export function POST(req: Request) {
	return adminRequest(req, async (actor) => {
		if (
			!/^multipart\/form-data\s*;/i.test(req.headers.get("content-type") ?? "")
		)
			throw new ApiError(415, "Use multipart form data.");
		const body = await boundedBody(req, maxFile + 64 * 1024);
		const form = await body.formData().catch(() => {
			throw new ApiError(400, "Invalid multipart form.");
		});
		function field(name: string) {
			if (form.getAll(name).length > 1)
				throw new ApiError(400, "Duplicate form field.");
			return form.get(name);
		}
		const token = field("previewToken");
		// Existing form uses token presence as its explicit confirmation action.
		const action = field("action") ?? (token === null ? "preview" : "submit");
		if (action !== "preview" && action !== "submit")
			throw new ApiError(400, "Invalid import action.");
		if (
			action === "submit" &&
			(typeof token !== "string" || !/^\d{1,15}\.[a-f0-9]{64}$/.test(token))
		)
			throw new ApiError(400, "Confirm a valid preview first.");
		const details = metadata(field);
		const file = field("file");
		if (!(file instanceof File) || !file.size)
			throw new ApiError(400, "Upload a non-empty PDF or DOCX file.");
		if (file.size > maxFile) throw new ApiError(413, "File exceeds 10 MiB.");
		const key = process.env.SUPABASE_SECRET_KEY;
		if (!key?.startsWith("sb_secret_"))
			throw new ApiError(503, "Preview signing is not configured.");
		const text = await extractDocument(file).catch((error) => {
			throw new ApiError(
				422,
				error instanceof Error && error.constructor.name === "DocumentError"
					? error.message
					: "Could not read the PDF or DOCX file.",
			);
		});
		const chunks = preparedChunks(text);
		const payload = JSON.stringify([
			details,
			file.name,
			file.type,
			sha(await file.arrayBuffer()),
			sha(JSON.stringify([text, chunks])),
		]);
		if (action === "preview")
			return json({
				text,
				chunks: chunks.map(({ ordinal, start, end, section, body }) => ({
					ordinal,
					start,
					end,
					section,
					body,
				})),
				previewToken: signPreview(payload, actor, key),
			});
		if (!verifyPreview(token, payload, actor, key))
			throw new ApiError(
				409,
				"Preview expired or changed. Create a new preview.",
			);
		return stage(actor, details, text, chunks, undefined, file);
	});
}
