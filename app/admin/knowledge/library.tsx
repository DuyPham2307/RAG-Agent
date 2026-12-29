"use client";

import { useEffect, useState } from "react";
import { changeVersionTrash, errorMessage, groupVersions, knowledgeRequest, restorable, versionStatus } from "./api";
import { useFeedback, ActionDialog } from "../../feedback";
import FieldHelp from "./import/field-help";
import styles from "./knowledge.module.css";

type Document = { id: string; title: string; topic: string };
type Version = {
	topic: string;
	id: string;
	document_id: string;
	version_no: number;
	trashed_at?: string | null;
	title: string;
	status: string;
	created_at: string; reviewed_at?: string; adult_scope?: boolean; quality_ok?: boolean; conflicted?: boolean;
};
type Listing = { documents: Document[]; versions: Version[] };
type Detail = Version & {
    original?: {version_id:string;filename:string} | null;
    hasOriginal?: boolean;
	url: string;
	author: string | null;
	text: string;
	chunks: { id: string }[];
};

export default function Library({ mode = "browse" }: { mode?: "browse" | "edit" | "review" }) {
	const [data, setData] = useState<Listing>();
	const [page, setPage] = useState(0);
 const [status, setStatus] = useState("");
 const [topic, setTopic] = useState("");
	const [selected, setSelected] = useState("");
	const [detail, setDetail] = useState<Detail>();
	const [draft, setDraft] = useState<string>();
	const [revision, reload] = useState(0);
	const [listError, setListError] = useState("");
	const [error, setError] = useState("");
	const {toast,notify}=useFeedback();
 const [dialog,setDialog]=useState<{title:string;message:string;label:string;run:()=>void;danger?:boolean}>();
	const [reviewed, setReviewed] = useState(false);
	const [adultScope, setAdultScope] = useState(false);
	const [qualityOk, setQualityOk] = useState(false);
	const [noConflict, setNoConflict] = useState(false);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		const controller = new AbortController();
		knowledgeRequest<Listing>("", { signal: controller.signal })
			.then((result) => {
				if (!controller.signal.aborted) setData(result);
			})
			.catch((reason) => {
				if (!controller.signal.aborted) setListError(errorMessage(reason));
			});
		return () => controller.abort();
	}, [revision]);

	useEffect(() => {
		if (!selected) return;
		const controller = new AbortController();
		knowledgeRequest<{ version: Detail }>(
			`?version=${encodeURIComponent(selected)}`,
			{ signal: controller.signal },
		)
			.then((result) => {
				if (!controller.signal.aborted) setDetail(result.version);
			})
			.catch((reason) => {
				if (!controller.signal.aborted) setError(errorMessage(reason));
			});
		return () => controller.abort();
	}, [selected, revision]);

	function select(id:string, nextTopic?:string, discard=false) {
  if(draft!==undefined && !discard){
   setDialog({title:'Bỏ chỉnh sửa?',message:'Nội dung chưa lưu sẽ mất.',label:'Bỏ chỉnh sửa',danger:true,run:()=>select(id,nextTopic,true)});return false;
  }
  if(nextTopic!==undefined){setTopic(nextTopic);setPage(0);}
  setDraft(undefined);
		setError("");
		
		if (id !== selected) {
			setDetail(undefined);
			setSelected(id);
			setReviewed(false);
			setAdultScope(false);
			setQualityOk(false);
			setNoConflict(false);
		}
		return true;
	}

	async function changeTrash(version: Version, confirmed = false) {
		if (busy) return;
		const action = version.trashed_at ? "restore" : "delete";
		if (version.trashed_at && !restorable(version.trashed_at)) return;
		if (action === "delete" && !confirmed) {
			setDialog({
				title: "Chuyển phiên bản vào thùng rác?",
				message: `${version.title} · Phiên bản ${version.version_no} có thể được khôi phục trong 7 ngày.`,
				label: "Chuyển vào thùng rác", danger: true,
				run: () => void changeTrash(version, true),
			});
			return;
		}
		setBusy(true);
		try {
			await changeVersionTrash(action, version.id);
			if (version.id === selected) select("");
			setListError("");
			reload(n => n + 1);
			notify(action === "restore" ? "Đã khôi phục phiên bản." : "Đã chuyển phiên bản vào thùng rác.");
		} catch (reason) {
			notify(errorMessage(reason), "error");
		} finally {
			setBusy(false);
		}
	}

	async function mutate(action: "approve" | "edit" | "archive", confirmed=false, fields?:FormData) {
		if (!detail || busy || detail.trashed_at) return;
		if (action === "approve" && (detail.status !== "pending" || !reviewed || !adultScope || !qualityOk || !noConflict)) return;
		if (action === "edit" && (!draft?.trim() || draft === detail.text)) return;
		if (!confirmed && action !== "edit") {
			const [title, message, label] = {
				approve: ["Duyệt phiên bản?", "Bản đã duyệt trước đó sẽ được giữ trong 7 ngày.", "Duyệt"],
				archive: ["Lưu trữ phiên bản?", "Phiên bản sẽ ngừng được tra cứu.", "Lưu trữ"],
			}[action];
			setDialog({ title, message: detail.title + " · " + message, label, run: () => void mutate(action, true, fields) });
			return;
		}
  setBusy(true);
		setError("");
		
		try {
			await knowledgeRequest("", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					action,
					versionId: detail.id,
					...(action === "edit" ? { text: draft } : {}),
					...(action === "approve" ? {
						url: fields?.get("url") || undefined,
						documentId: detail.document_id, reviewed, adultScope, qualityOk, noConflict,
					} : {}),
				}),
			});
			setDraft(undefined);
			setDetail(undefined);
			notify(
				{
					approve: "Đã duyệt phiên bản.",
					edit: "Đã gửi bản chỉnh sửa để duyệt.",
					archive: "Đã lưu trữ phiên bản.",
				}[action],
			);
			setListError("");
			reload((value) => value + 1);
		} catch (reason) {
			setError(errorMessage(reason));
		} finally {
			setBusy(false);
		}
	}

	const groups = groupVersions(data?.versions ?? [], mode);
	const entries = (data?.documents ?? []).flatMap(document => {
		const group = groups.get(document.id) ?? [];
		const latest = group.find(version => !version.trashed_at);
		const versions = mode === "review" ? group.filter(version => matchesStatus(version.status)) : group;
		return versions.length ? [{ id: document.id, title: latest?.title ?? group[0]?.title ?? document.title,
			topic: latest?.topic ?? group[0]?.topic ?? document.topic, versions }] : [];
	});
	const topics = [...new Set(entries.map(document => document.topic).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
	const documents = entries.filter(document => !topic || document.topic === topic);
 function matchesStatus(value: string) { return !status || value === status || (status === "withdrawn" && value === "archived"); }
 const pages = Math.max(1, Math.ceil((documents?.length ?? 0) / 8));
 const currentPage = Math.min(page, pages - 1);
	const archived =
		detail?.status === "archived" || detail?.status === "withdrawn";
	const current = detail?.id === selected ? detail : undefined;

	return (
		<>
			<div className={styles.workspace}><section className={styles.card} aria-labelledby="knowledge-list">
				<h2 id="knowledge-list">Tài liệu và phiên bản</h2>
				{listError && (
					<>
						<p role="alert" className={styles.error}>
							{listError}
						</p>
						<button
							disabled={busy}
							onClick={() => {
								setListError("");
								reload((value) => value + 1);
							}}
						>
							Tải lại
						</button>
					</>
				)}
				{!data && !listError && <p role="status">Đang tải tài liệu…</p>}
				{data && documents && (
					<>
						<div className={styles.filterField}>
 <div><label htmlFor="topic-filter">Chủ đề</label><FieldHelp text="Lọc tài liệu theo chủ đề của bản mới nhất."/></div>
							<select id="topic-filter"
								value={topic}
								disabled={busy}
								onChange={(event) => {
									select("",event.target.value);
								}}
							>
								<option value="">Tất cả chủ đề</option>
								{topics.map((value) => (
									<option key={value}>{value}</option>
								))}
							</select>
 </div>
						{mode === "review" && <p>Có thể khôi phục phiên bản trong 7 ngày kể từ khi xóa.</p>}
        {documents.length === 0 && <p>Không có tài liệu.</p>}
						{mode === "review" && <div className={styles.filterField}><div><label htmlFor="status-filter">Trạng thái</label><FieldHelp text="Chờ duyệt chưa dùng trong chat. Đã lưu trữ không còn được tra cứu."/></div><select id="status-filter" value={status} disabled={busy} onChange={event => {setStatus(event.target.value);setPage(0);select("");}}>
 <option value="">Tất cả trạng thái</option><option value="pending">Chờ duyệt</option><option value="approved">Đã duyệt</option><option value="withdrawn">Đã lưu trữ</option></select></div>}
 {documents.slice(currentPage * 8, (currentPage + 1) * 8).map((document) => {
							const children = <>
								<p>{document.topic}</p>
								<ul>
									{document.versions.map((version) => (
												<li key={version.id}>
													<button
														disabled={busy || !!version.trashed_at}
														aria-pressed={selected === version.id}
														onClick={() => {
															if (
																select(version.id) &&
																version.id === selected &&
																!detail
															)
																reload((value) => value + 1);
														}}
													>
														<span className={styles.badge} data-state={version.status}>{version.trashed_at ? "Đã xóa" : versionStatus(version.status)}</span> Phiên bản {version.version_no} · {version.title}<br/>
														<time dateTime={version.created_at}>
															{new Date(version.created_at).toLocaleString(
																"vi-VN",
															)}
														</time>
													</button>
													{mode === "review" && <button type="button" className={version.trashed_at ? undefined : styles.danger}
														disabled={busy || (!!version.trashed_at && !restorable(version.trashed_at))}
														onClick={() => void changeTrash(version)}>
														{version.trashed_at ? "Khôi phục" : "Chuyển vào thùng rác"}
													</button>}
													</li>
													))}
									</ul>
							</>;
							return mode === "review" ? (
							<details key={document.id}><summary>{document.title}</summary>{children}</details>
							) : <div key={document.id}><h3>{document.title}</h3>{children}</div>;
						})}
 {pages > 1 && <nav className={styles.actions} aria-label="Phân trang tài liệu"><button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Trang trước</button><span>{currentPage + 1} / {pages}</span><button disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Trang sau</button></nav>}
 </>
				)}
			</section>
			{toast}
   {dialog && <ActionDialog {...dialog} dismiss={()=>setDialog(undefined)} submit={()=>{setDialog(undefined);dialog.run()}}><p>{dialog.message}</p></ActionDialog>}
   {!selected && <section className={styles.card}><h2>Chi tiết phiên bản</h2><p>Chọn một phiên bản để đọc nội dung và kiểm tra trạng thái duyệt.</p></section>}
			{selected && (
				<section className={styles.card} aria-labelledby="knowledge-detail">
					<h2 id="knowledge-detail">Chi tiết phiên bản</h2>
					{error && (
						<p role="alert" className={styles.error}>
							{error}
						</p>
					)}
					{!current && !error && <p role="status">Đang tải nội dung…</p>}
					{current && (
						<>
							<h3>{current.title}</h3>
							<dl>
								<dt>Trạng thái</dt>
								<dd>{versionStatus(current.status)}</dd>
								<dt>Chủ đề</dt>
								<dd>{current.topic || "—"}</dd>
								<dt>Nguồn</dt>
								<dd>{current.url || (current.hasOriginal ? "Tệp nội bộ" : "—")}</dd>
								{current.original && <><dt>Tệp gốc</dt><dd><a href={`/api/admin/knowledge?download=${current.original.version_id}`} download>{current.original.filename} · Tải xuống</a></dd></>}
                                <dt>Tác giả</dt>
								<dd>{current.author || "—"}</dd>
								<dt>Số đoạn</dt>
								<dd>{current.chunks.length}</dd>
							</dl>
							{draft !== undefined ? (
								<form
									onSubmit={(event) => {
										event.preventDefault();
										void mutate("edit");
									}}
								>
									<label>
										Nội dung bản mới
										<textarea
											required
											disabled={busy}
											value={draft}
											onChange={(event) => setDraft(event.target.value)}
										/>
									</label>
									<div className={styles.actions}>
										<button
											type="submit"
											disabled={busy || !draft.trim() || draft === current.text}
										>
											Gửi bản mới vào hàng chờ
										</button>
										<button
											type="button"
											disabled={busy}
											onClick={() => select(selected)}
										>
											Hủy chỉnh sửa
										</button>
									</div>
								</form>
							) : (
								<>
									<h3>Nội dung</h3>
									<pre className={styles.text} tabIndex={0}>
										{current.text}
									</pre>
									{mode === "review" && current.status === "pending" && (
										<form onSubmit={(event) => { event.preventDefault(); void mutate("approve",false,new FormData(event.currentTarget)); }}>
											<fieldset disabled={busy}>
												<legend>Xét duyệt thủ công</legend>
              {!current.url && !current.hasOriginal && <label>URL nguồn HTTPS<input name="url" type="url" pattern="https://.*" required /></label>}
												{([
													["Đã đọc nội dung", reviewed, setReviewed],
													["Phù hợp với người trưởng thành", adultScope, setAdultScope],
													["Đạt yêu cầu chất lượng", qualityOk, setQualityOk],
													["Không có xung đột đã biết", noConflict, setNoConflict],
												] as const).map(([label, checked, setChecked]) => (
													<label key={label}>
														<input type="checkbox" required checked={checked} onChange={(event) => setChecked(event.target.checked)} />
														{label}
													</label>
												))}
												<button type="submit" disabled={!reviewed || !adultScope || !qualityOk || !noConflict}>
													Duyệt phiên bản
												</button>
											</fieldset>
										</form>
									)}
									<div className={styles.actions}>
										{mode === "edit" && !archived && <button
											disabled={busy}
											onClick={() => {
												setError("");
												setDraft(current.text);
											}}
										>
											Tạo bản chỉnh sửa
										</button>}
										{mode === "review" && !archived && (
											<button
												disabled={busy}
												onClick={() => void mutate("archive")}
											>
												Lưu trữ phiên bản
											</button>
										)}
									</div>
								</>
							)}
							{busy && <p role="status">Đang xử lý…</p>}
						</>
					)}
				</section>
			)}
  </div>
		</>
	);
}