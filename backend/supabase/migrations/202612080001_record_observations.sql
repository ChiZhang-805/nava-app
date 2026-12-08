-- Optional research measurements and issue-time history. No historical values
-- or synthetic reference labels are imported. Existing records remain readable.

create or replace function public.valid_journal_fields(category text, fields jsonb) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare spec jsonb; required_keys text[]; k text; v jsonb; n numeric; choice text;
  sleep_start timestamp; sleep_end timestamp; in_bed timestamp; out_bed timestamp;
begin
  if fields is null or jsonb_typeof(fields)<>'object' then return false; end if;
  case category
    when 'mood' then spec:='{"mood":60,"reason":60,"notes":32,"intensity":-10,"reasonTags":32,"moodScore":-100,"stressScore":-100,"fatigueScore":-100,"firstContactTime":5,"socialMinutes":-1440}'; required_keys:=array['mood'];
    when 'food' then spec:='{"meal":8,"foods":60,"portion":50,"notes":32,"calories":-15000,"protein":-2000,"carbs":-2000,"fat":-2000,"mealTime":5,"selfAssessment":8,"fiber":-1000,"waterMl":-20000,"caffeineMg":-5000}'; required_keys:=array['foods'];
    when 'focus' then spec:='{"task":60,"durationMinutes":-720,"notes":60,"dayActivityStartTime":5,"screenMinutes":-1440}'; required_keys:=array['task','durationMinutes'];
    when 'sport' then spec:='{"activity":40,"durationMinutes":-1440,"notes":60,"intensity":8,"recovery":8,"startTime":5,"endTime":5,"steps":-200000,"sedentaryMinutes":-1440,"restingHrBpm":-300,"hrvSdnnMs":-1000,"wearHours":-24}'; required_keys:=array['activity','durationMinutes'];
    when 'sleep' then spec:='{"bedtime":5,"wakeTime":5,"quality":60,"notes":32,"hours":-24,"recordDate":10,"bedDate":10,"wakeDate":10,"startedAt":40,"endedAt":40,"inBedTime":5,"inBedDate":10,"outOfBedTime":5,"outOfBedDate":10,"sleepLatencyMinutes":-1440,"wasoMinutes":-1440,"napMinutes":-1440}'; required_keys:=array['bedtime','wakeTime'];
    when 'face' then spec:='{"feeling":40,"eyeArea":50,"skinAppearance":60,"notes":32,"captureMode":8}'; required_keys:=array['feeling'];
    else return false;
  end case;
  foreach k in array required_keys loop
    if fields->>k is null or btrim(fields->>k)='' then return false; end if;
  end loop;
  for k,v in select * from jsonb_each(fields) loop
    if not spec ? k then return false; end if;
    if v='null'::jsonb then continue; end if;
    n:=(spec->>k)::numeric;
    if n<0 then
      if jsonb_typeof(v)<>'number' or (v::text)::numeric<0 or (v::text)::numeric > -n then return false; end if;
      if k='durationMinutes' and (v::text)::numeric<=0 then return false; end if;
      if category='mood' and k='intensity' and (v::text)::numeric<1 then return false; end if;
      if k='steps' and trunc((v::text)::numeric)<>(v::text)::numeric then return false; end if;
      if k='restingHrBpm' and ((v::text)::numeric<1 or trunc((v::text)::numeric)<>(v::text)::numeric) then return false; end if;
    elsif jsonb_typeof(v)<>'string' or length(fields->>k)>n then return false; end if;
    if k in ('mealTime','startTime','endTime','bedtime','wakeTime','inBedTime','outOfBedTime','firstContactTime','dayActivityStartTime')
       and coalesce(fields->>k,'')<>'' and (fields->>k) !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return false; end if;
    if k in ('recordDate','bedDate','wakeDate','inBedDate','outOfBedDate') and coalesce(fields->>k,'')<>'' then
      if fields->>k !~ '^\d{4}-\d{2}-\d{2}$' or (fields->>k)::date::text<>fields->>k then return false; end if;
    end if;
    if k in ('startedAt','endedAt') and coalesce(fields->>k,'')<>'' then perform (fields->>k)::timestamptz; end if;
  end loop;
  if category='food' then
    if coalesce(fields->>'meal','')<>'' and fields->>'meal' not in ('早餐','午餐','晚餐','加餐') then return false; end if;
    if coalesce(fields->>'selfAssessment','')<>'' and fields->>'selfAssessment' not in ('吃得健康','一般','不太均衡') then return false; end if;
  elsif category='sport' then
    if coalesce(fields->>'intensity','')<>'' and fields->>'intensity' not in ('轻松','适中','较吃力') then return false; end if;
    if coalesce(fields->>'recovery','')<>'' and fields->>'recovery' not in ('精神不错','有点累','需要休息') then return false; end if;
  elsif category='face' then
    if coalesce(fields->>'captureMode','')<>'' and fields->>'captureMode' not in ('素颜','带妆') then return false; end if;
  elsif category='mood' and coalesce(fields->>'reasonTags','')<>'' then
    foreach choice in array string_to_array(fields->>'reasonTags','、') loop
      if choice not in ('学习','工作','社交','家庭','身体','其他') then return false; end if;
    end loop;
  end if;
  if category='sleep' and nullif(fields->>'bedDate','') is not null and nullif(fields->>'wakeDate','') is not null then
    sleep_start:=((fields->>'bedDate')||'T'||(fields->>'bedtime'))::timestamp;
    sleep_end:=((fields->>'wakeDate')||'T'||(fields->>'wakeTime'))::timestamp;
    if sleep_end<=sleep_start or sleep_end-sleep_start>interval '24 hours' then return false; end if;
    if nullif(fields->>'inBedTime','') is not null and nullif(fields->>'inBedDate','') is not null then
      in_bed:=((fields->>'inBedDate')||'T'||(fields->>'inBedTime'))::timestamp;
      if in_bed>sleep_start or sleep_start-in_bed>interval '24 hours' then return false; end if;
    end if;
    if nullif(fields->>'outOfBedTime','') is not null and nullif(fields->>'outOfBedDate','') is not null then
      out_bed:=((fields->>'outOfBedDate')||'T'||(fields->>'outOfBedTime'))::timestamp;
      if out_bed<sleep_end or out_bed-sleep_end>interval '24 hours' then return false; end if;
    end if;
    if fields->>'wasoMinutes' is not null and (fields->>'wasoMinutes')::numeric>extract(epoch from sleep_end-sleep_start)/60 then return false; end if;
  end if;
  return true;
exception when others then return false;
end $$;

-- Canonical server-normalized timing. A whole form containing a daily total is
-- conservatively unavailable to morning snapshots, even if another field is a
-- morning observation. Device precision is retained; manual values are not
-- silently rounded. A missing legacy observation is unknown, not created_at.
create function public.normalize_record_observation(p_observation jsonb,p_date date,p_daily boolean default false)
returns jsonb language plpgsql stable set search_path=public,pg_temp as $$
declare o jsonb:=coalesce(nullif(p_observation,'null'::jsonb),'{}'::jsonb); k text;
  zone text; coverage text; provenance text; observed timestamptz; period_start timestamptz; period_end timestamptz; day_end timestamptz; step numeric;
begin
  if jsonb_typeof(o)<>'object' or octet_length(o::text)>3000 then raise exception 'Invalid observation'; end if;
  if o='{}'::jsonb then return o; end if;
  for k in select jsonb_object_keys(o) loop
    if k not in ('observedAt','periodStartAt','periodEndAt','timeZone','timeStepMin','coverage','provenance') then raise exception 'Invalid observation field'; end if;
  end loop;
  zone:=o->>'timeZone'; coverage:=o->>'coverage'; provenance:=o->>'provenance';
  if zone is null or length(zone)>100 or not exists(select 1 from pg_timezone_names where name=zone)
     or coverage is null or coverage not in ('event','interval','day')
     or provenance is null or provenance not in ('manual','estimated','device','imported','clinical_record') then raise exception 'Invalid observation metadata'; end if;
  foreach k in array array['observedAt','periodStartAt','periodEndAt'] loop
    if o->>k is not null and (jsonb_typeof(o->k)<>'string' or o->>k !~ '(Z|[+-][0-9]{2}:[0-9]{2})$') then raise exception 'Observation requires timezone-aware timestamps'; end if;
  end loop;
  observed:=(o->>'observedAt')::timestamptz; period_start:=(o->>'periodStartAt')::timestamptz; period_end:=(o->>'periodEndAt')::timestamptz;
  if (observed is not null and not isfinite(observed)) or (period_start is not null and not isfinite(period_start))
     or (period_end is not null and not isfinite(period_end)) or period_start>period_end
     or observed<period_start or observed>period_end then raise exception 'Invalid observation period'; end if;
  if o->'timeStepMin' is not null and o->'timeStepMin'<>'null'::jsonb then
    if jsonb_typeof(o->'timeStepMin')<>'number' then raise exception 'Invalid time precision'; end if;
    step:=(o->>'timeStepMin')::numeric;
    if step not in (1,5,10,15,30) or provenance in ('device','clinical_record') then raise exception 'Invalid time precision'; end if;
  end if;
  if p_daily or coverage='day' then
    day_end:=((p_date+1)::timestamp at time zone zone);
    period_start:=least(period_start,p_date::timestamp at time zone zone);
    period_end:=greatest(period_end,day_end); coverage:='day';
  end if;
  return jsonb_build_object('observedAt',observed,'periodStartAt',period_start,'periodEndAt',period_end,
    'timeZone',zone,'timeStepMin',step,'coverage',coverage,'provenance',provenance);
end $$;
revoke all on function public.normalize_record_observation(jsonb,date,boolean) from public,anon,authenticated;

create function public.journal_has_daily_total(p_fields jsonb) returns boolean
language sql immutable set search_path=public,pg_temp as $$
  select exists(select 1 from jsonb_each(p_fields) e where e.key in
    ('screenMinutes','socialMinutes','sedentaryMinutes','napMinutes','wearHours','steps') and e.value<>'null'::jsonb);
$$;
revoke all on function public.journal_has_daily_total(jsonb) from public,anon,authenticated;

-- Timer intervals are recorded facts, unlike planned durationMinutes/plannedMs.
-- Expand the form's occurrence envelope; never infer a timer end from a plan.
create function public.normalize_journal_observation(p_observation jsonb,p_date date,p_fields jsonb,p_focus jsonb)
returns jsonb language plpgsql stable set search_path=public,pg_temp as $$
declare o jsonb; k text; started timestamptz; ended timestamptz;
begin
  o:=public.normalize_record_observation(p_observation,p_date,public.journal_has_daily_total(p_fields));
  if p_focus is null or p_focus='null'::jsonb then return o; end if;
  if jsonb_typeof(p_focus)<>'object' then raise exception 'Invalid focus metadata'; end if;
  foreach k in array array['startedAt','endedAt'] loop
    if p_focus->>k is not null and (jsonb_typeof(p_focus->k)<>'string' or p_focus->>k !~ '(Z|[+-][0-9]{2}:[0-9]{2})$') then
      raise exception 'Focus requires timezone-aware timestamps'; end if;
  end loop;
  started:=(p_focus->>'startedAt')::timestamptz; ended:=(p_focus->>'endedAt')::timestamptz;
  if (started is not null and not isfinite(started)) or (ended is not null and not isfinite(ended)) or started>ended then
    raise exception 'Invalid focus interval'; end if;
  if o='{}'::jsonb then return o; end if;
  if started is not null then
    o:=o||jsonb_build_object('periodStartAt',least((o->>'periodStartAt')::timestamptz,started));
    if ended is null then return o||'{"periodEndAt":null}'::jsonb; end if;
  end if;
  if ended is not null then
    o:=o||jsonb_build_object('periodEndAt',greatest((o->>'periodEndAt')::timestamptz,ended),
      'coverage',case when o->>'coverage'='day' then 'day' else 'interval' end);
  end if;
  return o;
end $$;
revoke all on function public.normalize_journal_observation(jsonb,date,jsonb,jsonb) from public,anon,authenticated;

alter table public.journal_entries add column observation jsonb not null default '{}'::jsonb,
  add column available_at timestamptz not null default clock_timestamp(),
  add column mutation_id uuid,
  add column request_hash text;

create table public.journal_entry_revisions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check(version>0),
  operation text not null check(operation in ('baseline','create','update','delete')),
  entry_type text not null check(entry_type in ('baseline','first','backfill','correction','delete')),
  snapshot jsonb not null,
  available_at timestamptz not null,
  period_end_at timestamptz,
  mutation_id uuid,
  request_hash text,
  unique(entry_id,version)
);
create index journal_revision_owner_time on public.journal_entry_revisions(user_id,available_at,entry_id,version desc);
create unique index journal_revision_mutation on public.journal_entry_revisions(user_id,mutation_id) where mutation_id is not null;
alter table public.journal_entry_revisions enable row level security;
create policy journal_revision_owner_read on public.journal_entry_revisions for select to authenticated using(auth.uid()=user_id);
revoke all on public.journal_entry_revisions from public,anon,authenticated;
grant select on public.journal_entry_revisions to authenticated;

-- Capture only the current legacy state, at deployment time. Earlier versions
-- and earlier availability were never audited and must not be reconstructed.
insert into public.journal_entry_revisions(entry_id,user_id,version,operation,entry_type,snapshot,available_at,period_end_at)
  select id,user_id,version,'baseline','baseline',to_jsonb(j),available_at,null from public.journal_entries j;

create function public.journal_observation_before_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  new.observation:=public.normalize_journal_observation(new.observation,new.record_date,new.fields,new.focus);
  new.available_at:=case when tg_op='UPDATE' then greatest(clock_timestamp(),old.available_at+interval '1 microsecond') else clock_timestamp() end;
  if tg_op='INSERT' then new.created_at:=new.available_at; else new.created_at:=old.created_at; end if;
  new.updated_at:=new.available_at;
  return new;
end $$;
create trigger journal_observation_before_write before insert or update on public.journal_entries
  for each row execute function public.journal_observation_before_write();
revoke all on function public.journal_observation_before_write() from public,anon,authenticated;

create function public.journal_revision_after_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.journal_entries; op text; kind text; arrived timestamptz; ended timestamptz; revision integer;
begin
  if tg_op='DELETE' then
    r:=old; op:='delete'; kind:='delete'; revision:=old.version+1;
    arrived:=greatest(clock_timestamp(),old.available_at+interval '1 microsecond'); ended:=arrived;
    r.mutation_id:=null; r.request_hash:=null;
  else
    r:=new; revision:=new.version; arrived:=new.available_at; ended:=(new.observation->>'periodEndAt')::timestamptz;
    op:=case when tg_op='INSERT' then 'create' else 'update' end;
    kind:=case when tg_op='UPDATE' then 'correction'
      when new.observation->>'timeZone' is not null and new.record_date<(arrived at time zone (new.observation->>'timeZone'))::date then 'backfill' else 'first' end;
  end if;
  -- Auth account deletion cascades intentionally erase account-owned history.
  if exists(select 1 from auth.users where id=r.user_id) then
    insert into public.journal_entry_revisions(entry_id,user_id,version,operation,entry_type,snapshot,available_at,period_end_at,mutation_id,request_hash)
      values(r.id,r.user_id,revision,op,kind,to_jsonb(r),arrived,ended,r.mutation_id,r.request_hash);
  end if;
  return coalesce(new,old);
end $$;
create trigger journal_revision_after_write after insert or update or delete on public.journal_entries
  for each row execute function public.journal_revision_after_write();
revoke all on function public.journal_revision_after_write() from public,anon,authenticated;

-- Keep the existing RPC signature and growth wrapper. Old payloads preserve
-- newly introduced optional fields and observation metadata; explicit null is
-- the unambiguous way for new clients to clear an optional value.
create or replace function public.save_journal_entry(p_record jsonb,p_expected_version integer default null)
returns public.journal_entries language plpgsql security definer set search_path=public,pg_temp as $$
#variable_conflict use_variable
declare existing public.journal_entries; result public.journal_entries; replay public.journal_entry_revisions;
  record_id uuid; mutation uuid; request_hash text; fields jsonb; observation jsonb; extra jsonb; record_day date;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_record)<>'object' then raise exception 'Invalid record'; end if;
  record_id:=(p_record->>'id')::uuid; mutation:=(p_record->>'mutationId')::uuid; record_day:=(p_record->>'recordDate')::date;
  if record_id is null or record_day is null then raise exception 'Missing record identity'; end if;
  request_hash:=md5((p_record - 'createdAt' - 'updatedAt' - 'availableAt' - 'expectedUpdatedAt' - 'version')::text);
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||record_id::text,0));
  if mutation is not null then
    select * into replay from public.journal_entry_revisions where user_id=auth.uid() and mutation_id=mutation;
    if found then
      if replay.entry_id<>record_id or replay.request_hash is distinct from request_hash then raise exception 'Mutation key reused with different content'; end if;
      select * into existing from public.journal_entries where id=record_id and user_id=auth.uid() for update;
      if not found then raise exception 'Record no longer exists'; end if;
      if existing.version<>replay.version then raise exception 'Record changed; reopen before editing'; end if;
      return existing;
    end if;
  end if;
  select * into existing from public.journal_entries where id=record_id and user_id=auth.uid() for update;
  fields:=p_record->'data';
  if existing.id is not null then
    select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into extra from jsonb_each(existing.fields)
      where key in ('inBedTime','inBedDate','outOfBedTime','outOfBedDate','sleepLatencyMinutes','wasoMinutes','napMinutes',
        'fiber','waterMl','caffeineMg','moodScore','stressScore','fatigueScore','firstContactTime','socialMinutes',
        'dayActivityStartTime','screenMinutes','sedentaryMinutes','restingHrBpm','hrvSdnnMs','wearHours') and not (fields ? key);
    fields:=extra||fields;
  end if;
  observation:=public.normalize_journal_observation(case when p_record ? 'observation' then p_record->'observation'
    else coalesce(existing.observation,'{}'::jsonb) end,record_day,fields,p_record->'focus');
  if existing.id is not null then
    if existing.fields=fields and existing.record_date=record_day and existing.category=p_record->>'category'
       and existing.focus is not distinct from nullif(p_record->'focus','null'::jsonb)
       and existing.source=coalesce(p_record->>'source','manual') and existing.estimated=coalesce((p_record->>'estimated')::boolean,false)
       and existing.media_path is not distinct from p_record->>'mediaPath' and existing.observation=observation
       and (p_expected_version is null or existing.version in (p_expected_version,p_expected_version+1)) then return existing; end if;
    if p_expected_version is null then raise exception 'Record already exists; reopen before editing'; end if;
    if existing.version<>p_expected_version then raise exception 'Record changed; reopen before editing'; end if;
    update public.journal_entries set fields=fields,record_date=record_day,focus=nullif(p_record->'focus','null'::jsonb),
      source=coalesce(p_record->>'source','manual'),estimated=coalesce((p_record->>'estimated')::boolean,false),media_path=p_record->>'mediaPath',
      observation=observation,version=version+1,mutation_id=mutation,request_hash=request_hash
      where id=record_id and user_id=auth.uid() and category=p_record->>'category' returning * into result;
    if result.id is null then raise exception 'Record category cannot change'; end if;
  else
    if p_expected_version is not null or exists(select 1 from public.journal_entry_revisions where entry_id=record_id) then raise exception 'Record no longer exists'; end if;
    insert into public.journal_entries(id,user_id,record_date,category,fields,focus,source,estimated,media_path,observation,mutation_id,request_hash)
      values(record_id,auth.uid(),record_day,p_record->>'category',fields,nullif(p_record->'focus','null'::jsonb),
        coalesce(p_record->>'source','manual'),coalesce((p_record->>'estimated')::boolean,false),p_record->>'mediaPath',observation,mutation,request_hash)
      returning * into result;
  end if;
  return result;
end $$;
revoke all on function public.save_journal_entry(jsonb,integer) from public,anon;
grant execute on function public.save_journal_entry(jsonb,integer) to authenticated;

create function public.journal_snapshot(p_issue_at timestamptz) returns setof public.journal_entry_revisions
language sql stable security invoker set search_path=public,pg_temp as $$
  select latest.* from (
    select distinct on (entry_id) r.* from public.journal_entry_revisions r
      where user_id=auth.uid() and available_at<=p_issue_at and period_end_at<=p_issue_at
      order by entry_id,version desc
  ) latest where operation<>'delete';
$$;
revoke all on function public.journal_snapshot(timestamptz) from public,anon;
grant execute on function public.journal_snapshot(timestamptz) to authenticated;

-- Clinical values are copied from an explicit measurement/report, never inferred
-- from a face. These keys have fixed units; RMSSD is not accepted as HRV SDNN.
create function public.valid_clinical_values(p_values jsonb) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare limits jsonb:='{"systolic_mmhg":400,"diastolic_mmhg":300,"oral_temp_c":50,"glucose_mmol_l":100,"insulin_uiu_ml":10000,"triglycerides_mmol_l":100,"hdl_mmol_l":50,"hscrp_mg_l":1000,"creatinine_umol_l":10000}'; k text; v jsonb; present boolean:=false;
begin
  if p_values is null or jsonb_typeof(p_values)<>'object' then return false; end if;
  for k,v in select * from jsonb_each(p_values) loop
    if not limits ? k then return false; end if;
    if v='null'::jsonb then continue; end if;
    if jsonb_typeof(v)<>'number' or (v::text)::numeric<0 or (v::text)::numeric>(limits->>k)::numeric then return false; end if;
    present:=true;
  end loop;
  return present;
exception when others then return false;
end $$;
revoke all on function public.valid_clinical_values(jsonb) from public,anon;
grant execute on function public.valid_clinical_values(jsonb) to authenticated;

create table public.clinical_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  record_date date not null,
  values jsonb not null check(public.valid_clinical_values(values) and octet_length(values::text)<=4000),
  observation jsonb not null,
  source_label text not null check(length(btrim(source_label)) between 1 and 120),
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  available_at timestamptz not null default clock_timestamp(),
  mutation_id uuid,
  request_hash text
);
create index clinical_owner_date on public.clinical_records(user_id,record_date desc,created_at desc);
alter table public.clinical_records enable row level security;
create policy clinical_owner_read on public.clinical_records for select to authenticated using(auth.uid()=user_id);
create policy clinical_owner_delete on public.clinical_records for delete to authenticated using(auth.uid()=user_id);
revoke all on public.clinical_records from public,anon,authenticated;
grant select,delete on public.clinical_records to authenticated;

create table public.clinical_record_revisions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check(version>0),
  operation text not null check(operation in ('create','update','delete')),
  entry_type text not null check(entry_type in ('first','backfill','correction','delete')),
  snapshot jsonb not null,
  available_at timestamptz not null,
  period_end_at timestamptz not null,
  mutation_id uuid,
  request_hash text,
  unique(entry_id,version)
);
create index clinical_revision_owner_time on public.clinical_record_revisions(user_id,available_at,entry_id,version desc);
create unique index clinical_revision_mutation on public.clinical_record_revisions(user_id,mutation_id) where mutation_id is not null;
alter table public.clinical_record_revisions enable row level security;
create policy clinical_revision_owner_read on public.clinical_record_revisions for select to authenticated using(auth.uid()=user_id);
revoke all on public.clinical_record_revisions from public,anon,authenticated;
grant select on public.clinical_record_revisions to authenticated;

create function public.clinical_before_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  new.observation:=public.normalize_record_observation(new.observation,new.record_date,false);
  if new.observation='{}'::jsonb or new.observation->>'observedAt' is null or new.observation->>'periodStartAt' is null
     or new.observation->>'periodEndAt' is null or new.observation->>'provenance' not in ('manual','device','imported','clinical_record') then raise exception 'Clinical measurement provenance required'; end if;
  new.available_at:=case when tg_op='UPDATE' then greatest(clock_timestamp(),old.available_at+interval '1 microsecond') else clock_timestamp() end;
  if (new.observation->>'observedAt')::timestamptz>new.available_at then raise exception 'Clinical observation cannot be in the future'; end if;
  if ((new.observation->>'observedAt')::timestamptz at time zone (new.observation->>'timeZone'))::date<>new.record_date then
    raise exception 'Clinical record date must match local measurement date'; end if;
  if tg_op='INSERT' then new.created_at:=new.available_at; else new.created_at:=old.created_at; end if;
  new.updated_at:=new.available_at;
  return new;
end $$;
create trigger clinical_before_write before insert or update on public.clinical_records for each row execute function public.clinical_before_write();
revoke all on function public.clinical_before_write() from public,anon,authenticated;

create function public.clinical_revision_after_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.clinical_records; op text; kind text; arrived timestamptz; ended timestamptz; revision integer;
begin
  if tg_op='DELETE' then
    r:=old; op:='delete'; kind:='delete'; revision:=old.version+1;
    arrived:=greatest(clock_timestamp(),old.available_at+interval '1 microsecond'); ended:=arrived; r.mutation_id:=null; r.request_hash:=null;
  else
    r:=new; revision:=new.version; arrived:=new.available_at; ended:=(new.observation->>'periodEndAt')::timestamptz;
    op:=case when tg_op='INSERT' then 'create' else 'update' end;
    kind:=case when tg_op='UPDATE' then 'correction'
      when new.record_date<(arrived at time zone (new.observation->>'timeZone'))::date then 'backfill' else 'first' end;
  end if;
  if exists(select 1 from auth.users where id=r.user_id) then
    insert into public.clinical_record_revisions(entry_id,user_id,version,operation,entry_type,snapshot,available_at,period_end_at,mutation_id,request_hash)
      values(r.id,r.user_id,revision,op,kind,to_jsonb(r),arrived,ended,r.mutation_id,r.request_hash);
  end if;
  return coalesce(new,old);
end $$;
create trigger clinical_revision_after_write after insert or update or delete on public.clinical_records for each row execute function public.clinical_revision_after_write();
revoke all on function public.clinical_revision_after_write() from public,anon,authenticated;

create function public.save_clinical_record(p_record jsonb,p_expected_version integer default null)
returns public.clinical_records language plpgsql security definer set search_path=public,pg_temp as $$
#variable_conflict use_variable
declare existing public.clinical_records; result public.clinical_records; replay public.clinical_record_revisions;
  record_id uuid; mutation uuid; request_hash text; observation jsonb; record_day date; record_values jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_record)<>'object' then raise exception 'Invalid record'; end if;
  record_id:=(p_record->>'id')::uuid; mutation:=(p_record->>'mutationId')::uuid; record_day:=(p_record->>'recordDate')::date;
  if record_id is null or record_day is null then raise exception 'Missing record identity'; end if;
  request_hash:=md5((p_record - 'createdAt' - 'updatedAt' - 'availableAt' - 'version')::text);
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||record_id::text,0));
  if mutation is not null then
    select * into replay from public.clinical_record_revisions where user_id=auth.uid() and mutation_id=mutation;
    if found then
      if replay.entry_id<>record_id or replay.request_hash is distinct from request_hash then raise exception 'Mutation key reused with different content'; end if;
      select * into existing from public.clinical_records where id=record_id and user_id=auth.uid() for update;
      if not found then raise exception 'Record no longer exists'; end if;
      if existing.version<>replay.version then raise exception 'Record changed; reopen before editing'; end if;
      return existing;
    end if;
  end if;
  select * into existing from public.clinical_records where id=record_id and user_id=auth.uid() for update;
  observation:=public.normalize_record_observation(case when p_record ? 'observation' then p_record->'observation' else existing.observation end,record_day,false);
  record_values:=coalesce(existing.values,'{}'::jsonb)||(p_record->'values');
  if existing.id is not null then
    if existing.values=record_values and existing.record_date=record_day and existing.observation=observation
       and existing.source_label=p_record->>'sourceLabel' and (p_expected_version is null or existing.version in (p_expected_version,p_expected_version+1)) then return existing; end if;
    if p_expected_version is null or existing.version<>p_expected_version then raise exception 'Record changed; reopen before editing'; end if;
    update public.clinical_records set values=record_values,record_date=record_day,observation=observation,
      source_label=p_record->>'sourceLabel',version=version+1,mutation_id=mutation,request_hash=request_hash
      where id=record_id and user_id=auth.uid() returning * into result;
  else
    if p_expected_version is not null or exists(select 1 from public.clinical_record_revisions where entry_id=record_id) then raise exception 'Record no longer exists'; end if;
    insert into public.clinical_records(id,user_id,record_date,values,observation,source_label,mutation_id,request_hash)
      values(record_id,auth.uid(),record_day,record_values,observation,p_record->>'sourceLabel',mutation,request_hash) returning * into result;
  end if;
  return result;
end $$;
revoke all on function public.save_clinical_record(jsonb,integer) from public,anon;
grant execute on function public.save_clinical_record(jsonb,integer) to authenticated;

create function public.clinical_snapshot(p_issue_at timestamptz) returns setof public.clinical_record_revisions
language sql stable security invoker set search_path=public,pg_temp as $$
  select latest.* from (
    select distinct on (entry_id) r.* from public.clinical_record_revisions r
      where user_id=auth.uid() and available_at<=p_issue_at and period_end_at<=p_issue_at
      order by entry_id,version desc
  ) latest where operation<>'delete';
$$;
revoke all on function public.clinical_snapshot(timestamptz) from public,anon;
grant execute on function public.clinical_snapshot(timestamptz) to authenticated;

-- Preserve future device revisions without changing its established upsert API.
-- Only an explicit collection window/time zone is eligible for issue-time use;
-- a timezone offset or sync time cannot establish a measurement window.
alter table public.health_metric_snapshots add column available_at timestamptz not null default clock_timestamp(),
  add column revision integer not null default 1;
create table public.health_metric_snapshot_revisions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check(version>0),
  operation text not null check(operation in ('baseline','create','update','delete')),
  entry_type text not null check(entry_type in ('baseline','first','backfill','correction','delete')),
  snapshot jsonb not null,
  available_at timestamptz not null,
  period_end_at timestamptz,
  unique(entry_id,version)
);
create index health_revision_owner_time on public.health_metric_snapshot_revisions(user_id,available_at,entry_id,version desc);
alter table public.health_metric_snapshot_revisions enable row level security;
create policy health_revision_owner_read on public.health_metric_snapshot_revisions for select to authenticated using(auth.uid()=user_id);
revoke all on public.health_metric_snapshot_revisions from public,anon,authenticated;
grant select on public.health_metric_snapshot_revisions to authenticated;
insert into public.health_metric_snapshot_revisions(entry_id,user_id,version,operation,entry_type,snapshot,available_at,period_end_at)
  select id,user_id,revision,'baseline','baseline',to_jsonb(h),available_at,null from public.health_metric_snapshots h;

create function public.health_observation_before_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  new.available_at:=case when tg_op='UPDATE' then greatest(clock_timestamp(),old.available_at+interval '1 microsecond') else clock_timestamp() end;
  new.revision:=case when tg_op='UPDATE' then old.revision+1 else 1 end;
  return new;
end $$;
create trigger health_observation_before_write before insert or update on public.health_metric_snapshots
  for each row execute function public.health_observation_before_write();
revoke all on function public.health_observation_before_write() from public,anon,authenticated;

create function public.health_revision_after_write() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.health_metric_snapshots; op text; kind text; arrived timestamptz; ended timestamptz; revision integer; o jsonb:='{}'::jsonb;
begin
  if tg_op='DELETE' then
    r:=old; op:='delete'; kind:='delete'; revision:=old.revision+1;
    arrived:=greatest(clock_timestamp(),old.available_at+interval '1 microsecond'); ended:=arrived;
  else
    r:=new; revision:=new.revision; arrived:=new.available_at;
    -- Existing clients without explicit provenance keep syncing successfully.
    -- Malformed optional metadata is kept in the raw snapshot for audit, but
    -- never made eligible by guessing its dates or the local time zone.
    begin
      if new.raw_payload->'sourceMetadata'->'observation' is distinct from new.source_metadata->'observation' then
        o:='{}'::jsonb;
      else
        o:=public.normalize_record_observation(new.raw_payload->'sourceMetadata'->'observation',new.record_date,true);
      end if;
      if o->>'provenance'<>'device' then o:='{}'::jsonb; end if;
    exception when others then o:='{}'::jsonb;
    end;
    ended:=(o->>'periodEndAt')::timestamptz;
    op:=case when tg_op='INSERT' then 'create' else 'update' end;
    kind:=case when tg_op='UPDATE' then 'correction'
      when o->>'timeZone' is not null and new.record_date<(arrived at time zone (o->>'timeZone'))::date then 'backfill' else 'first' end;
  end if;
  if exists(select 1 from auth.users where id=r.user_id) then
    insert into public.health_metric_snapshot_revisions(entry_id,user_id,version,operation,entry_type,snapshot,available_at,period_end_at)
      values(r.id,r.user_id,revision,op,kind,to_jsonb(r)||jsonb_build_object('observation',o),arrived,ended);
  end if;
  return coalesce(new,old);
end $$;
create trigger health_revision_after_write after insert or update or delete on public.health_metric_snapshots
  for each row execute function public.health_revision_after_write();
revoke all on function public.health_revision_after_write() from public,anon,authenticated;

create function public.health_measurement_snapshot(p_issue_at timestamptz) returns setof public.health_metric_snapshot_revisions
language sql stable security invoker set search_path=public,pg_temp as $$
  select latest.* from (
    select distinct on (entry_id) r.* from public.health_metric_snapshot_revisions r
      where user_id=auth.uid() and available_at<=p_issue_at and period_end_at<=p_issue_at
      order by entry_id,version desc
  ) latest where operation<>'delete';
$$;
revoke all on function public.health_measurement_snapshot(timestamptz) from public,anon;
grant execute on function public.health_measurement_snapshot(timestamptz) to authenticated;

-- Independently assessed research outcomes never live in the predictor records.
-- Only a trusted research service may append an assessment, with its evidence.
create table public.research_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  record_date date not null,
  rule text not null check(length(btrim(rule)) between 1 and 160),
  assessor text not null check(length(btrim(assessor)) between 1 and 160),
  source text not null check(length(btrim(source)) between 1 and 160),
  evidence jsonb not null check(jsonb_typeof(evidence)='object' and evidence<>'{}'::jsonb and octet_length(evidence::text)<=16000),
  assessed_at timestamptz not null,
  available_at timestamptz not null default clock_timestamp(),
  status text not null check(status in ('warmup','assessed','unassessable')),
  label smallint check(label in (0,1)),
  score numeric,
  check((status='assessed' and label is not null) or (status<>'assessed' and label is null and score is null))
);
create index research_assessment_owner_date on public.research_assessments(user_id,record_date,available_at);
alter table public.research_assessments enable row level security;
create policy research_assessment_owner_read on public.research_assessments for select to authenticated using(auth.uid()=user_id);
revoke all on public.research_assessments from public,anon,authenticated,service_role;
grant select on public.research_assessments to authenticated;
grant select,insert on public.research_assessments to service_role;

create function public.research_assessment_receipt() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  new.available_at:=clock_timestamp();
  if not isfinite(new.assessed_at) or new.assessed_at>new.available_at then raise exception 'Invalid assessment time'; end if;
  return new;
end $$;
create trigger research_assessment_receipt before insert on public.research_assessments for each row execute function public.research_assessment_receipt();
revoke all on function public.research_assessment_receipt() from public,anon,authenticated;

comment on column public.journal_entries.observation is 'Occurrence and coverage supplied by the recorder; available_at is server receipt. Empty legacy metadata stays unknown.';
comment on table public.journal_entry_revisions is 'Owner-readable immutable-to-client issue-time history; baseline rows do not reconstruct unaudited past versions.';
comment on table public.clinical_records is 'Explicit vitals/laboratory reports with fixed dictionary units; never face-derived inference.';
comment on table public.research_assessments is 'Independent research labels, 1 Disrupted / 0 Not disrupted, never predictor input; missing evidence is not a negative.';
notify pgrst,'reload schema';
