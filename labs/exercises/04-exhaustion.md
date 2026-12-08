# Lab 04. Pool exhaustion and queueing

Setup: `postgres`, `client`, `pgbouncer` · Script: [slow.sql](../scripts/slow.sql)

Every query holds a connection for 1 second (`SELECT pg_sleep(1)`). 50 clients share `pool10`.

## Steps

1. Run the slow queries for 20 seconds, with a progress line every 5 seconds:

   ```bash
   docker compose exec client pgbench -h pgbouncer -p 6432 -n -P 5 -f /scripts/slow.sql -c 50 -j 4 -T 20 pool10
   ```

2. While it runs, look at the pool twice:

   ```bash
   docker compose exec client psql -h pgbouncer -p 6432 pgbouncer -c 'SHOW POOLS'
   ```

3. Make PgBouncer give up on clients that wait more than 2 seconds, then run step 1 again:

   ```bash
   docker compose exec client psql -h pgbouncer -p 6432 pgbouncer -c 'SET query_wait_timeout = 2'
   ```

4. Put the timeout back:

   ```bash
   docker compose exec client psql -h pgbouncer -p 6432 pgbouncer -c 'SET query_wait_timeout = 120'
   ```

## Observe

- Throughput is ~10 tps: pool size ÷ hold time = 10 ÷ 1 s. More clients do not change it.
- After the first 5 seconds every progress line shows `lat 5016 ms`, of which 4 s is waiting for a connection. Little's law: 50 clients = 10 tps × 5 s.
- `SHOW POOLS` shows `cl_active 10`, `cl_waiting 40`, `sv_active 10`.
- With `query_wait_timeout = 2`, 20 of the 50 clients fail with `FATAL: query_wait_timeout` and pgbench aborts them. The 30 left settle at `lat 3012 ms` (30 ÷ 10 tps), and throughput stays at 10 tps. Failing fast frees the caller; waiting forever ties up its threads too. HikariCP's `connectionTimeout` is the same idea ([Lab 07](07-hikaricp.md)).
- Read latency from the `-P` lines, not the final `latency average`: without `-P` pgbench works that number out from run time and client count, aborted clients included, so it still says ~5 s.
- The fix for exhaustion is shorter hold time (faster queries, no remote calls inside a transaction), not a bigger pool.
