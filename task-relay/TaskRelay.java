import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.function.Function;

import static java.nio.file.StandardOpenOption.*;

/** A dependency-free queue for safe, repeatable local tasks. Requires Java 21+. */
public final class TaskRelay {
    enum State { QUEUED, RUNNING, SUCCEEDED, DEAD }
    static final int MAX_JOBS = 10_000;
    static final int MAX_INPUT = 512;
    static final long DEFAULT_LEASE = 15_000;
    static final long POLL = 100;
    static final String HEADER = "TASKRELAY-1";
    static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    static final Base64.Decoder DECODER = Base64.getUrlDecoder();
    record Job(String id, String kind, String input, String key, State state, int attempts,
               int maxAttempts, long ready, long leaseUntil, String token, String result) {
        Job claim(long now, long lease) {
            return new Job(id, kind, input, key, State.RUNNING, attempts + 1, maxAttempts,
                    ready, now + lease, UUID.randomUUID().toString(), "");
        }
        Job succeed(String value) {
            return new Job(id, kind, input, key, State.SUCCEEDED, attempts, maxAttempts, ready, 0, "", value);
        }
        Job fail(long now, String reason) {
            boolean exhausted = attempts >= maxAttempts;
            long delay = Math.min(5_000L, 200L << Math.min(Math.max(0, attempts - 1), 5));
            return new Job(id, kind, input, key, exhausted ? State.DEAD : State.QUEUED, attempts,
                    maxAttempts, exhausted ? now : now + delay, 0, "", reason);
        }
        String row() {
            return String.join("\t", id, kind, encode(input), encode(key), state.name(),
                    Integer.toString(attempts), Integer.toString(maxAttempts), Long.toString(ready),
                    Long.toString(leaseUntil), token, encode(result));
        }
        static Job parse(String line) {
            String[] x = line.split("\t", -1);
            if (x.length != 11) throw new IllegalArgumentException("Malformed job row");
            return new Job(x[0], x[1], decode(x[2]), decode(x[3]), State.valueOf(x[4]), Integer.parseInt(x[5]),
                    Integer.parseInt(x[6]), Long.parseLong(x[7]), Long.parseLong(x[8]), x[9], decode(x[10]));
        }
    }

    @FunctionalInterface interface Transaction<T> { T apply(LinkedHashMap<String, Job> jobs); }

    static final class Store {
        final Path folder, data, lock;
        Store(Path folder) throws IOException {
            this.folder = folder.toAbsolutePath().normalize();
            Files.createDirectories(this.folder);
            data = this.folder.resolve("jobs.tsv");
            lock = this.folder.resolve("queue.lock");
        }
        <T> T transaction(Transaction<T> run) throws IOException {
            try (var channel = FileChannel.open(lock, CREATE, WRITE); var held = channel.lock()) {
                var jobs = load();
                var before = new LinkedHashMap<>(jobs);
                T result = run.apply(jobs);
                if (!before.equals(jobs)) save(jobs);
                return result;
            }
        }
        LinkedHashMap<String, Job> load() throws IOException {
            var jobs = new LinkedHashMap<String, Job>();
            if (!Files.exists(data)) return jobs;
            if (Files.size(data) > 20_000_000) throw new IOException("Queue snapshot too large");
            var lines = Files.readAllLines(data, StandardCharsets.UTF_8);
            if (lines.isEmpty() || !lines.getFirst().equals(HEADER)) throw new IOException("Invalid queue header");
            for (int i = 1; i < lines.size(); i++) {
                try {
                    var entry = Job.parse(lines.get(i));
                    if (jobs.putIfAbsent(entry.id(), entry) != null) throw new IllegalArgumentException("Duplicate ID");
                } catch (IllegalArgumentException ex) {
                    throw new IOException("Invalid queue snapshot at line " + (i + 1), ex);
                }
            }
            return jobs;
        }
        void save(Map<String, Job> jobs) throws IOException {
            Path next = Files.createTempFile(folder, "jobs-", ".tmp");
            try {
                var contents = new StringBuilder(HEADER).append('\n');
                jobs.values().forEach(j -> contents.append(j.row()).append('\n'));
                try (var pending = FileChannel.open(next, WRITE, TRUNCATE_EXISTING)) {
                    var bytes = ByteBuffer.wrap(contents.toString().getBytes(StandardCharsets.UTF_8));
                    if (bytes.remaining() > 20_000_000) throw new IOException("Queue snapshot too large");
                    while (bytes.hasRemaining()) pending.write(bytes);
                    pending.force(true);
                }
                Files.move(next, data, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                // Directory fsync is unavailable on some platforms (such as Windows).
                try (var directory = FileChannel.open(folder, READ)) { directory.force(true); }
                catch (IOException | UnsupportedOperationException ignored) {}
            } finally { Files.deleteIfExists(next); }
        }
        Job add(String kind, String input, String key, int max) throws IOException {
            return transaction(jobs -> {
                if (!key.isEmpty()) {
                    for (Job existing : jobs.values()) if (existing.key().equals(key)) {
                        if (!existing.kind().equals(kind) || !existing.input().equals(input) || existing.maxAttempts() != max)
                            throw new IllegalArgumentException("Idempotency key already belongs to a different request");
                        return existing;
                    }
                }
                if (jobs.size() >= MAX_JOBS) throw new IllegalArgumentException("Queue full; use a new store directory");
                var job = new Job(UUID.randomUUID().toString(), kind, input, key, State.QUEUED, 0,
                        max, System.currentTimeMillis(), 0, "", "");
                jobs.put(job.id(), job);
                return job;
            });
        }
        Job claim(long lease) throws IOException {
            return transaction(jobs -> {
                long now = System.currentTimeMillis();
                jobs.replaceAll((id, j) -> j.state() == State.RUNNING && j.leaseUntil() <= now
                        ? j.fail(now, "Worker lease expired") : j);
                var next = jobs.values().stream().filter(j -> j.state() == State.QUEUED && j.ready() <= now)
                        .min(Comparator.comparingLong(Job::ready)).orElse(null);
                if (next == null) return null;
                var claimed = next.claim(now, lease);
                jobs.put(claimed.id(), claimed);
                return claimed;
            });
        }
        boolean finish(Job attempt, Function<Job, Job> change) throws IOException {
            return transaction(jobs -> {
                var current = jobs.get(attempt.id());
                if (current == null || current.state() != State.RUNNING ||
                    current.leaseUntil() <= System.currentTimeMillis() || !attempt.token().equals(current.token())) return false;
                jobs.put(current.id(), change.apply(current));
                return true;
            });
        }
    }

    static String encode(String value) { return ENCODER.encodeToString(value.getBytes(StandardCharsets.UTF_8)); }
    static String decode(String value) { return new String(DECODER.decode(value), StandardCharsets.UTF_8); }
    static String sha256(String input) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }
    static int bounded(String value, int min, int max, String what) {
        int n;
        try { n = Integer.parseInt(value); }
        catch (NumberFormatException ex) { throw new IllegalArgumentException(what + " must be an integer"); }
        if (n < min || n > max) throw new IllegalArgumentException(what + " must be " + min + "–" + max);
        return n;
    }
    static void validate(String kind, String input, String key) {
        if (input.length() > MAX_INPUT || key.length() > 128)
            throw new IllegalArgumentException("Input max 512 characters; key max 128");
        switch (kind) {
            case "hash" -> {}
            case "delay" -> bounded(input, 0, 10_000, "Delay in milliseconds");
            case "flaky" -> bounded(input, 0, 20, "Failing attempts");
            default -> throw new IllegalArgumentException("Unknown job kind; use hash, delay, or flaky");
        }
    }
    static String perform(Job job) throws InterruptedException {
        return switch (job.kind()) {
            case "hash" -> sha256(job.input());
            case "delay" -> { Thread.sleep(Integer.parseInt(job.input())); yield "Waited " + job.input() + " ms"; }
            case "flaky" -> {
                if (job.attempts() <= Integer.parseInt(job.input()))
                    throw new IllegalArgumentException("Simulated transient failure");
                yield "Succeeded on attempt " + job.attempts();
            }
            default -> throw new IllegalArgumentException("Unsupported stored job");
        };
    }
    static void show(Job job) {
        System.out.printf("%s\t%s\t%s\t%d/%d\t%s%n", job.id(), job.state(), job.kind(),
                job.attempts(), job.maxAttempts(), job.result());
    }
    static void worker(Store store, boolean once, long lease) throws IOException, InterruptedException {
        do {
            Job job = store.claim(lease);
            if (job == null) {
                if (once) return;
                Thread.sleep(POLL);
                continue;
            }
            System.out.printf("CLAIMED %s attempt %d%n", job.id(), job.attempts());
            System.out.flush();
            boolean saved;
            try {
                String result = perform(job);
                saved = store.finish(job, j -> j.succeed(result));
            } catch (IllegalArgumentException ex) {
                saved = store.finish(job, j -> j.fail(System.currentTimeMillis(), ex.getMessage()));
            }
            if (saved) show(store.transaction(jobs -> jobs.get(job.id())));
            else System.out.println("Lease lost; stale result was not saved.");
        } while (!once);
    }
    static void help() {
        System.out.println("""
            TaskRelay | Java 21+ local job queue
            java TaskRelay.java [--store DIRECTORY] COMMAND

              enqueue KIND INPUT [--key KEY] [--attempts COUNT]    Add work
              status ID                                          Show one job
              list                                               List all jobs
              worker [--once] [--lease-ms MS]                     Start a worker
              help                                               Show this help

            Kinds: hash TEXT, delay MILLISECONDS (0–10000), flaky FAILING_ATTEMPTS (0–20).
            --store defaults to .taskrelay; --attempts defaults to 3 (range 1–10).
            --once attempts at most one ready job and exits; without it, stop with Ctrl+C.
            """);
    }
    static void run(String... args) throws IOException, InterruptedException {
        var input = new ArrayDeque<>(List.of(args));
        Path dir = Path.of(".taskrelay");
        if ("--store".equals(input.peek())) {
            input.remove();
            dir = Path.of(read(input, "store directory"));
        }
        String command = input.isEmpty() ? "help" : input.remove();
        if (command.equals("help") || command.equals("--help")) { requireEnd(input); help(); return; }
        switch (command) {
            case "enqueue" -> {
                String kind = read(input, "job kind"), value = read(input, "job input"), key = "";
                int max = 3;
                while (!input.isEmpty()) {
                    switch (input.remove()) {
                        case "--key" -> key = read(input, "idempotency key");
                        case "--attempts" -> max = bounded(read(input, "maximum attempts"), 1, 10, "Attempts");
                        default -> throw new IllegalArgumentException("Unknown enqueue option");
                    }
                }
                validate(kind, value, key);
                show(new Store(dir).add(kind, value, key, max));
            }
            case "list" -> {
                requireEnd(input);
                for (Job j : new Store(dir).transaction(jobs -> List.copyOf(jobs.values()))) show(j);
            }
            case "status" -> {
                String id = read(input, "job ID");
                requireEnd(input);
                Job job = new Store(dir).transaction(jobs -> jobs.get(id));
                if (job == null) throw new IllegalArgumentException("Job not found");
                show(job);
            }
            case "worker" -> {
                boolean once = false;
                long lease = DEFAULT_LEASE;
                while (!input.isEmpty()) {
                    switch (input.remove()) {
                        case "--once" -> once = true;
                        case "--lease-ms" -> lease = bounded(read(input, "lease duration"), 250, 60_000, "Lease milliseconds");
                        default -> throw new IllegalArgumentException("Unknown worker option");
                    }
                }
                worker(new Store(dir), once, lease);
            }
            default -> throw new IllegalArgumentException("Unknown command; run help");
        }
    }
    static String read(ArrayDeque<String> args, String noun) {
        if (args.isEmpty()) throw new IllegalArgumentException("Missing " + noun);
        return args.remove();
    }
    static void requireEnd(ArrayDeque<String> args) {
        if (!args.isEmpty()) throw new IllegalArgumentException("Unexpected extra arguments");
    }
    public static void main(String... args) {
        try { run(args); }
        catch (InterruptedException ex) { Thread.currentThread().interrupt(); System.exit(130); }
        catch (IOException | IllegalArgumentException ex) {
            System.err.println("TaskRelay: " + ex.getMessage()); System.exit(2);
        }
    }
}
