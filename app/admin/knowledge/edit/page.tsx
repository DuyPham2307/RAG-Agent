import { notFound } from "next/navigation";
import { requireKnowledgeAdmin } from "@/lib/knowledge/admin";
import Library from "../library";
import styles from "../knowledge.module.css";

export default async function Page() {
 if (!(await requireKnowledgeAdmin())) notFound();
 return <main className={styles.page}><h1>Chỉnh sửa tài liệu</h1><p>Chọn phiên bản làm gốc. Khi gửi, hệ thống tạo bản chờ duyệt mới; không sửa trực tiếp bản cũ.</p><Library mode="edit" /></main>;
}
