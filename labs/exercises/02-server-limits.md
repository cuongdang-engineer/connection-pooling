# Lab 02. Server limits: one process per connection

Setup: `postgres`, `client` · Run [Lab 01](01-connection-cost.md) step 1 first

The lab server runs with `max_connections=30` and `superuser_reserved_connections=3`, so the `app` role gets at most 27 connections.

## Steps

1. Ask for more connections than the server allows:

   ```bash
   docker compose exec client pgbench -S -c 40 -j 4 -T 3
   ```

2. Fill the 27 slots in the background, then try one more as `app` and one as the superuser:

   ```bash
   docker compose exec -d client pgbench -S -c 27 -j 3 -T 30
   ```

   ```bash
   docker compose exec client psql -c 'SELECT 1'
   ```

   ```bash
   docker compose exec postgres psql -U postgres -c "SELECT usename, count(*) FROM pg_stat_activity WHERE backend_type = 'client backend' GROUP BY 1"
   ```

3. While pgbench is still running, list the server processes and look at the private memory of one of them:

   ```bash
   docker compose exec postgres ps -o pid,rss,args
   ```

   ```bash
   docker compose exec postgres grep -E 'RssAnon|RssShmem' /proc/<pid>/status
   ```

## Observe

- Step 1 fails with `FATAL: remaining connection slots are reserved for roles with the SUPERUSER attribute`. The server refuses; it does not queue.
- In step 2 the 28th `app` connection fails the same way, but the superuser still gets in. Keep the reserved slots for operators who must log in during an incident.
- Each connection is a separate `postgres: app app ...` process. `ps` shows ~140 MB RSS each, but most of that is shared buffers counted again in every process. `RssAnon`, the private part, is a few MB for an idle backend and grows with `work_mem` while sorting or hashing.
- Size the total, not one pool: 6 app instances × a pool of 10 = 60 connections, already twice this server's limit.
