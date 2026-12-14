-- 0040 — Publisher delete own task (William 2026-12-15), step 1 of 2.
-- RUN THIS FILE ALONE FIRST, then run 0041_publisher_delete.sql.
-- (Postgres cannot use a new enum value in the same transaction that
-- adds it, so the enum addition is its own migration — same pattern
-- as 0005a / 0030.)
alter type public.task_status add value if not exists 'deleted';
