SELECT pid,
       application_name,
       state,
       now() - xact_start AS xact_age,
       now() - state_change AS in_state_for,
       left(query, 40) AS last_query
FROM pg_stat_activity
WHERE datname = 'app'
  AND pid <> pg_backend_pid()
ORDER BY pid;
