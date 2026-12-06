-- UI-22: the browser's user agent, kept with the session so the settings screen
-- can name each device ("Windows · Chrome"). Old sessions have none (null).
alter table sessions add column user_agent text;
