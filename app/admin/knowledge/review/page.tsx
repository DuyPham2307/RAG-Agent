import { notFound } from "next/navigation";
import { requireKnowledgeAdmin } from "@/lib/knowledge/admin";
import Library from "../library";
import styles from "../knowledge.module.css";

export default async function Page() {
 if (!(await requireKnowledgeAdmin())) notFound();
 return <main className={styles.page}><h1>Trạng thái & xét duyệt</h1><p>Lọc phiên bản theo trạng thái, xem nội dung và xét duyệt thủ công.</p><Library mode="review" /></main>;
}
