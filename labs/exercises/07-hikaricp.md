# Lab 07. HikariCP: timeouts, leaks, dead connections

Setup: `postgres`, `hikari` · Code: [PoolLab.java](../java/src/main/java/labs/PoolLab.java)

The `hikari` service runs a small Java program with HikariCP 6 and the PostgreSQL driver. The first run downloads Maven dependencies into the `maven-cache` volume.

## Steps

1. Pool exhaustion: a pool of 3, `connectionTimeout` 2 s, 5 workers each holding a connection for 5 s:

   ```bash
   docker compose run --rm hikari -Dexec.args=exhaust
   ```

2. Leak detection: `leakDetectionThreshold` 2 s, one connection borrowed and closed only after 4 s:

   ```bash
   docker compose run --rm hikari -Dexec.args=leak
   ```

3. Dead connection: the server kills the pool's backend with `pg_terminate_backend`, then the program borrows again:

   ```bash
   docker compose run --rm hikari -Dexec.args=broken
   ```

## Observe

- Exhaust: workers 1–3 get a connection at once. Workers 4 and 5 fail after ~2 s with `Connection is not available, request timed out after 2003ms (total=3, active=3, idle=0, ...)`. Hikari never opens more than `maximumPoolSize`; callers wait, then fail.
- Leak: after 2 s Hikari logs `Connection leak detection triggered` with the stack trace of the `getConnection()` call that never closed. When it is closed: `Previously reported leaked connection ... was returned to the pool (unleaked)`. Leak detection only reports; it does not take the connection back.
- Broken: `Failed to validate connection ... (This connection has been closed.)`, then the next borrow gets a new backend pid. Hikari checks an idle connection before handing it out (if it was not used in the last 500 ms), drops dead ones and opens a replacement, so the caller never sees the error.
- Set `maxLifetime` a few seconds shorter than any idle timeout in front of the database (firewall, load balancer, PgBouncer `server_lifetime`), so Hikari retires connections before something else cuts them.
