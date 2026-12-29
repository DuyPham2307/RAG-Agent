import {
	adminRequest,
	ApiError,
	boundedBody,
	json,
	metadata,
	preparedChunks,
	sourceUrl,
	stage,
	uuid,
} from "@/lib/knowledge/api";
import { getAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export function GET(req: Request) {
	return adminRequest(req, async () => {
		const db = getAdminClient();
		const params = new URL(req.url).searchParams;
		const versionId = params.get("version");
        const download = params.get("download");
        if (download !== null) {
            if (params.getAll("download").length !== 1 || !uuid.test(download)) throw new ApiError(400,"Invalid original.");
            const {data,error}=await db.from("knowledge_originals").select("filename,bytes").eq("version_id",download).maybeSingle();
            if (error) throw new ApiError(502,"Could not load original.");
            if (!data) throw new ApiError(404,"Original not found.");
            if (typeof data.bytes !== "string" || !data.bytes.startsWith("\\x") || data.bytes.length < 4 ||
                data.bytes.length > 2 + 2 * 10 * 1024 * 1024 || data.bytes.length % 2 !== 0 || /[^0-9a-f]/i.test(data.bytes.slice(2)))
                throw new ApiError(502,"Invalid original data.");
            const filename = encodeURIComponent(String(data.filename).toWellFormed()).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16));
            return new Response(new Uint8Array(Buffer.from(data.bytes.slice(2),"hex")),{headers:{
                "Content-Length": String((data.bytes.length - 2) / 2),
                "Content-Type":"application/octet-stream", "Content-Disposition":`attachment; filename*=UTF-8''${filename}`,
                "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff",
            }});
        }
		if (params.getAll("version").length > 1)
			throw new ApiError(400, "Invalid version.");
		if (versionId !== null) {
			if (!uuid.test(versionId)) throw new ApiError(400, "Invalid version.");
			const { data, error } = await db
				.from("document_versions")
				.select(
					"id,document_id,version_no,title,author,topic,source_text,status,trashed_at,created_at,documents!inner(url),chunks(id,ordinal,start_offset,end_offset,section,body)",
				)
				.eq("id", versionId)
				.maybeSingle();
			if (error) throw new ApiError(502, "Could not load version.");
			if (!data) throw new ApiError(404, "Version not found.");
			const { documents, chunks, source_text, ...version } = data;
            const original = await db.from("knowledge_originals").select("version_id,filename").eq("version_id",versionId).maybeSingle();
            if (original.error) throw new ApiError(502,"Could not load original metadata.");
            const source = original.data ? {data:[original.data],error:null} : await db.from("knowledge_originals").select("version_id,filename").eq("document_id",data.document_id).limit(2);
            if (source.error) throw new ApiError(502,"Could not load original metadata.");
			const ordered = [...(chunks ?? [])].sort((a, b) => a.ordinal - b.ordinal);
			return json({
				version: {
					...version,
                    original: source.data?.length === 1 ? source.data[0] : null,
                    hasOriginal: !!source.data?.length,
					url: (documents as unknown as { url: string }).url,
					text: source_text ?? ordered.map((chunk) => chunk.body).join("\n\n"),
					chunks: ordered,
				},
			});
		}
		const [documents, versions] = await Promise.all([
			db.from("documents").select("id,url,withdrawn"),
			db
				.from("document_versions")
				.select("id,document_id,version_no,trashed_at,title,topic,status,created_at,reviewed_at,adult_scope,quality_ok,conflicted")
				.order("created_at", { ascending: false }),
		]);
		if (documents.error || versions.error)
			throw new ApiError(502, "Could not load library.");
		const latest = new Map<string, { title: string; topic: string | null }>();
		for (const version of versions.data ?? [])
			if (!latest.has(version.document_id))
				latest.set(version.document_id, version);
		const listed = (documents.data ?? []).map((document) => ({
			...document,
			title: latest.get(document.id)?.title ?? document.url ?? "Tài liệu chưa có phiên bản",
			topic: latest.get(document.id)?.topic ?? "",
		}));
		return json({
			topics: [
				...new Set(listed.map((document) => document.topic).filter(Boolean)),
			].sort(),
			documents: listed,
			versions: versions.data ?? [],
		});
	});
}

export function POST(req: Request) {
	return adminRequest(req, async (actor) => {
		if (
			!/^application\/json(?:\s*;|$)/i.test(
				req.headers.get("content-type") ?? "",
			)
		)
			throw new ApiError(415, "Use JSON.");
		const bounded = await boundedBody(req, 1_024_000);
		const body = await bounded.json().catch(() => {
			throw new ApiError(400, "Invalid JSON.");
		});
		if (!body || typeof body !== "object" || Array.isArray(body))
			throw new ApiError(400, "Invalid request.");
		const { action, versionId, text } = body as Record<string, unknown>;
		if (
			typeof versionId !== "string" ||
			!uuid.test(versionId) ||
			(action !== "approve" && action !== "edit" && action !== "archive" && action !== "delete" && action !== "restore")
		)
			throw new ApiError(400, "Invalid lifecycle action.");
		if (action === "approve") {
			const { documentId, reviewed, adultScope, qualityOk, noConflict, url } = body;
			if (typeof documentId !== "string" || !uuid.test(documentId) ||
				(url !== undefined && typeof url !== "string") ||
				reviewed !== true || adultScope !== true || qualityOk !== true || noConflict !== true)
				throw new ApiError(400, "Invalid review.");
			const source = sourceUrl(url);
			const details = source ? { url: source } : {};

			// The RPC checks document ownership and pending status under lock.
			const { error } = await getAdminClient().rpc("approve_admin_evidence", { payload: { versionId, documentId, actor, reviewed, adultScope, qualityOk, noConflict, ...details }, });
			if (error) throw new ApiError(409, "Could not approve version.");
			return json({ status: "approved" });
		}
		const db = getAdminClient();
		if (action === "edit") {
			if (
				typeof text !== "string" ||
				!text.trim() ||
				text.length > 1_000_000 ||
				text.includes("\0")
			)
				throw new ApiError(400, "Invalid replacement text.");
			const { data, error } = await db
				.from("document_versions")
				.select(
					"document_id,url:documents!inner(url),title,author,topic,status,trashed_at",
				)
				.eq("id", versionId)
				.maybeSingle();
			if (error) throw new ApiError(502, "Could not load source version.");
			if (!data) throw new ApiError(404, "Version not found.");
			const { url, ...details } = data;
			if (details.trashed_at) throw new ApiError(409, "Restore version before editing.");
			if (details.status === "withdrawn")
				throw new ApiError(409, "Archived versions cannot be edited.");
			const canonical = text
				.normalize("NFC")
				.replace(/\r\n?/g, "\n")
				.replace(/[^\S\r\n\v\f\u2028\u2029]+/gu, " ")
				.replace(/^ +| +$/gm, "")
				.trim();
			const source: Record<string, unknown> = {
				...details,
				url: (url as unknown as { url: string }).url,
			};
			if (!source.topic)
				throw new ApiError(
					409,
					"Re-import this legacy source with topic metadata to edit it.",
				);
			return stage(
				actor,
				metadata((key) => source[key]),
				canonical,
				preparedChunks(canonical),
                data.document_id,
			);
		}
		const { error } = await db.rpc("manage_admin_evidence", {
			payload: { action, actor, versionId },
		});
		if (error) throw new ApiError(409, `Could not ${action} version.`);
		const status = { archive: "withdrawn", delete: "trashed", restore: "restored" };
		return json({ status: status[action] });
	});
}