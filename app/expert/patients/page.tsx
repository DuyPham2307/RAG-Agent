import { notFound } from 'next/navigation';
import { requireExpert } from '@/lib/expert/access';
import Lookup from './lookup';
import styles from '../knowledge/workspace.module.css';

export default async function Page() {
  if (!(await requireExpert())) notFound();
  return <main className={styles.workspace}><h1>Tra cứu hồ sơ được phân công</h1><Lookup /></main>;
}