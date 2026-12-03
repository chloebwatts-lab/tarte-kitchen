-- Ask Claude's read-only login (3 Dec 2026). Additive only: a role, grants and
-- one view in its own schema. No table or row changes.
--
-- Ask Claude (Managers area) answers questions with one SELECT at a time.
-- It must never run as the app's own login (a superuser), so it gets this
-- role: SELECT only, read only by default, a short timeout, and the private
-- columns (passwords, hashes, tokens, cookies, push keys, signatures,
-- profit) not granted at all, so SELECT * or a whole row on those tables is
-- refused by Postgres itself. Other people's Ask Claude conversations are
-- not readable either. The LOGIN and its password are set on the droplet,
-- never here (the repo is public); the app reads it as ASK_DATABASE_URL.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'claude_ask') THEN
    CREATE ROLE claude_ask NOLOGIN;
  END IF;
END
$$;

ALTER ROLE claude_ask NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 4;
ALTER ROLE claude_ask SET default_transaction_read_only = on;
ALTER ROLE claude_ask SET statement_timeout = '8s';

GRANT USAGE ON SCHEMA public TO claude_ask;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO claude_ask;
-- Tables added by later migrations are readable too (their private columns
-- are still masked by name in the app; add them to the list below when one
-- holds a secret).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO claude_ask;

-- Private columns: the table grant comes off and every other column goes
-- back on, so a query naming only open columns still works.
DO $$
DECLARE
  t text;
  keep text;
BEGIN
  FOR t IN
    SELECT DISTINCT c.table_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND (c.column_name ~* '(hash|token|secret|password|passcode|apikey|api_key|cookie|cipher|encrypted|dataurl|signature|signatureimg|signatureurl|sensitive)$'
        OR c.column_name ~* '^(auth|endpoint|p256dh|pin)$'
        OR (c.column_name ~* 'profit|margin' AND c.column_name !~* 'profiterole'))
  LOOP
    EXECUTE format('REVOKE SELECT ON public.%I FROM claude_ask', t);
    SELECT string_agg(format('%I', c.column_name), ', ' ORDER BY c.ordinal_position) INTO keep
    FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = t
      AND NOT (c.column_name ~* '(hash|token|secret|password|passcode|apikey|api_key|cookie|cipher|encrypted|dataurl|signature|signatureimg|signatureurl|sensitive)$'
        OR c.column_name ~* '^(auth|endpoint|p256dh|pin)$'
        OR (c.column_name ~* 'profit|margin' AND c.column_name !~* 'profiterole'));
    IF keep IS NOT NULL THEN
      EXECUTE format('GRANT SELECT (%s) ON public.%I TO claude_ask', keep, t);
    END IF;
  END LOOP;
END
$$;

-- Each person's Ask Claude conversations are hers alone.
REVOKE SELECT ON public."KitchenAskThread" FROM claude_ask;

-- Settings: the value column holds password hashes for some keys, so the
-- table only shows key and updatedAt, and a view shows values with those
-- masked. It lives in its own schema so Prisma never sees it.
REVOKE SELECT ON public."AppSetting" FROM claude_ask;
GRANT SELECT ("key", "updatedAt") ON public."AppSetting" TO claude_ask;
CREATE SCHEMA IF NOT EXISTS claude_ask;
CREATE OR REPLACE VIEW claude_ask.app_settings AS
  SELECT
    "key",
    CASE
      WHEN "key" ~* '(hash|password|secret|token|pin|cookie|key)' OR "value" ~ '^\$2[abxy]?\$' THEN '[private]'
      ELSE "value"
    END AS "value",
    "updatedAt"
  FROM public."AppSetting";
GRANT USAGE ON SCHEMA claude_ask TO claude_ask;
GRANT SELECT ON claude_ask.app_settings TO claude_ask;
