# Lab 06. Idle in transaction

Setup: `postgres`, `client`, `pgbouncer` for step 3 · Script: [activity.sql](../scripts/activity.sql)

A transaction that is opened and never finished keeps its connection busy, even while the client does nothing.

## Steps

1. In terminal A, open a transaction and leave it open:

   ```bash
   docker compose exec client psql
   ```

   ```sql
   BEGIN;
   SELECT 1;
   ```

2. In terminal B, look at the server sessions:

   ```bash
   docker compose exec client psql -f /scripts/activity.sql
   ```

3. Do the same through the one-connection pool `tx1`: run `BEGIN; SELECT 1;` in `psql -h pgbouncer -p 6432 tx1` in A, then `SELECT 1;` in another `tx1` session in B.

4. Let the server close forgotten transactions. Quit both sessions, then:

   ```bash
   docker compose exec client psql -c "ALTER ROLE app SET idle_in_transaction_session_timeout = '3s'"
   ```

   Open a new session, run `BEGIN; SELECT 1;`, wait 5 seconds, then run `SELECT 2;`.

5. Remove the setting:

   ```bash
   docker compose exec client psql -c "ALTER ROLE app RESET idle_in_transaction_session_timeout"
   ```

## Observe

- Step 2 shows A as `idle in transaction`, and `xact_age` keeps growing.
- Step 3: B waits. In transaction mode PgBouncer cannot take the connection back until A commits or rolls back, so one stuck transaction costs a whole pool slot.
- Step 4: `FATAL: terminating connection due to idle-in-transaction timeout`. The server ends the session and frees the connection.
- A long open transaction also holds back `VACUUM` and keeps its row locks. Common causes are a missing `commit` on an error path and a remote call made inside `@Transactional`.
