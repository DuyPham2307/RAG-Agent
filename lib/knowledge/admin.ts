import { cache } from 'react';
import { getClient } from '@/lib/supabase/server';

import type { User } from '@supabase/supabase-js';

export function isKnowledgeAdmin(user: User) {
  const allowed = (process.env.KNOWLEDGE_ADMIN_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length || allowed.some(email => !/^[^@\s*]+@[^@\s*]+\.[^@\s*]+$/.test(email))) return null;
  if (!user.id || user.is_anonymous || !user.email_confirmed_at || !user.email) return false;
  return allowed.includes(user.email.trim().toLowerCase());
}

export const requireKnowledgeAdmin = cache(async () => {
  const client = await getClient();
  const { data: { user }, error } = await client.auth.getUser();
  return !error && user && isKnowledgeAdmin(user) ? user : null;
});
