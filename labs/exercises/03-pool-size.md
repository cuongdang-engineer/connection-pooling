# Lab 03. Pool size vs throughput

Setup: `postgres`, `client`, `pgbouncer` · Run [Lab 01](01-connection-cost.md) step 1 first

PgBouncer exposes the same `app` database under several names with a fixed pool size each: `pool2`, `pool10`, `pool20`. 100 clients share whichever pool they connect to.

## Steps

1. Check how many CPUs the database container sees:

   ```bash
   docker compose exec postgres nproc
   ```

2. Send 100 clients straight to PostgreSQL:

   ```bash
   docker compose exec client pgbench -S -c 100 -j 4 -T 5
   ```

3. Send the same 100 clients through each pool and write down tps and average latency:

   ```bash
   docker compose exec client pgbench -h pgbouncer -p 6432 -S -c 100 -j 4 -T 15 pool2
   ```

   ```bash
   docker compose exec client pgbench -h pgbouncer -p 6432 -S -c 100 -j 4 -T 15 pool10
   ```

   ```bash
   docker compose exec client pgbench -h pgbouncer -p 6432 -S -c 100 -j 4 -T 15 pool20
   ```

4. Run `pool20` again and, while it runs, look at the pool and at CPU use per container:

   ```bash
   docker compose exec client psql -h pgbouncer -p 6432 pgbouncer -c 'SHOW POOLS'
   ```

   ```bash
   docker stats --no-stream
   ```

## Observe

| Pool | tps | Average latency |
|---|---|---|
| Direct, 100 connections | refused | |
| `pool2` | ~19,800 | 5.0 ms |
| `pool10` | ~62,300 | 1.6 ms |
| `pool20` | ~72,100 | 1.4 ms |

Measured with 5 CPUs; your numbers will differ.

- Step 2 fails: 100 connections do not fit in `max_connections=30`. Through PgBouncer all 100 clients are served by at most 20 server connections.
- From 2 to 10 connections tps triples; from 10 to 20 it gains only ~15%.
- `SHOW POOLS` shows about 37 `cl_active`, 63 `cl_waiting` and only ~15 `sv_active` of the 20: clients queue in PgBouncer, not in PostgreSQL.
- `docker stats` shows PgBouncer at ~100% CPU and PostgreSQL at ~250% of 500%. PgBouncer runs on one thread, so here it is the bottleneck, not the database. At this rate you would run several PgBouncer processes (`so_reuseport`) before you add server connections.
- Start from a small pool, about 2 × CPU cores of the database, and grow it only while tps still rises and the database still has CPU to spare.
- PgBouncer closes server connections idle for 10 seconds (`server_idle_timeout = 10` in this lab, 600 by default). Idle connections still count against `max_connections`: with the default, the 30 left open by `pool10` and `pool20` would lock everyone else out for 10 minutes.
