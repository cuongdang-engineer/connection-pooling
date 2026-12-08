# Lab 01. The cost of a new connection

Setup: `postgres`, `client`

Every PostgreSQL connection costs a TCP handshake, SCRAM authentication and a new server process. A pool pays that once and reuses the connection.

## Steps

1. Create the pgbench tables (scale 10, about 1 million rows):

   ```bash
   docker compose exec client pgbench -i -s 10 -q
   ```

2. Reuse 10 connections for 15 seconds, the way a pool does:

   ```bash
   docker compose exec client pgbench -S -c 10 -j 2 -T 15
   ```

3. Open a new connection for every transaction with `-C`, the way code without a pool does:

   ```bash
   docker compose exec client pgbench -S -C -c 10 -j 2 -T 15
   ```

4. Same as step 3, but from inside the server container over `localhost`, where `pg_hba.conf` trusts the connection and skips the password check:

   ```bash
   docker compose exec postgres pgbench -h localhost -U app -S -C -c 10 -j 2 -T 10 app
   ```

## Observe

| Run | tps | Connection time |
|---|---|---|
| Reused connections | ~90,000 | 40 ms once at start |
| New connection, SCRAM | ~250 | ~8 ms each |
| New connection, no password | ~1,200 | ~1.6 ms each |

Measured on a 5-CPU Docker VM; your numbers will differ, the ratio will not.

- The query itself takes ~0.1 ms. With `-C` almost all the time goes into connecting, and throughput drops by more than 300×.
- SCRAM authentication alone costs several milliseconds: it hashes the password thousands of times on purpose.
- Even without a password, starting a backend process costs far more than the query.
