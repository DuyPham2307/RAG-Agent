import Link from "next/link";
import { notFound } from "next/navigation";
import { requireKnowledgeAdmin } from "@/lib/knowledge/admin";
import Library from "./library";
import styles from "./knowledge.module.css";

export const dynamic = "force-dynamic";

export default async function KnowledgePage() {
	if (!(await requireKnowledgeAdmin())) notFound();
	return (
		<main className={styles.page}>
			<Link href="/">An Yên</Link>
			<h1>Thư viện tri thức</h1>
			<p>Tra cứu phiên bản mới nhất của mỗi tài liệu ngoài thùng rác.</p>
			<Link className="button" href="/admin/knowledge/import">
				Nhập tài liệu
			</Link>
			<Library />
		</main>
	);
}
