import type { ReactNode } from 'react';

export default function ExpertLayout({ children }: { children: ReactNode }) {
  return <>
    <header className="admin-bar">
      <a className="brand" href="/expert/knowledge">an yên<span>.</span></a>
      <span>Không gian chuyên gia</span>
      <form action="/auth/logout" method="post"><button type="submit">Đăng xuất</button></form>
    </header>
    <nav className="knowledge-nav" aria-label="Tra cứu chuyên gia">
      <a href="/expert/knowledge">Tri thức tâm lý</a>
      <a href="/expert/patients">Hồ sơ được phân công</a>
    </nav>
    {children}
  </>;
}
