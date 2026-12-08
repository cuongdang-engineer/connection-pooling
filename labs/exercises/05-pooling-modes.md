# Lab 05. Session vs transaction pooling

Setup: `postgres`, `client`, `pgbouncer`

`session1` and `tx1` both have one server connection. `session1` gives it to a client until the client disconnects; `tx1` takes it back after every transaction.

Open two terminals, A and B, each with:

```bash
docker compose exec client psql -h pgbouncer -p 6432 tx1
```

## Steps

1. Session state leaks between clients. In A:

   ```sql
   SET statement_timeout = '1ms';
   ```

   In B:

   ```sql
   SHOW statement_timeout;
   SELECT pg_sleep(0.1);
   ```

   Then in A:

   ```sql
   RESET statement_timeout;
   ```

2. Session locks leak too. In A:

   ```sql
   SELECT pg_advisory_lock(42);
   ```

   In B:

   ```sql
   SELECT pg_advisory_unlock(42);
   ```

3. Restart PgBouncer to drop the dirty server connection:

   ```bash
   docker compose restart pgbouncer
   ```

4. Repeat with `session1` in both terminals. Run `SELECT 1;` in A, then `SELECT 1;` in B, then quit A with `\q`.

## Observe

- Step 1: B shows `1ms` and gets `canceling statement due to statement timeout`. A's `SET` stayed on the server connection, and B got the same connection.
- Step 2: B's unlock returns `t`. B released a lock it never took; A thinks it still holds it.
- In transaction mode, keep session state inside the transaction (`SET LOCAL`, `pg_advisory_xact_lock`) or set it per role: `ALTER ROLE app SET statement_timeout = '5s'`. SQL `PREPARE`, `LISTEN` and temporary tables have the same problem.
- Step 4: B's `SELECT 1` hangs until A quits. Session mode is safe for session state but gives no sharing: one client per server connection, the same limit as no pooler.
