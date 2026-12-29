import Link from "next/link";
import { notFound } from "next/navigation";
import { requireKnowledgeAdmin } from "@/lib/knowledge/admin";
import ImportForm from "./form";
import styles from "../knowledge.module.css";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
	if (!(await requireKnowledgeAdmin())) notFound();
	return (
		<main className={styles.page}>
			<Link href="/admin/knowledge">← Thư viện tri thức</Link>
			<h1>Nhập tài liệu</h1>
			<p>Kiểm tra văn bản và các đoạn trích trước khi gửi để duyệt.</p>
			<ImportForm />
		</main>
	);
}
