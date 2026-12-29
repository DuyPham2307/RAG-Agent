"use client";

import { useEffect, useState, type FormEvent } from "react";
import { errorMessage, knowledgeRequest, versionStatus } from "../api";
import { useFeedback } from "../../../feedback";
import FieldHelp from "./field-help";
import styles from "../knowledge.module.css";

type Preview = {
	text: string;
	chunks: { body: string; section: string | null }[];
	previewToken: string;
};
type Result = { status: string; versionId: string };

export default function ImportForm() {
	const {toast,notify}=useFeedback();
 const [review, setReview] = useState<{
		preview: Preview;
		fields: FormData;
	}>();
	const [result, setResult] = useState<Result>();
	const [topics,setTopics] = useState(["Căng thẳng", "Giấc ngủ", "Học tập", "Sức khỏe tinh thần", "Mối quan hệ"]);
    useEffect(()=>{
        const controller=new AbortController();
        knowledgeRequest<{topics:string[]}>("",{signal:controller.signal}).then(({topics})=>{
            if (!controller.signal.aborted) setTopics(current=>[...new Set([...current,...topics])].sort((a,b)=>a.localeCompare(b,"vi")));
        }).catch(()=>{});
        return ()=>controller.abort();
    },[]);
    const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function preview(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy || review || result) return;
		const fields = new FormData(event.currentTarget);
		const file = fields.get("file");
		if (
			!(file instanceof File) ||
			!file.size ||
			!/\.(pdf|docx)$/i.test(file.name)
		) {
			setError("Chọn tệp PDF có lớp văn bản hoặc tệp DOCX.");
			return;
		}
		if (file.size > 10 * 1024 * 1024) {
			setError("Tệp vượt quá giới hạn 10 MiB.");
			return;
		}
		setBusy(true);
		setError("");
		try {
			const preview = await knowledgeRequest<Preview>("/import", {
				method: "POST",
				body: fields,
			});
			if (
				!preview?.previewToken ||
				typeof preview.text !== "string" ||
				!Array.isArray(preview.chunks)
			) {
				throw new Error("Máy chủ không trả về bản xem trước hợp lệ.");
			}
			setReview({ preview, fields });
		} catch (reason) {
			setError(errorMessage(reason));
		} finally {
			setBusy(false);
		}
	}

	async function submit() {
		if (!review || busy || result) return;
		setBusy(true);
		setError("");
		try {
			review.fields.set("previewToken", review.preview.previewToken);
			const result = await knowledgeRequest<Result>("/import", {
				method: "POST",
				body: review.fields,
			});
			if (!result?.versionId || typeof result.status !== "string")
				throw new Error(
					"Không xác nhận được kết quả. Hãy kiểm tra thư viện trước khi gửi lại.",
				);
			setResult(result); notify("Đã nhận tài liệu · " + versionStatus(result.status));
			setReview(undefined);
		} catch (reason) {
			setError(errorMessage(reason));
		} finally {
			setBusy(false);
		}
	}

	return (
		<>{toast}
   <ol className={styles.steps}>{['Chọn tệp','Xem trước','Kết quả'].map((name,i)=><li key={name} aria-current={i===(result?2:review?1:0)?'step':undefined}>{i+1}. {name}</li>)}</ol>
   <form className={styles.card} onSubmit={preview} hidden={!!result || !!review}>
				<fieldset disabled={busy || !!review || !!result}>
					<div><label htmlFor="upload">Tệp PDF hoặc DOCX *</label><FieldHelp text="Chỉ tải tài liệu bạn có quyền xử lý và gửi cho dịch vụ tạo embedding."/>
						<input
							type="file" id="upload"
							name="file"
							required
							aria-describedby="knowledge-file-help"
							accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
						/>
					</div>
					<p id="knowledge-file-help">
						Tối đa 10 MiB. PDF phải có lớp văn bản; không hỗ trợ nhận dạng chữ
						từ bản quét.
					</p>
                    <div className={styles.fields}>
                        <div><label htmlFor="import-title">Tiêu đề *</label><FieldHelp text="Tên hiển thị trong thư viện và trích dẫn."/><input id="import-title" name="title" maxLength={512} required /></div>
                        <div><label htmlFor="import-topic">Chủ đề *</label><FieldHelp text="Chọn gợi ý hoặc nhập tên mới. Chủ đề mới xuất hiện trong thư viện sau khi gửi."/><input id="import-topic" name="topic" list="topic-options" maxLength={256} required /><datalist id="topic-options">{topics.map(topic=><option key={topic} value={topic}/>)}</datalist></div>
                    </div>
                    <p>Có thể bổ sung URL khi xét duyệt.</p><details><summary>Thông tin nguồn (tùy chọn)</summary><div className={styles.fields}>
                        <div><label htmlFor="import-url">URL nguồn</label><FieldHelp text="Đường dẫn HTTPS để người đọc đối chiếu. Có thể bổ sung khi duyệt."/><input id="import-url" type="url" name="url" maxLength={2048} /></div>
                        <div><label htmlFor="import-author">Tác giả hoặc tổ chức</label><FieldHelp text="Tên người hoặc đơn vị công bố tài liệu."/><input id="import-author" name="author" maxLength={512} /></div>
                    </div></details>
					<div className={styles.actions}>
						<button type="submit">Tạo bản xem trước</button>
					</div>
				</fieldset>
			</form>
			{error && (
				<p role="alert" className={styles.error}>
					{error}
				</p>
			)}
			{busy && (
				<p role="status">
					{review ? "Đang gửi để duyệt…" : "Đang trích xuất văn bản…"}
				</p>
			)}
			{review && (
				<section className={styles.card} aria-labelledby="knowledge-preview">
					<h2 id="knowledge-preview">Bản xem trước</h2>
					<details open>
						<summary>Văn bản đã trích xuất</summary>
						<pre className={styles.text} tabIndex={0}>
							{review.preview.text}
						</pre>
					</details>
					<h3>{review.preview.chunks.length} đoạn trích</h3>
					<ol className={styles.chunks}>
						{review.preview.chunks.map((chunk, index) => (
							<li key={index}>
								<details>
									<summary>
										Đoạn {index + 1}
										{chunk.section && ` · ${chunk.section}`}
									</summary>
									<pre className={styles.text} tabIndex={0}>
										{chunk.body}
									</pre>
								</details>
							</li>
						))}
					</ol>
					<form
						className={styles.actions}
						onSubmit={(event) => {
							event.preventDefault();
							void submit();
						}}
					>
						<button type="submit" disabled={busy}>
							Xác nhận gửi để duyệt
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								setReview(undefined);
								setError("");
							}}
						>
							Quay lại chỉnh sửa
						</button>
					</form>
				</section>
			)}
			{result && (
				<p role="status">
					Đã gửi tài liệu. {versionStatus(result.status)}. Mã phiên bản:{" "}
					{result.versionId} <a href="/admin/knowledge/review">Xem trạng thái xét duyệt →</a>
				</p>
			)}
		</>
	);
}
