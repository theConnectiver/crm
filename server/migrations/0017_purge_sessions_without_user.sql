-- The guard now refuses a session whose subject has no CRM user (A3 follow-up).
-- Drop the sessions left by the former single sign-on login, which had no users row.
delete from sessions where lower(email) not in (select email from users);
