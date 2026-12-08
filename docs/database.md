# Database Connection Pool

> Keep a small, fixed set of open DB connections and lend them to threads. The pool size is bound by what the **database** can handle, not by how many app threads you have.

![Database connection pool animation](../assets/database.gif)

## TL;DR

- Opening a DB connection is expensive on both sides: network round trips + TLS + authentication on the client, a new process (PostgreSQL) or thread (MySQL) on the server.
- A pool opens connections once, lends them out, takes them back, and makes extra callers **wait** instead of opening more.
- A small pool with short transactions beats a big pool with long ones.

## Problem without a pool

| Cost | Why it hurts |
| --- | --- |
| Connect latency | TCP handshake + TLS handshake + auth (SCRAM in PostgreSQL adds round trips) on every request |
| Server resources | PostgreSQL forks one backend process per connection; MySQL uses one thread per connection. Each one costs memory and context switches |
| No back-pressure | A traffic spike opens connections until `max_connections` is hit, then everyone fails |
| Client ports | Rapid open/close leaves sockets in `TIME_WAIT` and can exhaust ephemeral ports |

## How the pool solves it

1. **Warm up**: open `minimumIdle` connections at startup, paying the handshake once.
2. **Borrow**: `getConnection()` hands out an idle connection, so the request only pays for the query.
3. **Return**: `connection.close()` gives it back to the pool instead of closing the socket. The pool resets changed state (auto-commit, isolation level, read-only, catalog/schema).
4. **Grow or wait**: no idle connection and `total < maximumPoolSize` → open a new one; otherwise wait up to `connectionTimeout`, then throw.
5. **Maintain**: ping idle connections (`keepaliveTime`), close idle extras (`idleTimeout`), and replace every connection before `maxLifetime`.

## Pros / Cons

| Pros | Cons |
| --- | --- |
| No handshake on the request path | Idle connections still use DB memory |
| Caps load on the DB and gives back-pressure | Each app instance has its own pool: `instances × poolSize` can exceed `max_connections` when autoscaling |
| Reuses per-connection server caches (prepared statements) | Wrong size: too small → queueing, too big → DB CPU/lock contention |
| Fails fast with a clear timeout | Session state (`SET`, temp tables, advisory locks) can leak to the next borrower |
| | Connections can go stale after failover, firewall or NAT idle timeouts |

## Key settings (HikariCP)

| Setting | Default | Guidance |
| --- | --- | --- |
| `maximumPoolSize` | 10 | Size from the DB's capacity (see Sizing), not from thread count |
| `minimumIdle` | = `maximumPoolSize` | Keep equal: a fixed-size pool avoids connect spikes under load |
| `connectionTimeout` | 30 s | Lower it (e.g. 1–5 s) so requests fail fast instead of piling up |
| `maxLifetime` | 30 min | A bit shorter than any limit imposed by the DB, proxy or network |
| `keepaliveTime` | 2 min | Must be less than `maxLifetime`; keeps idle connections alive through firewalls/NAT |
| `idleTimeout` | 10 min | Only applies when `minimumIdle < maximumPoolSize` |
| `leakDetectionThreshold` | 0 (off) | Set it (e.g. 20 s) to log the stack trace of code that holds a connection too long |

## Sizing

- **Starting point** for the whole DB: `connections ≈ (DB CPU cores × 2) + effective disk spindles` (HikariCP "About Pool Sizing"). Split it across app instances.
- **Budget**: `Σ(instances × maximumPoolSize) + admin + migrations + other services ≤ max_connections − reserved`.
- **Little's Law check**: `needed ≈ peak queries/s × average connection hold time (s)`. 500 q/s × 10 ms = 5 connections.
- **Pool-locking**: if one thread can hold several connections at once (e.g. nested `REQUIRES_NEW`), size ≥ `threads × (connectionsPerThread − 1) + 1`, or remove the nesting.
- Too many app instances for the DB → put **PgBouncer / RDS Proxy** in front instead of raising `max_connections`.

## Points to care about

- [ ] **Short transactions.** Never call HTTP, S3, a queue or `sleep` while holding a connection (inside `@Transactional`).
- [ ] **Spring `open-in-view`** is on by default and holds a connection for the whole web request. Set `spring.jpa.open-in-view=false`.
- [ ] **Always release.** Use try-with-resources or let Spring manage the connection.
- [ ] **Statement timeouts.** `connectionTimeout` only covers *getting* a connection. Set a query timeout too (`statement_timeout`, JDBC `socketTimeout`).
- [ ] **Separate pools per workload.** Batch/reporting jobs get their own pool so they cannot starve the API.
- [ ] **Failover and DNS.** Connections stay on the old host until recycled. Keep `maxLifetime` moderate and the JVM DNS cache TTL low (`networkaddress.cache.ttl`, e.g. 30–60 s).
- [ ] **Session state.** Avoid or reset `SET` variables, temp tables and advisory locks before returning the connection.
- [ ] **PgBouncer transaction mode** breaks session features: `SET`, `LISTEN`, advisory locks, and named prepared statements before PgBouncer 1.21.

## Common errors

| Error | Likely cause | Fix |
| --- | --- | --- |
| `SQLTransientConnectionException: HikariPool-1 - Connection is not available, request timed out after 30000ms` | Pool exhausted: slow queries, long transactions, leaks, or pool too small | Check `pending`/`active` metrics, enable leak detection, shorten transactions |
| `FATAL: sorry, too many clients already` (PostgreSQL) / `Too many connections` (MySQL) | Sum of all pools > `max_connections` | Smaller per-instance pools, or a proxy |
| `Communications link failure` / `This connection has been closed` | DB, firewall or LB dropped an idle connection | `maxLifetime` below that limit, enable `keepaliveTime` |
| `Apparent connection leak detected` | `leakDetectionThreshold` reached | Find code that never closes, or holds the connection during slow work |

## Metrics to watch

`hikaricp.connections.active`, `.idle`, `.pending`, `.timeout`, `.acquire` (time to borrow), `.usage` (time held). Alert on `pending > 0` for a sustained period and on any `timeout` increase.

## Example (Spring Boot)

```yaml
spring:
  datasource:
    hikari:
      maximum-pool-size: 10
      minimum-idle: 10
      connection-timeout: 3000
      max-lifetime: 1500000
      keepalive-time: 120000
      leak-detection-threshold: 20000
  jpa:
    open-in-view: false
```
