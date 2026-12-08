# Lab 04. Pool exhaustion and queueing

Setup: `postgres`, `client`, `pgbouncer` · Script: [slow.sql](../scripts/slow.sql)

Every query holds a connection for 1 second (`SELECT pg_sleep(1)`). 50 clients share `pool10`.

## Steps

1. Run the slow queries for 20 seconds:

   ```bash
   docker compose exec client pgbench -h pgbouncer -p 6432 -n -f /scripts/slow.sql -c 50 -j 4 -T 20 pool10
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
- Average latency is ~5 s, of which 4 s is waiting for a connection. Little's law: 50 clients = 10 tps × 5 s.
- `SHOW POOLS` shows `sv_active 10` and `cl_waiting` near 40.
- With `query_wait_timeout = 2`, waiting clients get `query_wait_timeout` errors and pgbench aborts them. Failing fast frees the caller; waiting forever ties up its threads too. HikariCP's `connectionTimeout` is the same idea ([Lab 07](07-hikaricp.md)).
- The fix for exhaustion is shorter hold time (faster queries, no remote calls inside a transaction), not a bigger pool.
