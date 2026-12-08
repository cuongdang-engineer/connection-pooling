package labs;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.Executors;

public class PoolLab {

    private static final String JDBC_URL = System.getenv().getOrDefault("JDBC_URL", "jdbc:postgresql://postgres:5432/app");
    private static final String DB_USER = "app";
    private static final String DB_PASSWORD = "app";
    private static final String APPLICATION_NAME = "pool-lab";
    private static final Instant STARTED_AT = Instant.now();

    public static void main(String[] args) throws Exception {
        var mode = args.length > 0 ? args[0] : "exhaust";
        switch (mode) {
            case "exhaust" -> runExhaust();
            case "leak" -> runLeak();
            case "broken" -> runBroken();
            default -> throw new IllegalArgumentException("Unknown mode " + mode + ": use exhaust, leak or broken");
        }
    }

    private static void runExhaust() {
        try (var pool = createPool(3, Duration.ofSeconds(2), Duration.ZERO);
             var executor = Executors.newFixedThreadPool(5)) {
            for (int worker = 1; worker <= 5; worker++) {
                int workerId = worker;
                executor.submit(() -> holdConnection(pool, workerId, Duration.ofSeconds(5)));
            }
        }
    }

    private static void runLeak() throws SQLException, InterruptedException {
        try (var pool = createPool(2, Duration.ofSeconds(2), Duration.ofSeconds(2))) {
            var leakedConnection = pool.getConnection();
            log("borrowed backend pid " + readBackendPid(leakedConnection) + " and did not close it");
            Thread.sleep(Duration.ofSeconds(4));
            log("closing the leaked connection late");
            leakedConnection.close();
            Thread.sleep(Duration.ofMillis(500));
        }
    }

    private static void runBroken() throws SQLException, InterruptedException {
        try (var pool = createPool(1, Duration.ofSeconds(5), Duration.ZERO)) {
            try (var connection = pool.getConnection()) {
                log("pool connection uses backend pid " + readBackendPid(connection));
            }
            log("terminated " + terminatePoolBackends() + " pool backend(s) on the server");
            Thread.sleep(Duration.ofSeconds(1));
            try (var connection = pool.getConnection()) {
                log("next borrow got backend pid " + readBackendPid(connection));
            }
        }
    }

    private static HikariDataSource createPool(int maximumPoolSize, Duration connectionTimeout, Duration leakDetectionThreshold) {
        var config = new HikariConfig();
        config.setPoolName("lab");
        config.setJdbcUrl(JDBC_URL);
        config.setUsername(DB_USER);
        config.setPassword(DB_PASSWORD);
        config.setMaximumPoolSize(maximumPoolSize);
        config.setMinimumIdle(maximumPoolSize);
        config.setConnectionTimeout(connectionTimeout.toMillis());
        config.setLeakDetectionThreshold(leakDetectionThreshold.toMillis());
        config.addDataSourceProperty("ApplicationName", APPLICATION_NAME);
        return new HikariDataSource(config);
    }

    private static void holdConnection(HikariDataSource pool, int workerId, Duration holdTime) {
        log("worker " + workerId + " asks for a connection");
        try (var connection = pool.getConnection(); var statement = connection.createStatement()) {
            log("worker " + workerId + " got backend pid " + readBackendPid(connection) + " for " + holdTime.toSeconds() + " s");
            statement.execute("SELECT pg_sleep(" + holdTime.toSeconds() + ")");
            log("worker " + workerId + " returns the connection");
        } catch (SQLException exception) {
            log("worker " + workerId + " failed: " + exception.getMessage());
        }
    }

    private static int readBackendPid(Connection connection) throws SQLException {
        try (var statement = connection.createStatement();
             var resultSet = statement.executeQuery("SELECT pg_backend_pid()")) {
            resultSet.next();
            return resultSet.getInt(1);
        }
    }

    private static int terminatePoolBackends() throws SQLException {
        var sql = "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE application_name = '" + APPLICATION_NAME + "'";
        try (var connection = DriverManager.getConnection(JDBC_URL, DB_USER, DB_PASSWORD);
             var statement = connection.createStatement();
             var resultSet = statement.executeQuery(sql)) {
            resultSet.next();
            return resultSet.getInt(1);
        }
    }

    private static void log(String message) {
        long elapsedMillis = Duration.between(STARTED_AT, Instant.now()).toMillis();
        System.out.printf("[%5d ms] %s%n", elapsedMillis, message);
    }
}
