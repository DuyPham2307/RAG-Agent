import { notFound } from 'next/navigation';
import { requireKnowledgeAdmin } from '@/lib/knowledge/admin';
import { getAdminClient } from '@/lib/supabase/server';
import shared from '../knowledge/knowledge.module.css';
import styles from './experts.module.css';

export default async function ExpertsPage() {
  if (!(await requireKnowledgeAdmin())) notFound();
  const { data, error } = await getAdminClient().from('experts')
    .select('email,user_id,active').order('email');
  return <main className={shared.page}>
    <h1>Danh sách chuyên gia</h1>
    <form className={`${shared.card} ${styles.addForm}`} method="post" action="/api/admin/experts">
      <label htmlFor="email">Email Google</label>
      <input id="email" name="email" type="email" required maxLength={254} />
      <button type="submit">Thêm chuyên gia</button>
    </form>
    {error ? <p role="alert">Không tải được danh sách chuyên gia.</p>
      : !data?.length ? <p>Chưa có chuyên gia.</p>
      : <ul className={styles.expertList}>{data.map((row) => <li className={styles.expertCard} key={row.email}>
        <span className={styles.expertEmail}>{row.email}</span>
        <span className={`${styles.expertStatus} ${row.user_id ? styles.linked : styles.unlinked}`}>
          {row.user_id ? 'Đã liên kết' : 'Chưa liên kết'}
        </span>
        <form aria-label={row.email} method="post" action="/api/admin/experts">
          <input type="hidden" name="email" value={row.email} />
          <button className={styles.expertAction} name="action" value={row.active ? 'disable' : 'enable'}>
            {row.active ? 'Thu hồi quyền' : 'Cấp lại quyền'}
          </button>
        </form>
      </li>)}</ul>}
  </main>;
}
