import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireKnowledgeAdmin } from '@/lib/knowledge/admin';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  if (!(await requireKnowledgeAdmin())) notFound();
  return <>
    <header className="admin-bar">
      <a className="brand" href="/admin/knowledge">an yên<span>.</span></a>
      <span>Quản trị</span>
      <form action="/auth/logout" method="post"><button type="submit">Đăng xuất</button></form>
    </header>
    <nav className="knowledge-nav" aria-label="Quản lý tri thức">
      <a href="/admin/knowledge">Thư viện</a><a href="/admin/knowledge/import">Nhập tài liệu</a>
      <a href="/admin/knowledge/edit">Chỉnh sửa</a><a href="/admin/knowledge/review">Trạng thái &amp; xét duyệt</a>
      <a href="/admin/experts">Chuyên gia</a><a href="/admin/patients">Hồ sơ bệnh nhân</a>
    </nav>
    {children}
  </>;
}