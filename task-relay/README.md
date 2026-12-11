# TaskRelay

A small durable background job runner that you can inspect from two terminal windows. It runs safe, built-in tasks, retries transient failures, and recovers work from a stopped worker. Java 21+, no dependencies, database server, shell execution, or internet access.

## Try it

From this folder:

```sh
java TaskRelay.java enqueue hash "Hello from TaskRelay" --key first-hash
java TaskRelay.java worker --once
java TaskRelay.java list
```

The first command prints a job ID. Run `java TaskRelay.java status <id>` with that ID to look up the recorded SHA-256 result. Enqueue the same request with the same key to get the original ID instead of a second job. Reusing a key for different work produces an error.

### Watch a retry

```sh
java TaskRelay.java enqueue flaky 2 --key retry-demo --attempts 3
java TaskRelay.java worker
```

The first two attempts fail on purpose. The third succeeds, and the worker stays open waiting for more jobs. Use Ctrl+C to stop it. In another terminal, use `java TaskRelay.java list` to inspect the queue.

### Watch crash recovery

1. In one terminal, enqueue `delay 10000`, start `java TaskRelay.java worker --once --lease-ms 1200`, then stop the worker after it prints `CLAIMED`.
2. After the lease expires, start `java TaskRelay.java worker` with the default lease. This process returns the expired job to the queue and retries it after a short backoff.
3. Use `list` or `status` to verify the second attempt. If a job runs out of attempts, it moves to **DEAD**.

The default store is `.taskrelay/`. Pass `--store other-folder` **before** the command to use a separate queue, for example `java TaskRelay.java --store demo-queue list`.

## Design

```text
enqueue -> QUEUED -> RUNNING -> SUCCEEDED
                     | |
 transient error ----+ +---- expired lease
                     |
              retry or DEAD
```

- **Durable state:** jobs live in a versioned local snapshot. Updates write and flush a temporary file, then replace the snapshot atomically. The filesystem must support file locks and atomic replacement; TaskRelay reports a storage error otherwise.
- **Multiple processes:** a file lock serializes read/modify/write transactions. A worker claims under the lock, then executes outside it. The lease and its token prevent an old worker from committing over a newer claim.
- **Bounded retries:** a failed or expired attempt consumes one attempt and schedules exponential backoff. Exhausted jobs remain visible in the dead state.
- **Delivery guarantees:** a job may run again if the first worker dies after doing the work, so this is **at-least-once**, not exactly-once. The built-in tasks are side-effect free. For a production worker, an external side effect would need its own idempotency strategy.
- **Scope:** this is a single-host portfolio demo for a local filesystem, not a distributed queue. Use a lease longer than the task during ordinary operation. There is no automatic history pruning; use separate store directories for separate runs.

## Tests

```sh
python test_taskrelay.py
```

The tests run the actual Java CLI in fresh directories. They cover idempotency, retry and dead-letter behavior, five workers racing for one claim, killing a worker mid-task, stale outcomes, and invalid arguments. Requires Python 3 and Java 21 or newer; no Python packages.
