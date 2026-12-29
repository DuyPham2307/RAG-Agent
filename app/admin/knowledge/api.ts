export async function knowledgeRequest<T>(
	path = "",
	options?: RequestInit,
): Promise<T> {
	const response = await fetch(`/api/admin/knowledge${path}`, {
		...options,
		cache: "no-store",
	});
	if (!response.ok) {
		switch (response.status) {
			case 401:
			case 403:
				throw new Error(
					"Phiên đăng nhập đã hết hạn hoặc bạn không có quyền truy cập.",
				);
			case 404:
				throw new Error("Không tìm thấy dữ liệu hoặc chức năng chưa khả dụng.");
			case 409:
				throw new Error("Dữ liệu đã thay đổi hoặc bị trùng. Hãy thử tải lại.");
			case 413:
				throw new Error("Tệp vượt quá dung lượng cho phép.");
			case 400:
			case 415:
			case 422:
				throw new Error(
					"Dữ liệu không hợp lệ. Hãy kiểm tra thông tin và định dạng tệp.",
				);
			default:
				throw new Error("Máy chủ không thể xử lý yêu cầu.");
		}
	}
	if (response.status === 204) return undefined as T;
	return response.json() as Promise<T>;
}

export function errorMessage(error: unknown) {
	return error instanceof Error &&
		!(error instanceof TypeError || error instanceof SyntaxError)
		? error.message
		: "Không nhận được phản hồi hợp lệ. Vui lòng thử lại.";
}

export function changeVersionTrash(action: "delete" | "restore", versionId: string) {
	return knowledgeRequest("", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ action, versionId }),
	});
}

export function restorable(trashedAt: string, now = Date.now()) {
	return Date.parse(trashedAt) + 7 * 86400000 > now;
}

export function groupVersions<T extends { document_id: string; version_no: number; trashed_at?: string | null }>(versions: T[], mode: "browse" | "edit" | "review" = "review") {
	const groups = new Map<string, T[]>();
	for (const version of versions) {
		if (mode !== "review" && version.trashed_at) continue;
		const group = groups.get(version.document_id);
		if (group) group.push(version);
		else groups.set(version.document_id, [version]);
	}
	for (const group of groups.values()) {
		group.sort((a, b) => b.version_no - a.version_no);
		if (mode === "browse") group.length = 1;
	}
	return groups;
}

export function versionStatus(status: string) {
	switch (status) {
		case "pending":
			return "Chờ duyệt";
		case "approved":
			return "Đã duyệt";
		case "archived":
		case "withdrawn":
			return "Đã lưu trữ";
		case "rejected":
			return "Đã từ chối";
		default:
			return "Không rõ trạng thái";
	}
}
