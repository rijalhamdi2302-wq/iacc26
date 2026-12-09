-- DESTRUCTIVE: drops the voting tables and recreates them from schema.sql.
-- Only use before the event, while there is no real data.
drop table if exists votes cascade;
drop table if exists voters cascade;
drop table if exists candidates cascade;
drop table if exists rounds cascade;
-- now run schema.sql
