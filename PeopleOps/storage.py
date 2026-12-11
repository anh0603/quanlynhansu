import sqlite3


def connect(sqlite_path, dsn):
    if not dsn:
        connection = sqlite3.connect(sqlite_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        return connection
    return PostgresConnection(dsn)


class PostgresConnection:
    def __init__(self, dsn):
        import psycopg2
        from psycopg2.extras import DictCursor

        self.connection = psycopg2.connect(dsn, cursor_factory=DictCursor, connect_timeout=10)

    def execute(self, sql, params=()):
        cursor = self.connection.cursor()
        cursor.execute(sql.replace("?", "%s"), params)
        return cursor

    def executescript(self, sql):
        with self.connection.cursor() as cursor:
            cursor.execute(sql)

    def commit(self):
        self.connection.commit()

    def rollback(self):
        self.connection.rollback()

    def close(self):
        self.connection.close()
