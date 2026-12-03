from __future__ import annotations

import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from backend.app.database.connection import (
    DEFAULT_WINDOWS_DB_PATH,
    get_database_path,
    get_readonly_connection,
    validate_database_connection,
)
from backend.app.database.schema_discovery import discover_schema, invalidate_schema_cache
from backend.app.database.sql_validator import execute_read_only_query, validate_read_only_sql


class TestUniversityIntelligenceBackend(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # Build an isolated temporary SQLite fixture solely for unit testing
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls.test_db = Path(cls._tmpdir.name) / "test_university.db"
        conn = sqlite3.connect(str(cls.test_db))
        conn.executescript(
            """
            CREATE TABLE students (
                student_id INTEGER PRIMARY KEY,
                full_name TEXT NOT NULL,
                department TEXT NOT NULL,
                semester INTEGER NOT NULL
            );
            CREATE TABLE courses (
                course_id INTEGER PRIMARY KEY,
                course_code TEXT NOT NULL,
                course_name TEXT NOT NULL,
                department TEXT NOT NULL
            );
            CREATE TABLE enrollments (
                enrollment_id INTEGER PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(student_id),
                course_id INTEGER NOT NULL REFERENCES courses(course_id)
            );
            CREATE TABLE attendance (
                attendance_id INTEGER PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(student_id),
                course_id INTEGER NOT NULL REFERENCES courses(course_id),
                attendance_percentage REAL NOT NULL
            );
            CREATE TABLE assessments (
                assessment_id INTEGER PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(student_id),
                course_id INTEGER NOT NULL REFERENCES courses(course_id),
                marks_obtained REAL NOT NULL,
                max_marks REAL NOT NULL
            );
            CREATE TABLE fee_payments (
                payment_id INTEGER PRIMARY KEY,
                student_id INTEGER NOT NULL REFERENCES students(student_id),
                total_fee REAL NOT NULL,
                paid_amount REAL NOT NULL,
                pending_amount REAL NOT NULL,
                status TEXT NOT NULL
            );

            INSERT INTO students VALUES
                (1, 'Aarav Sharma', 'BCA', 4),
                (2, 'Diya Nair', 'BCA', 4),
                (3, 'Rohan Verma', 'CSE', 6);
            INSERT INTO courses VALUES
                (10, 'BCA401', 'Database Systems', 'BCA'),
                (20, 'CSE601', 'Distributed Systems', 'CSE');
            INSERT INTO enrollments VALUES (1, 1, 10), (2, 2, 10), (3, 3, 20);
            INSERT INTO attendance VALUES (1, 1, 10, 68.0), (2, 2, 10, 91.0), (3, 3, 20, 82.5);
            INSERT INTO assessments VALUES (1, 1, 10, 52.0, 100.0), (2, 2, 10, 92.0, 100.0), (3, 3, 20, 84.0, 100.0);
            INSERT INTO fee_payments VALUES
                (1, 1, 50000, 30000, 20000, 'Pending'),
                (2, 2, 50000, 50000, 0, 'Paid'),
                (3, 3, 60000, 60000, 0, 'Paid');
            """
        )
        conn.commit()
        conn.close()

    @classmethod
    def tearDownClass(cls) -> None:
        invalidate_schema_cache()
        cls._tmpdir.cleanup()

    def test_default_windows_path_configured(self) -> None:
        prev = os.environ.pop("UNIVERSITY_DB_PATH", None)
        try:
            self.assertEqual(get_database_path(), DEFAULT_WINDOWS_DB_PATH)
        finally:
            if prev is not None:
                os.environ["UNIVERSITY_DB_PATH"] = prev

    def test_readonly_connection_blocks_writes(self) -> None:
        conn = get_readonly_connection(self.test_db)
        try:
            with self.assertRaises(sqlite3.OperationalError):
                conn.execute("DELETE FROM students WHERE student_id = 1")
        finally:
            conn.close()

    def test_schema_discovery_all_six_tables(self) -> None:
        invalidate_schema_cache()
        status = validate_database_connection(self.test_db)
        self.assertTrue(status["connected"])
        self.assertEqual(len(status["tablesFound"]), 6)
        self.assertEqual(status["missingTables"], [])

        schema = discover_schema(force_refresh=True, db_path=self.test_db)
        self.assertEqual(len(schema["tables"]), 6)
        self.assertGreaterEqual(len(schema["relationships"]), 5)

    def test_sql_validation_blocks_writes_and_multistatements(self) -> None:
        schema = discover_schema(force_refresh=True, db_path=self.test_db)
        for bad_sql in [
            "DROP TABLE students",
            "INSERT INTO students VALUES (99, 'X', 'BCA', 1)",
            "UPDATE students SET semester = 1",
            "SELECT * FROM students; DELETE FROM students",
            "PRAGMA writable_schema = ON",
            "SELECT * FROM nonexistent_table",
        ]:
            res = validate_read_only_sql(bad_sql, schema)
            self.assertFalse(res["valid"], f"Expected invalid SQL for: {bad_sql}")

    def test_multitable_join_and_aggregation(self) -> None:
        sql = """
        SELECT s.department, COUNT(DISTINCT s.student_id) AS student_count,
               ROUND(AVG(a.attendance_percentage), 2) AS avg_att
        FROM students s
        JOIN attendance a ON s.student_id = a.student_id
        GROUP BY s.department
        ORDER BY avg_att DESC
        """
        res = execute_read_only_query(sql, db_path=self.test_db)
        self.assertEqual(res["rowCount"], 2)
        self.assertEqual(res["rows"][0]["department"], "CSE")

    def test_empty_query_result_handled(self) -> None:
        res = execute_read_only_query(
            "SELECT full_name FROM students WHERE semester = 99",
            db_path=self.test_db,
        )
        self.assertEqual(res["rowCount"], 0)
        self.assertEqual(res["rows"], [])


if __name__ == "__main__":
    unittest.main()
