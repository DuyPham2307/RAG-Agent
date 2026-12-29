import { notFound } from 'next/navigation';
import { requireKnowledgeAdmin } from '@/lib/knowledge/admin';
import Patients from './patients';
import './patients.css';

export default async function Page() {
  if (!(await requireKnowledgeAdmin())) notFound();
  return <main><h1>Quản lý hồ sơ</h1><Patients /></main>;
}
