-- 0057 — "Watch Ads" action (William 2026-12-17).
-- Publishers ask workers to watch the ads in their video. New action
-- watch_ads for monetized platforms only: YouTube (below Subscribe),
-- Facebook, TikTok, Instagram, X (Twitter), Twitch. Not for Telegram,
-- WhatsApp, Snapchat, LinkedIn, Pinterest, Reddit, Threads, Discord,
-- Bluesky or Other. Proof flow unchanged (same proof images, approve
-- pays worker). Action cap raised 5 -> 6 (those platforms now have 6
-- options). Patches the live create/update RPC definitions in place,
-- like 0050, so spend-fee and device-target logic stays as deployed.
-- Marker: watch_ads action monetized platforms

do $$
declare
  v_def text;
  v_old text;
  v_fn text;
  v_pairs text[][] := array[
    array['when ''YouTube'' then array[''view'',''like'',''comment'',''subscribe'']',
          'when ''YouTube'' then array[''view'',''like'',''comment'',''subscribe'',''watch_ads'']'],
    array['when ''Facebook'' then array[''view'',''like'',''comment'',''share'',''follow'']',
          'when ''Facebook'' then array[''view'',''like'',''comment'',''share'',''follow'',''watch_ads'']'],
    array['when ''TikTok'' then array[''view'',''like'',''comment'',''share'',''follow'']',
          'when ''TikTok'' then array[''view'',''like'',''comment'',''share'',''follow'',''watch_ads'']'],
    array['when ''Instagram'' then array[''view'',''like'',''comment'',''share'',''follow'']',
          'when ''Instagram'' then array[''view'',''like'',''comment'',''share'',''follow'',''watch_ads'']'],
    array['when ''X (Twitter)'' then array[''view'',''like'',''comment'',''repost'',''follow'']',
          'when ''X (Twitter)'' then array[''view'',''like'',''comment'',''repost'',''follow'',''watch_ads'']'],
    array['when ''Twitch'' then array[''view'',''comment'',''share'',''follow'']',
          'when ''Twitch'' then array[''view'',''comment'',''share'',''follow'',''watch_ads'']']
  ];
  i int;
begin
  foreach v_fn in array array[
    'public.create_video_campaign(text,text,text,text[],numeric,int,int,boolean,text,text,text,text)',
    'public.update_video_campaign(uuid,text,text,text,text[],boolean,text,text,text)'
  ]
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    v_old := v_def;
    for i in 1 .. array_length(v_pairs, 1) loop
      v_def := replace(v_def, v_pairs[i][1], v_pairs[i][2]);
    end loop;
    -- 6 options on those platforms now; allow selecting all of them.
    v_def := replace(v_def, 'array_length(p_actions, 1) > 5',
                            'array_length(p_actions, 1) > 6');
    if v_def = v_old
       or (length(v_def) - length(replace(v_def, 'watch_ads', ''))) / length('watch_ads') < 6 then
      raise exception 'watch_ads patch failed for %', v_fn;
    end if;
    execute v_def;
  end loop;
end $$;

notify pgrst, 'reload schema';

select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'create_video_campaign'
      and pg_get_functiondef(p.oid) like '%watch_ads%') as create_watch_ads,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_video_campaign'
      and pg_get_functiondef(p.oid) like '%watch_ads%') as update_watch_ads;
