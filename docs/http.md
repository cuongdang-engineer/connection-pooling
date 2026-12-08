# HTTP Client Connection Pool

> HTTP keep-alive lets one TCP + TLS connection carry many requests. The pool keeps those connections **per route** (scheme + host + port) and limits them in total and per route. The classic bug is reusing a connection the server already closed.

![HTTP connection pool animation](../assets/http.gif)

## TL;DR

- Two limits: **max total** and **max per route**. The per-route default is often tiny (Apache HC5: 5).
- The response body must be **fully consumed or closed**, or the connection is never reused.
- Evict idle connections **before** the server or load balancer closes them.

## Problem without a pool

| Cost | Why it hurts |
| --- | --- |
| Handshake per request | DNS + TCP (1 RTT) + TLS (1–2 RTT) + TCP slow start on each call |
| CPU on both sides | TLS key exchange per request |
| Client ports | High RPS leaves thousands of sockets in `TIME_WAIT` → ephemeral port exhaustion |
| Server load | Handshake storms on the downstream service and its LB |

## How the pool solves it

1. Find the pool for the **route** of the request.
2. Lease an idle connection; if it was idle longer than `validateAfterInactivity`, check it first.
3. No idle connection, and under both `maxPerRoute` and `maxTotal` → open a new one.
4. Otherwise wait up to the **connection request timeout**.
5. After the response body is consumed, the connection goes back as idle (if the server allows keep-alive).
6. A background task evicts **expired** (time-to-live) and **idle** connections.

**HTTP/2**: one connection carries many concurrent streams. Fewer connections are needed; the limit becomes the server's `SETTINGS_MAX_CONCURRENT_STREAMS` (often 100–128).

## Pros / Cons

| Pros | Cons |
| --- | --- |
| No handshake on most requests → lower latency | Stale connections: server/LB closes idle ones, the client reuses them and fails |
| Less CPU and fewer sockets | Per-route limits silently queue calls to a hot downstream |
| Caps concurrency per downstream (bulkhead) | Long-lived connections stick to the same backends behind an L4 LB → uneven load |
| | Long-lived connections ignore DNS changes (blue/green, LB scaling) until recycled |

## Defaults by client

| Client | Pool defaults |
| --- | --- |
| Apache HttpClient 5 | `maxTotal` 25, `maxPerRoute` 5 |
| Apache HttpClient 4.x | `maxTotal` 20, `maxPerRoute` 2 |
| OkHttp | Pool keeps 5 idle connections for 5 min; `Dispatcher` (async calls) allows 64 requests, 5 per host |
| Reactor Netty (Spring `WebClient`) | `maxConnections` = max(CPU cores, 8) × 2; `pendingAcquireTimeout` 45 s; pending queue = 2 × max connections |
| JDK `HttpURLConnection` (`RestTemplate` default) | Keep-alive cache, `http.maxConnections` = 5 idle per destination |

Common **server-side idle timeouts**: Nginx `keepalive_timeout` 75 s, AWS ALB 60 s, Node.js `server.keepAliveTimeout` 5 s. Client idle eviction must be **shorter than the smallest one on the path**.

## Sizing

- **Per route**: `peak requests/s to that host × average latency (s)` (Little's Law). 200 req/s × 100 ms = 20 → `maxPerRoute` ≈ 25–30.
- **Total**: sum of all routes, plus headroom.
- One client (or connection manager) **per critical downstream** works as a bulkhead: a slow service cannot use up connections meant for others.

## Points to care about

- [ ] **Always consume or close the response** (`EntityUtils.consume`, try-with-resources on the response, OkHttp `response.close()`).
- [ ] **Raise per-route limits** for hot downstreams; the defaults are low.
- [ ] **Three timeouts**: connect, connection request (pool wait), response/socket, plus an overall deadline.
- [ ] **Stale connections**: idle eviction < server keep-alive timeout, `validateAfterInactivity`, and retry **idempotent** requests once on `NoHttpResponseException`.
- [ ] **Time-to-live** (e.g. 5 min) to follow DNS changes and rebalance behind load balancers.
- [ ] **One shared client** (singleton bean). Creating a client per request means no reuse and leaked pools.
- [ ] **Spring**: the default `RestTemplate` uses `HttpURLConnection`. Configure an Apache HC5 or JDK `HttpClient` request factory with explicit limits.
- [ ] **Proxies**: requests through a proxy are a different route with their own limit.

## Common errors

| Error | Likely cause | Fix |
| --- | --- | --- |
| `ConnectionRequestTimeoutException` (HC5) / `ConnectionPoolTimeoutException: Timeout waiting for connection from pool` (HC4) | Route or total limit reached, slow downstream, unconsumed bodies | Consume bodies, raise `maxPerRoute`, add a bulkhead |
| `NoHttpResponseException: … failed to respond` | Reused a connection the server had closed | Idle eviction, validation, retry idempotent calls |
| `PoolAcquireTimeoutException` / `PoolAcquirePendingLimitException` (Reactor Netty) | Pool full for 45 s, or pending queue full | Raise `maxConnections`, fix the slow downstream |
| `PrematureCloseException: Connection prematurely closed BEFORE response` (Reactor Netty) | Server closed an idle connection | `maxIdleTime` below the server timeout |

## Metrics to watch

Leased, available, pending and max connections per route, plus pool wait time. Apache HC5: `PoolStats` / Micrometer `httpcomponents.httpclient.pool.*`. Reactor Netty: `reactor.netty.connection.provider.*` (active, idle, pending connections).

## Example (Apache HttpClient 5)

```java
var connectionManager = PoolingHttpClientConnectionManagerBuilder.create()
        .setMaxConnTotal(200)
        .setMaxConnPerRoute(50)
        .setDefaultConnectionConfig(ConnectionConfig.custom()
                .setConnectTimeout(Timeout.ofSeconds(2))
                .setSocketTimeout(Timeout.ofSeconds(5))
                .setValidateAfterInactivity(TimeValue.ofSeconds(10))
                .setTimeToLive(TimeValue.ofMinutes(5))
                .build())
        .build();

var httpClient = HttpClients.custom()
        .setConnectionManager(connectionManager)
        .setDefaultRequestConfig(RequestConfig.custom()
                .setConnectionRequestTimeout(Timeout.ofSeconds(1))
                .build())
        .evictExpiredConnections()
        .evictIdleConnections(TimeValue.ofSeconds(30))
        .build();
```
