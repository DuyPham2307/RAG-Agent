import type { User } from '@supabase/supabase-js';
import { getAdminClient, getClient } from '@/lib/supabase/server';

function googleEmail(user: User) {
  const email = user.email?.trim().toLowerCase();
  if (!email || !user.id || user.is_anonymous || !user.email_confirmed_at) return null;
  return user.identities?.some(({ provider, identity_data }) =>
    provider === 'google' && identity_data?.email_verified === true &&
    identity_data.email?.toLowerCase() === email
  ) ? email : null;
}

async function authorized(user: User, claim: boolean) {
  const email = googleEmail(user);
  if (!email) return false;
  const db = getAdminClient();
  if (claim) {
    // Bind once; a concurrent login cannot replace a previous owner.
    const { error } = await db.from('experts').update({ user_id: user.id })
      .eq('email', email).eq('active', true).is('user_id', null).select('user_id').maybeSingle();
    if (error) throw error;
  }
  const { data, error } = await db.from('experts').select('user_id')
    .eq('email', email).eq('active', true).eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  return data?.user_id === user.id;
}

export function claimExpert(user: User) {
  return authorized(user, true);
}

export async function requireExpert(): Promise<User | null> {
  try {
    const client = await getClient();
    const { data: { user }, error } = await client.auth.getUser();
    return !error && user && await authorized(user, false) ? user : null;
  } catch {
    return null;
  }
}
