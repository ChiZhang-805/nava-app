-- Reviewed operator smoke check, never an application migration.
-- Run the WHOLE file in one connection, after 202612080001_record_observations.
-- One generated synthetic auth identity only. No real user records are read.
-- Actual installed RPCs, auth/profile/food/reward triggers and RLS remain enabled.
-- Mood exercises the food trigger's non-food branch. A food insert would call
-- its global dispatcher and touch unrelated queued work, so it is not used here.
-- All fixture writes are undone by a deliberately aborted inner subtransaction;
-- the final ROLLBACK also discards this session's temporary receipt. No COMMIT.
-- The result contains only static check labels and SQLSTATE, never record values.
begin;
set local statement_timeout='40s';
set local lock_timeout='5s';
create temporary table nava_record_smoke_receipt (
  passed boolean, fixture_removed boolean, checks integer, completed_checks text[],
  failed_stage text, error_state text, growth_wrapper text, food_trigger text
) on commit drop;

do $smoke$
declare
  owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  journal_id uuid:=gen_random_uuid(); sleep_id uuid:=gen_random_uuid(); clinical_id uuid:=gen_random_uuid();
  focus_id uuid:=gen_random_uuid(); journal_mutation uuid:=gen_random_uuid(); clinical_mutation uuid:=gen_random_uuid();
  d date:=(clock_timestamp() at time zone 'Asia/Shanghai')::date-3;
  occurred timestamptz; midnight_end timestamptz; first_receipt timestamptz; second_receipt timestamptz;
  future_time timestamptz:=clock_timestamp()+interval '2 days';
  o jsonb; payload jsonb; edit_payload jsonb; clinical_payload jsonb; clinical_edit jsonb;
  saved public.journal_entries; repeated public.journal_entries; csaved public.clinical_records;
  history_row public.journal_entry_revisions; completed text[]:='{}';
  stage text:='preflight'; error_code text; ok boolean:=false; denied boolean;
  wrapper_status text:='not installed'; food_status text:='not installed'; remaining integer;
begin
  begin
    if has_function_privilege('anon','public.save_journal_entry(jsonb,integer)','execute')
       or has_function_privilege('anon','public.save_clinical_record(jsonb,integer)','execute') then
      raise exception 'Anonymous RPC execution must be disabled'; end if;
    if exists(select 1 from pg_roles where rolname='authenticated' and (rolsuper or rolbypassrls)) then
      raise exception 'Authenticated role must enforce RLS'; end if;
    completed:=array_append(completed,'authenticated role and anonymous RPC grants');

    stage:='synthetic auth and profile triggers';
    insert into auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values(owner_id,'authenticated','authenticated',owner_id::text||'@nava-smoke.invalid','{}',
        '{"full_name":"NAVA rollback smoke"}',clock_timestamp(),clock_timestamp());
    -- Explicitly disable model processing even if installed profile defaults differ.
    update public.profiles set health_data_consent=false,ai_personalization_consent=false,
      onboarding_answers=coalesce(onboarding_answers,'{}')||'{"healthDataConsent":false,"aiPersonalizationConsent":false}'::jsonb
      where id=owner_id;
    if not found then raise exception 'Auth profile trigger did not create the synthetic profile'; end if;
    if to_regprocedure('public.food_render_consent(uuid)') is not null then
      if public.food_render_consent(owner_id) then raise exception 'Synthetic consent must stay disabled'; end if;
    end if;
    completed:=array_append(completed,stage);

    occurred:=(d::timestamp+interval '8 hours') at time zone 'Asia/Shanghai';
    midnight_end:=((d+1)::timestamp) at time zone 'Asia/Shanghai';
    o:=jsonb_build_object('observedAt',occurred,'periodStartAt',occurred,'periodEndAt',occurred,
      'timeZone','Asia/Shanghai','timeStepMin',5,'coverage','event','provenance','manual');
    payload:=jsonb_build_object('id',journal_id,'recordDate',d,'category','mood','source','manual',
      'data',jsonb_build_object('mood','Rollback-only calm','stressScore',0,'fatigueScore',null),
      'observation',o,'mutationId',journal_mutation,'availableAt','2000-01-01T00:00:00Z');
    perform set_config('request.jwt.claim.sub',owner_id::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
    set local role authenticated;

    stage:='journal actual RPC create, read, zero/null and server receipt';
    saved:=public.save_journal_entry(payload,null);
    first_receipt:=saved.available_at;
    if saved.user_id<>owner_id or saved.version<>1 or saved.fields->'stressScore'<>'0'::jsonb
       or saved.fields->'fatigueScore'<>'null'::jsonb or first_receipt<=occurred then
      raise exception 'Journal create contract failed'; end if;
    if not exists(select 1 from public.journal_entries where id=journal_id and user_id=owner_id) then
      raise exception 'Owner readback failed'; end if;
    repeated:=public.save_journal_entry(payload,null);
    if repeated.version<>1 or (select count(*) from public.journal_entry_revisions where entry_id=journal_id)<>1 then
      raise exception 'Create retry added a revision'; end if;
    completed:=array_append(completed,stage);

    stage:='installed growth wrapper and food triggers';
    if to_regprocedure('public.nava_save_journal_entry_v2(jsonb,integer,text)') is not null then
      repeated:=public.nava_save_journal_entry_v2(payload,null,'Asia/Shanghai');
      if repeated.id<>journal_id or repeated.available_at<>first_receipt then raise exception 'Growth wrapper changed retry'; end if;
      wrapper_status:='actual wrapper executed';
    end if;
    if exists(select 1 from pg_trigger where tgrelid='public.journal_entries'::regclass
      and tgname='journal_food_render_changed' and not tgisinternal and tgenabled<>'D') then
      food_status:='installed non-food trigger branch executed';
      if exists(select 1 from public.food_render_jobs where user_id=owner_id) then raise exception 'Unexpected model job'; end if;
    end if;
    completed:=array_append(completed,stage);

    stage:='journal edit, response-loss retry and immutable earlier snapshot';
    edit_payload:=payload||jsonb_build_object('mutationId',gen_random_uuid(),'data',(payload->'data')||'{"stressScore":50}'::jsonb);
    saved:=public.save_journal_entry(edit_payload,1); second_receipt:=saved.available_at;
    repeated:=public.save_journal_entry(edit_payload,1);
    if saved.version<>2 or repeated.version<>2 or second_receipt<=first_receipt then raise exception 'Edit/retry contract failed'; end if;
    select * into history_row from public.journal_snapshot(first_receipt) where entry_id=journal_id;
    if history_row.version is distinct from 1 or history_row.snapshot->'fields'->'stressScore' is distinct from '0'::jsonb then
      raise exception 'Correction rewrote historical input'; end if;
    denied:=false; begin perform public.save_journal_entry(payload,null); exception when others then denied:=true; end;
    if not denied then raise exception 'Old mutation returned stale success'; end if;
    completed:=array_append(completed,stage);

    stage:='old client preserves additions and explicit null clears';
    edit_payload:=jsonb_build_object('id',journal_id,'recordDate',d,'category','mood','data',jsonb_build_object('mood','Updated old client'));
    saved:=public.save_journal_entry(edit_payload,2);
    if saved.fields->'stressScore' is distinct from '50'::jsonb or saved.observation='{}'::jsonb then raise exception 'Old client erased additions'; end if;
    edit_payload:=edit_payload||jsonb_build_object('data',(edit_payload->'data')||'{"stressScore":null}'::jsonb);
    saved:=public.save_journal_entry(edit_payload,3);
    if saved.fields->'stressScore' is distinct from 'null'::jsonb then raise exception 'Explicit null failed'; end if;
    completed:=array_append(completed,stage);

    stage:='cross-midnight sleep and whole-day total availability';
    saved:=public.save_journal_entry(jsonb_build_object('id',sleep_id,'category','sleep','recordDate',d,
      'data',jsonb_build_object('bedtime','23:15','bedDate',d-1,'wakeTime','07:00','wakeDate',d,
        'inBedTime','23:00','inBedDate',d-1,'outOfBedTime','07:10','outOfBedDate',d,'napMinutes',0),
      'observation',o||jsonb_build_object('periodStartAt',((d-1)::timestamp+interval '23 hours') at time zone 'Asia/Shanghai','coverage','interval')),null);
    if (saved.observation->>'periodEndAt')::timestamptz<>midnight_end or saved.fields->>'bedDate'<>(d-1)::text
       or saved.observation->>'coverage'<>'day' then raise exception 'Cross-day/day-total contract failed'; end if;
    completed:=array_append(completed,stage);

    stage:='focus interval covers actual timer end rather than planned duration';
    saved:=public.save_journal_entry(jsonb_build_object('id',focus_id,'category','focus','recordDate',d,
      'data',jsonb_build_object('task','Rollback-only timer','durationMinutes',90),'observation',o,
      'focus',jsonb_build_object('startedAt',occurred+interval '15 minutes','endedAt',occurred+interval '40 minutes',
        'elapsedMs',1500000,'plannedMs',5400000)),null);
    if (saved.observation->>'periodEndAt')::timestamptz<>occurred+interval '40 minutes'
       or saved.focus->'elapsedMs' is distinct from '1500000'::jsonb then raise exception 'Actual focus interval lost'; end if;
    completed:=array_append(completed,stage);

    stage:='eligible revisions filtered before latest and immediate delete tombstone';
    edit_payload:=edit_payload||jsonb_build_object('observation',o||jsonb_build_object('periodEndAt',clock_timestamp()+interval '1 day'));
    saved:=public.save_journal_entry(edit_payload,4);
    select * into history_row from public.journal_snapshot(clock_timestamp()) where entry_id=journal_id;
    if history_row.version is distinct from 4 then raise exception 'Eligible-before-latest selection failed'; end if;
    delete from public.journal_entries where id=journal_id;
    if exists(select 1 from public.journal_snapshot(clock_timestamp()) where entry_id=journal_id) then raise exception 'Deleted record resurrected'; end if;
    if not exists(select 1 from public.journal_snapshot(first_receipt) where entry_id=journal_id and version=1) then raise exception 'Delete lost history'; end if;
    denied:=false; begin perform public.save_journal_entry(payload,null); exception when others then denied:=true; end;
    if not denied then raise exception 'Deleted mutation returned false success'; end if;
    completed:=array_append(completed,stage);

    stage:='clinical create, units, partial correction, null/zero and retry';
    clinical_payload:=jsonb_build_object('id',clinical_id,'recordDate',d,'sourceLabel','Rollback-only report',
      'values','{"systolic_mmhg":120,"hscrp_mg_l":0,"creatinine_umol_l":null}'::jsonb,
      'observation',o||'{"provenance":"clinical_record","timeStepMin":null}'::jsonb,'mutationId',clinical_mutation);
    csaved:=public.save_clinical_record(clinical_payload,null); first_receipt:=csaved.available_at;
    csaved:=public.save_clinical_record(clinical_payload,null);
    if csaved.version<>1 or csaved.values->'hscrp_mg_l' is distinct from '0'::jsonb
       or csaved.values->'creatinine_umol_l' is distinct from 'null'::jsonb then raise exception 'Clinical create/retry failed'; end if;
    clinical_edit:=clinical_payload||jsonb_build_object('mutationId',gen_random_uuid(),'values','{"hscrp_mg_l":null,"glucose_mmol_l":5.2}'::jsonb);
    csaved:=public.save_clinical_record(clinical_edit,1);
    if csaved.values->'systolic_mmhg' is distinct from '120'::jsonb or csaved.values->'hscrp_mg_l' is distinct from 'null'::jsonb then raise exception 'Clinical partial merge failed'; end if;
    csaved:=public.save_clinical_record(clinical_edit,1);
    if csaved.version<>2 or not exists(select 1 from public.clinical_snapshot(first_receipt) where entry_id=clinical_id and version=1) then raise exception 'Clinical history failed'; end if;
    completed:=array_append(completed,stage);

    stage:='clinical actual time, local date and stale mutation guards';
    denied:=false; begin perform public.save_clinical_record(clinical_payload,null); exception when others then denied:=true; end;
    if not denied then raise exception 'Clinical stale replay accepted'; end if;
    denied:=false; begin
      perform public.save_clinical_record(clinical_payload||jsonb_build_object('id',gen_random_uuid(),'mutationId',gen_random_uuid(),'recordDate',d-1),null);
    exception when others then denied:=true; end;
    if not denied then raise exception 'Clinical date mismatch accepted'; end if;
    denied:=false; begin
      perform public.save_clinical_record(clinical_payload||jsonb_build_object('id',gen_random_uuid(),'mutationId',gen_random_uuid(),
        'recordDate',(future_time at time zone 'Asia/Shanghai')::date,'observation',(clinical_payload->'observation')||
        jsonb_build_object('observedAt',future_time,'periodStartAt',future_time,'periodEndAt',future_time)),null);
    exception when others then denied:=true; end;
    if not denied then raise exception 'Clinical future measurement accepted'; end if;
    completed:=array_append(completed,stage);

    stage:='authenticated direct mutations cannot bypass audit';
    denied:=false; begin update public.journal_entries set fields='{}' where id=sleep_id; exception when insufficient_privilege then denied:=true; end;
    if not denied then raise exception 'Direct journal update allowed'; end if;
    denied:=false; begin delete from public.journal_entry_revisions where entry_id=journal_id; exception when insufficient_privilege then denied:=true; end;
    if not denied then raise exception 'Audit delete allowed'; end if;
    denied:=false; begin update public.clinical_records set values='{}' where id=clinical_id; exception when insufficient_privilege then denied:=true; end;
    if not denied then raise exception 'Direct clinical update allowed'; end if;
    completed:=array_append(completed,stage);

    stage:='other JWT subject cannot read or delete fixture records';
    perform set_config('request.jwt.claim.sub',other_id::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated')::text,true);
    if exists(select 1 from public.journal_entries where id=sleep_id)
       or exists(select 1 from public.journal_entry_revisions where entry_id=journal_id)
       or exists(select 1 from public.journal_snapshot(clock_timestamp()) where entry_id=sleep_id)
       or exists(select 1 from public.clinical_records where id=clinical_id)
       or exists(select 1 from public.clinical_snapshot(clock_timestamp()) where entry_id=clinical_id) then raise exception 'Owner isolation failed'; end if;
    delete from public.journal_entries where id=sleep_id; get diagnostics remaining=row_count;
    if remaining<>0 then raise exception 'Other owner deleted fixture'; end if;
    denied:=false; begin perform public.save_clinical_record(clinical_edit,2); exception when others then denied:=true; end;
    if not denied then raise exception 'Other owner changed clinical fixture'; end if;
    completed:=array_append(completed,stage);

    stage:='clinical deletion keeps history and refuses retry';
    perform set_config('request.jwt.claim.sub',owner_id::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
    delete from public.clinical_records where id=clinical_id;
    if exists(select 1 from public.clinical_snapshot(clock_timestamp()) where entry_id=clinical_id) then raise exception 'Clinical tombstone failed'; end if;
    denied:=false; begin perform public.save_clinical_record(clinical_edit,1); exception when others then denied:=true; end;
    if not denied then raise exception 'Clinical deleted retry returned false success'; end if;
    completed:=array_append(completed,stage);

    -- Roll back ALL auth/profile/record/reward/job fixture changes even before
    -- the final outer ROLLBACK, on both success and failure.
    ok:=true;
    raise sqlstate 'P9001' using message='rollback successful smoke fixture';
  exception
    when sqlstate 'P9001' then null;
    when others then ok:=false; error_code:=sqlstate;
  end;
  reset role;
  insert into nava_record_smoke_receipt values(ok,not exists(select 1 from auth.users where id=owner_id),
    cardinality(completed),completed,case when ok then null else stage end,error_code,wrapper_status,food_status);
end $smoke$;

reset role;
select passed,fixture_removed,checks,completed_checks,failed_stage,error_state,growth_wrapper,food_trigger
  from nava_record_smoke_receipt;
rollback;
