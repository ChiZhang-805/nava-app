begin;
alter table public.notification_preferences drop constraint notification_preferences_notification_type_check;
alter table public.notification_preferences add constraint notification_preferences_notification_type_check check(notification_type in
 ('sleep','nutrition','mood','focus','weekly_report','fdnb_signal','nutrition_breakfast','nutrition_lunch','nutrition_dinner','exercise','face','intake','record','todo','pet_food','pet_exercise','pet_rest'));

alter table public.push_device_tokens add column if not exists health_agent_enabled boolean not null default false;
create table public.health_agent_delivery_config (id boolean primary key default true check(id), enabled boolean not null default false);
insert into public.health_agent_delivery_config(id,enabled) values(true,false);
alter table public.health_agent_delivery_config enable row level security;
revoke all on public.health_agent_delivery_config from public,anon,authenticated;
grant all on public.health_agent_delivery_config to service_role;

create table public.health_agent_jobs (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('sleep','breakfast','lunch','dinner','exercise','intake','record','todo','pet_food','pet_exercise','pet_rest')), local_date date not null,
  scheduled_at timestamptz not null, state text not null default 'pending' check(state in ('pending','processing','done','skipped','failed')),
  delivery_reserved boolean not null default false, attempts integer not null default 0, lease_until timestamptz,
  worker_token text not null default encode(extensions.gen_random_bytes(32),'hex'),
  updated_at timestamptz not null default now(), unique(user_id,kind,local_date)
);
alter table public.health_agent_jobs enable row level security;
revoke all on public.health_agent_jobs from public,anon,authenticated;
grant all on public.health_agent_jobs to service_role;
create index health_agent_due on public.health_agent_jobs(scheduled_at) where state in ('pending','processing');

create function public.sync_health_agent_plan(p_installation uuid,p_plan jsonb) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare uid uuid:=auth.uid(); item jsonb; slot text; day date; at_time timestamptz;
begin
 if uid is null then raise exception 'not_authenticated'; end if;
 if not coalesce((select enabled from public.health_agent_delivery_config where id),false) then return false; end if;
 if jsonb_typeof(p_plan) is distinct from 'array' or jsonb_array_length(p_plan)>224 then raise exception 'invalid_plan'; end if;
 if not exists(select 1 from public.push_device_tokens where user_id=uid and installation_id=p_installation and provider='apns' and enabled and invalidated_at is null) then return false; end if;
 if not exists(select 1 from public.profiles where id=uid
   and coalesce(health_data_consent,(onboarding_answers->>'healthDataConsent')='true',false)
   and coalesce(ai_personalization_consent,(onboarding_answers->>'aiPersonalizationConsent')='true',false)) then
   update public.push_device_tokens set health_agent_enabled=false where user_id=uid and installation_id=p_installation;
   delete from public.health_agent_jobs where user_id=uid and state='pending';
   return false;
 end if;
 -- No client health text is accepted. Content is recomputed at delivery time.
 delete from public.health_agent_jobs where user_id=uid and state in ('pending','failed') and scheduled_at>now();
 for item in select value from jsonb_array_elements(p_plan) loop
   slot:=item->>'kind'; day:=(item->>'date')::date; at_time:=(item->>'at')::timestamptz;
   if slot not in ('sleep','breakfast','lunch','dinner','exercise','intake','record','todo','pet_food','pet_exercise','pet_rest') or at_time<=now() or at_time>now()+interval '15 days' or abs(day-current_date)>16 then raise exception 'invalid_slot'; end if;
   if not exists(select 1 from public.notification_preferences where user_id=uid and enabled and timing_mode='smart'
     and notification_type=case when slot in ('breakfast','lunch','dinner') then 'nutrition_'||slot else slot end) then continue; end if;
   insert into public.health_agent_jobs(user_id,kind,local_date,scheduled_at) values(uid,slot,day,at_time)
   on conflict(user_id,kind,local_date) do nothing; -- sent/claimed slots never replay
 end loop;
 update public.push_device_tokens set health_agent_enabled=true where user_id=uid and installation_id=p_installation and provider='apns';
 return true;
end $$;
revoke all on function public.sync_health_agent_plan(uuid,jsonb) from public,anon;
grant execute on function public.sync_health_agent_plan(uuid,jsonb) to authenticated;

create function public.dispatch_health_agent_jobs() returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare job public.health_agent_jobs; count_sent integer:=0;
begin
 if not coalesce((select enabled from public.health_agent_delivery_config where id),false) then return 0; end if;
 update public.health_agent_jobs set state='skipped',worker_token=encode(extensions.gen_random_bytes(32),'hex'),updated_at=now()
 where state in ('pending','processing') and (scheduled_at<now()-interval '30 minutes' or (attempts>=3 and lease_until<now()));
 for job in select * from public.health_agent_jobs where scheduled_at<=now() and attempts<3
   and (state='pending' or (state='processing' and lease_until<now()))
   order by scheduled_at limit 10 for update skip locked loop
   update public.health_agent_jobs set state='processing',attempts=attempts+1,lease_until=now()+interval '2 minutes',updated_at=now() where id=job.id;
   perform net.http_post(url:='https://wxteapvwagvhhtrjrbim.supabase.co/functions/v1/health-agent-notify',
     body:=jsonb_build_object('jobId',job.id,'workerToken',job.worker_token),headers:='{"Content-Type":"application/json"}'::jsonb,timeout_milliseconds:=10000);
   count_sent:=count_sent+1;
 end loop;
 delete from public.health_agent_jobs where local_date<current_date-30;
 return count_sent;
end $$;
revoke all on function public.dispatch_health_agent_jobs() from public,anon,authenticated;
-- Serialize each user's budget across concurrent workers; failed retries keep one reservation.
create function public.reserve_health_agent_delivery(p_job uuid,p_token text) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare job public.health_agent_jobs;
begin
 select * into job from public.health_agent_jobs where id=p_job and worker_token=p_token and state='processing' and lease_until>now();
 if not found then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(job.user_id::text,0));
 if job.delivery_reserved then return true; end if;
 if (select count(*) from public.health_agent_jobs where user_id=job.user_id and local_date=job.local_date and delivery_reserved)>=6
 or exists(select 1 from public.health_agent_jobs where user_id=job.user_id and delivery_reserved and updated_at>now()-interval '30 minutes') then return false; end if;
 update public.health_agent_jobs set delivery_reserved=true,updated_at=now() where id=p_job and worker_token=p_token;
 return found;
end $$;
revoke all on function public.reserve_health_agent_delivery(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_health_agent_delivery(uuid,text) to service_role;
select cron.schedule('nava-health-agent','* * * * *','select public.dispatch_health_agent_jobs();');
commit;
