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

4. While a run is going, look at the pool from the PgBouncer admin console:

   ```bash
   docker compose exec client psql -h pgbouncer -p 6432 pgbouncer -c 'SHOW POOLS'
   ```

## Observe

- Step 2 fails: 100 connections do not fit in `max_connections=30`. Through PgBouncer all 100 clients are served by at most 20 server connections.
- Throughput rises from `pool2` to `pool10`, then flattens once the pool is larger than the CPUs can keep busy. Extra connections past that point only add context switching and lock contention.
- `SHOW POOLS` shows `cl_waiting` > 0: clients queue in PgBouncer, not in PostgreSQL.
- Start from a small pool, about 2 × CPU cores of the database, and grow it only while tps still rises.
