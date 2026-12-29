"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function useFeedback() {
	const [notice, setNotice] = useState<{ text: string; kind: "success" | "error" }>();
	useEffect(() => {
		if (notice?.kind !== "success") return;
		const timer = setTimeout(() => setNotice(undefined), 5500);
		return () => clearTimeout(timer);
	}, [notice]);
	return {
		notify: (text: string, kind: "success" | "error" = "success") => setNotice({ text, kind }),
		toast: <div className="feedback-stack">
			<div role="status">{notice?.kind === "success" && <span className="feedback-toast" data-kind="success">{notice.text}</span>}</div>
			<div role="alert">{notice?.kind === "error" && <span className="feedback-toast" data-kind="error">{notice.text}</span>}</div>
			{notice && <button type="button" className="feedback-close" aria-label="Đóng thông báo" onClick={() => setNotice(undefined)}>×</button>}
		</div>,
	};
}

export function ActionDialog({ title, label, danger, children, dismiss, submit }: {
	title: string; label: string; danger?: boolean; children: ReactNode; dismiss: () => void; submit: (data: FormData) => void;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const id = useId();
	useEffect(() => {
		const dialog = ref.current!;
		dialog.showModal();
		return () => dialog.close();
	}, []);
	return <dialog ref={ref} className="feedback-dialog" aria-labelledby={id} onCancel={(event) => { event.preventDefault(); dismiss(); }}>
		<form onSubmit={(event) => { event.preventDefault(); submit(new FormData(event.currentTarget)); }}>
			<h2 id={id}>{title}</h2>
			{children}
			<div className="feedback-actions">
				<button type="button" autoFocus onClick={dismiss}>Hủy</button>
				<button type="submit" data-danger={danger}>{label}</button>
			</div>
		</form>
	</dialog>;
}
