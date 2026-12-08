# Connection Pooling

Concise engineering notes on connection pooling for **databases, Redis, S3 and HTTP clients**: how each pool works, pros and cons, and what to watch in production. Each note has an animated diagram made with GSAP.

| Note | Animation |
| --- | --- |
| [Database](docs/database.md) | <img src="assets/database.gif" width="360" alt="Database pool"> |
| [Redis](docs/redis.md) | <img src="assets/redis.gif" width="360" alt="Redis pool"> |
| [S3](docs/s3.md) | <img src="assets/s3.gif" width="360" alt="S3 pool"> |
| [HTTP](docs/http.md) | <img src="assets/http.gif" width="360" alt="HTTP pool"> |

## What a connection pool is

Opening a connection costs round trips (TCP, TLS, auth) and resources on both ends. A pool **opens connections once, lends them to callers, takes them back and reuses them**. When all are busy, new callers **wait** for a bounded time instead of opening more.

```mermaid
stateDiagram-v2
    [*] --> Idle: open (handshake once)
    Idle --> InUse: borrow
    InUse --> Idle: release
    InUse --> Leaked: never released
    Idle --> Closed: idle timeout / max lifetime / failed check
    Closed --> [*]
```

## Comparison

| | Database | Redis | S3 | HTTP |
| --- | --- | --- | --- | --- |
| What is pooled | JDBC connections | TCP connections (or one multiplexed one) | HTTPS keep-alive connections in the SDK | HTTP keep-alive connections per route |
| Typical Java library | HikariCP | Lettuce (multiplexed), Jedis (pooled) | AWS SDK v2 Apache / Netty / CRT client | Apache HttpClient 5, OkHttp, Reactor Netty |
| Default max | 10 | Lettuce: 1 shared; pool 8 | 50 | HC5: 25 total, 5 per route |
| Real limit | DB `max_connections`, DB CPU | Single-threaded server, `maxclients` | Per-prefix request rate, bandwidth | Downstream capacity, LB idle timeout |
| #1 failure | Long transactions → pool exhausted | Blocking command on shared connection | Unclosed response stream → leak | Reusing a connection the server closed |

## Rules that apply to every pool

1. **Size with Little's Law**: `connections ≈ peak requests/s × average hold time (s)`, plus headroom. Bigger is not better.
2. **Multiply by instances**: `app instances × pool size` must fit what the server accepts.
3. **Bound the wait**: set an acquire timeout and fail fast; never wait forever.
4. **Always release**: try-with-resources, consume or close response bodies.
5. **Hold briefly**: never do slow I/O while holding a connection from another pool.
6. **Evict before the other side does**: idle eviction and max lifetime shorter than server, LB, NAT or firewall idle timeouts.
7. **Bulkhead**: separate pools for workloads or downstreams that must not starve each other.
8. **Measure**: active, idle, pending, acquire time and timeouts. Sustained `pending > 0` means the pool is the bottleneck, or something holds connections too long.

## Repository layout

```text
.
├── README.md              overview and comparison
├── docs/                  one note per pool type
├── assets/                exported GIFs used by the notes
└── animations/            GSAP source and the GIF exporter
    ├── shared/kit.css     shared styles
    ├── shared/kit.js      shared GSAP helpers (slots, packets, captions)
    ├── database.html
    ├── redis.html
    ├── s3.html
    ├── http.html
    └── export.mjs         renders each page frame by frame to assets/<name>.gif
```

## Regenerate the animations

Needs Node.js and Google Chrome. Open any `animations/*.html` in a browser to preview the looping animation.

```bash
cd animations && npm install
```

```bash
npm run export
```

```bash
npm run export -- redis
```

The exporter pauses the GSAP timeline, seeks it frame by frame, screenshots the stage with headless Chrome and encodes a looping GIF (15 fps by default, change with `FPS=20`). Set `CHROME_PATH` if Chrome is not in the default macOS location.

## Adding a new note

Copy [docs/TEMPLATE.md](docs/TEMPLATE.md), add `animations/<name>.html` using `shared/kit.js`, and run the exporter.
