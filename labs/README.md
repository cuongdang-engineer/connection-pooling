# Connection Pooling Labs

Hands-on exercises with PostgreSQL 17, PgBouncer and HikariCP. Everything runs in Docker; no local database or Java needed.

## Setup

Run every command from this `labs/` folder.

| Service | What it is | Address |
|---|---|---|
| `postgres` | PostgreSQL 17, `max_connections=30`, 3 reserved for superusers | `localhost:5432` |
| `client` | Same image, used for `psql` and `pgbench`; logs in as `app` by default | inside Docker |
| `pgbouncer` | PgBouncer 1.26 with the pools below; closes server connections idle for 10 s | `localhost:6432` |
| `hikari` | Gradle + Java 25 running [PoolLab.java](java/src/main/java/labs/PoolLab.java) | on demand |

Start:

```bash
docker compose up -d
```

Stop and remove everything, data included:

```bash
docker compose down -v
```

Logins: `app` / `app` for the `app` database, `postgres` / `postgres` for the superuser.

PgBouncer databases, all pointing at the same `app` database:

| Name | Pool size | Mode |
|---|---|---|
| `app` | 10 | transaction |
| `pool2`, `pool10`, `pool20` | 2, 10, 20 | transaction |
| `session1` | 1 | session |
| `tx1` | 1 | transaction |
| `pgbouncer` | admin console: `SHOW POOLS`, `SHOW CLIENTS`, `SET ...` | |

## Exercises

| # | Lab | Uses | You will see |
|---|---|---|---|
| 01 | [The cost of a new connection](exercises/01-connection-cost.md) | postgres | ~90,000 tps reused vs ~250 tps with a new connection each time |
| 02 | [Server limits](exercises/02-server-limits.md) | postgres | `max_connections` refuses, a process per connection, reserved superuser slots |
| 03 | [Pool size vs throughput](exercises/03-pool-size.md) | pgbouncer | 100 clients on 2, 10, 20 connections; tps triples, then PgBouncer's one CPU caps it |
| 04 | [Pool exhaustion and queueing](exercises/04-exhaustion.md) | pgbouncer | tps = pool ÷ hold time; 5 s latency by Little's law; `query_wait_timeout` |
| 05 | [Session vs transaction pooling](exercises/05-pooling-modes.md) | pgbouncer | `SET` and advisory locks leak to another client |
| 06 | [Idle in transaction](exercises/06-idle-in-transaction.md) | postgres, pgbouncer | A forgotten `BEGIN` holds a slot; `idle_in_transaction_session_timeout` |
| 07 | [HikariCP](exercises/07-hikaricp.md) | hikari | `connectionTimeout`, leak detection, dead connection replaced |

## Files

| File | Used in |
|---|---|
| [docker-compose.yml](docker-compose.yml) | all |
| [initdb/01-app.sql](initdb/01-app.sql) | creates the `app` role and database on first start |
| [pgbouncer/pgbouncer.ini](pgbouncer/pgbouncer.ini), [pgbouncer/userlist.txt](pgbouncer/userlist.txt) | 03–06 |
| [scripts/slow.sql](scripts/slow.sql) | 04 |
| [scripts/activity.sql](scripts/activity.sql) | 06 |
| [java/](java/) | 07 |
