-- Opt-in, run only on the intended Supabase project after reviewing retention.
-- Requires Supabase Cron (pg_cron) and migrations 012–013.
select cron.schedule(
  'an-yen-retention-daily',
  '0 20 * * *',
  $job$select public.purge_patient_retention(); select public.purge_knowledge_retention();$job$
);
