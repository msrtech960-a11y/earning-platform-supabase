-- 0005a — referral commission transaction type.
-- RUN THIS FILE ALONE, as a single statement: ALTER TYPE ... ADD VALUE
-- cannot run inside a transaction block, so it must not be bundled with
-- other statements in one SQL Editor run.
alter type public.transaction_type add value 'referral_commission';
