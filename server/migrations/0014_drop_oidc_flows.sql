-- The single sign-on login is gone (R2): its in-flight state table is no longer used.
-- 0005_sessions.sql stays as applied; the sessions table is still in use.

drop table if exists oidc_flows;
