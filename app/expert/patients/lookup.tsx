'use client';
import { useEffect, useState } from 'react';
import { Question } from '../knowledge/workspace';

export default function Lookup() {
  const [cases,setCases] = useState<{id:string;date:string}[]>();
  const [message,setMessage] = useState('Đang tải hồ sơ…');
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/expert/patients',{cache:'no-store', signal:controller.signal}).then(async res => {
      if (!res.ok) throw new Error();
      const {cases} = await res.json();
      if (!controller.signal.aborted) setCases(cases);
    }).catch(() => {
      if (!controller.signal.aborted) setMessage('Không tải được hồ sơ được phân công.');
    });
    return () => controller.abort();
  },[]);
  if (!cases) return <p role="status">{message}</p>;
  return cases.length ? <Question cases={cases} /> : <p>Chưa có hồ sơ được phân công.</p>;
}