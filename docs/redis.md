# Redis Connection Pool

> Redis executes commands one at a time, so the network round trip dominates. Clients either **multiplex** many callers onto one connection or **pool** dedicated connections. Know which model your client uses.

![Redis connection animation](../assets/redis.gif)

## TL;DR

- **Multiplexed** (Lettuce, Redisson): one thread-safe connection, commands from many threads are pipelined and replies come back in order.
- **Pooled** (Jedis, redis-py, go-redis): each caller borrows a connection exclusively.
- Blocking commands, transactions and Pub/Sub need a **dedicated** connection, never the shared one.

## Problem without reuse

| Cost | Why it hurts |
| --- | --- |
| Connect latency | TCP (+ TLS) + `AUTH`/`HELLO` + `SELECT` before every command, often more than the command itself (~sub-ms) |
| Server memory | Every client has input/output buffers; `maxclients` defaults to 10,000 |
| Client ports | Open/close per command leaves sockets in `TIME_WAIT` |

## How each model solves it

**Multiplexed connection**

1. All threads write commands to the same socket without waiting for replies (implicit pipelining).
2. Redis replies in the order it received commands on that connection.
3. The client matches replies to callers with a FIFO queue.

**Connection pool**

1. A caller borrows a connection, runs its commands, and returns it.
2. While borrowed, the connection is exclusive, so connection state (`MULTI`, `WATCH`, `SELECT`, blocking `BLPOP`, `SUBSCRIBE`) stays isolated.
3. With no idle connection, callers wait up to `max-wait`.

## Pros / Cons

| Model | Pros | Cons |
| --- | --- | --- |
| Multiplexed | Very few connections; high throughput through pipelining; nothing to size | Head-of-line blocking: a big value or slow reply delays every caller on that socket. Cannot carry blocking commands, transactions or Pub/Sub |
| Pooled | Isolation per caller; supports blocking commands and transactions; parallel sockets | `instances × poolSize × nodes` connections; pool exhaustion and waiting; needs tuning |

## Key settings

| Setting | Default | Guidance |
| --- | --- | --- |
| `spring.data.redis.timeout` (command timeout) | Lettuce: 60 s | Set to e.g. 500 ms–2 s, or a stuck Redis blocks threads for a minute |
| `spring.data.redis.lettuce.pool.enabled` | on if `commons-pool2` is present | The pool is used for **dedicated** connections (blocking ops, transactions). Normal commands still use the shared connection |
| `…pool.max-active` | 8 | Peak concurrent dedicated connections |
| `…pool.max-idle` / `min-idle` | 8 / 0 | Keep `min-idle` > 0 if you always have blocking consumers |
| `…pool.max-wait` | -1 (**wait forever**) | Always set it (e.g. 200 ms–1 s) |
| Jedis `JedisPoolConfig` | `maxTotal` 8, `maxIdle` 8, `minIdle` 0, `maxWait` -1 | Same rules: set `maxWait`, size `maxTotal` |
| Server `maxclients` | 10,000 | Hard cap for all clients together |
| Server `timeout` | 0 (never close idle) | If you set it, client idle eviction must be shorter |

## Sizing

- **Multiplexed**: start with **one connection per Redis node**. Add more only when one socket or client I/O thread is saturated.
- **Pooled**: `size ≈ peak ops/s × average latency (s)` (Little's Law) **+ one connection per blocking consumer** (each `BLPOP` loop pins one).
- **Budget**: `app instances × pool max × nodes` (in Cluster, per master node, plus replicas if you read from them) well below `maxclients`.

## Points to care about

- [ ] **Never** send `BLPOP`/`BRPOP`/`XREAD BLOCK`/`WAIT`, `MULTI`/`EXEC`/`WATCH` or `SUBSCRIBE` on the shared multiplexed connection. Spring Data Redis routes them to a dedicated connection; raw Lettuce code must do it itself.
- [ ] **Set `max-wait`** and the **command timeout**. Both defaults block for a long time or forever.
- [ ] **Slow commands block Redis itself** (`KEYS`, huge `HGETALL`, `LRANGE 0 -1`). A pool cannot fix that; use `SCAN` and keep values small.
- [ ] **Pub/Sub** needs its own connection (`RedisMessageListenerContainer`).
- [ ] **Release Jedis connections** with try-with-resources, or the pool leaks.
- [ ] **Cluster**: enable Lettuce topology refresh (periodic + adaptive) so failover is detected; connections are per node.
- [ ] **Outage behaviour**: Lettuce queues commands while reconnecting (unbounded by default). Bound it with `ClientOptions.requestQueueSize` or reject with `disconnectedBehavior(REJECT_COMMANDS)`.
- [ ] **Idle timeouts** in cloud LBs/NAT can drop quiet connections; enable TCP keepalive on the client.

## Common errors

| Error | Likely cause | Fix |
| --- | --- | --- |
| `JedisException: Could not get a resource from the pool` / `NoSuchElementException: Timeout waiting for idle object` | Pool exhausted or connections not returned | try-with-resources, size the pool, set `maxWait` |
| `RedisCommandTimeoutException: Command timed out after …` (Lettuce) | Slow command, big payload blocking the shared socket, network issue | Check `SLOWLOG`, find big keys, split traffic |
| `ERR max number of clients reached` | Sum of all clients ≥ `maxclients` | Smaller pools, multiplexing, fewer instances |
| All threads hang after a `BLPOP` | Blocking command on the shared connection | Move it to a dedicated/pooled connection |

## Metrics to watch

Server: `INFO clients` → `connected_clients`, `blocked_clients`; `INFO stats` → `rejected_connections`; `SLOWLOG`. Client: command latency (`lettuce.command.completion`), pool active/idle/waiters.

## Example (Spring Boot + Lettuce)

```yaml
spring:
  data:
    redis:
      timeout: 1s
      connect-timeout: 2s
      lettuce:
        pool:
          enabled: true
          max-active: 16
          max-idle: 16
          min-idle: 2
          max-wait: 500ms
```
