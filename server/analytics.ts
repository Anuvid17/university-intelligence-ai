import { discoverSchema, executeReadOnlyQuery, getDatabaseStatus } from './db.ts';
import type { DiscoveredSchema, TableSchema } from './types.ts';

export interface MetricItem {
  id: string;
  label: string;
  value: string | number | null;
  unit?: string;
  subtitle?: string;
  available: boolean;
  reason?: string;
  sql?: string;
}

export interface ChartDataset {
  id: string;
  title: string;
  subtitle?: string;
  available: boolean;
  reason?: string;
  chartType: 'bar' | 'pie' | 'line' | 'area';
  xKey: string;
  yKeys: string[];
  data: Record<string, unknown>[];
  sql?: string;
}

function findTable(schema: DiscoveredSchema, candidateNames: string[]): TableSchema | undefined {
  for (const cand of candidateNames) {
    const exact = schema.tables.find((t) => t.name.toLowerCase() === cand.toLowerCase());
    if (exact) return exact;
  }
  return schema.tables.find((t) =>
    candidateNames.some((cand) => t.name.toLowerCase().includes(cand.toLowerCase()))
  );
}

function findColumn(table: TableSchema | undefined, patterns: RegExp[]): string | undefined {
  if (!table) return undefined;
  for (const pat of patterns) {
    const match = table.columns.find((c) => pat.test(c.name));
    if (match) return match.name;
  }
  return undefined;
}

function quoteId(id: string): string {
  return `"${id.replace(/"/g, '""')}"`;
}

function findJoinKey(fromTable: TableSchema, toTable: TableSchema): { fromCol: string; toCol: string } | null {
  const fk = fromTable.foreignKeys.find((f) => f.table.toLowerCase() === toTable.name.toLowerCase());
  if (fk) return { fromCol: fk.from, toCol: fk.to };
  const revFk = toTable.foreignKeys.find((f) => f.table.toLowerCase() === fromTable.name.toLowerCase());
  if (revFk) return { fromCol: revFk.to, toCol: revFk.from };

  // Infer from matching column names such as student_id or id
  for (const col of fromTable.columns) {
    const match = toTable.columns.find((c) => c.name.toLowerCase() === col.name.toLowerCase());
    if (match && (/id$/i.test(col.name) || col.primaryKey || match.primaryKey)) {
      return { fromCol: col.name, toCol: match.name };
    }
  }
  return null;
}

function computeAttendanceMetric(attendanceTable: TableSchema | undefined): {
  metric: MetricItem;
  sql?: string;
} {
  if (!attendanceTable) {
    return {
      metric: {
        id: 'avg_attendance',
        label: 'Average Attendance',
        value: null,
        available: false,
        reason: 'Table "attendance" not found in schema.',
      },
    };
  }

  const pctCol = findColumn(attendanceTable, [
    /^attendance_?(?:pct|percent|percentage)$/i,
    /percentage|pct/i,
    /^attendance$/i,
  ]);
  if (pctCol) {
    const sql = `SELECT ROUND(AVG(CAST(${quoteId(pctCol)} AS REAL)), 2) AS avg_val FROM ${quoteId(attendanceTable.name)} WHERE ${quoteId(pctCol)} IS NOT NULL`;
    const res = executeReadOnlyQuery(sql, [], 10);
    const val = res.rows[0]?.avg_val;
    return {
      metric: {
        id: 'avg_attendance',
        label: 'Average Attendance',
        value: val !== null && val !== undefined ? Number(val) : null,
        unit: '%',
        subtitle: `Computed from ${attendanceTable.name}.${pctCol}`,
        available: val !== null && val !== undefined,
        reason: val === null || val === undefined ? 'No non-null attendance records found.' : undefined,
        sql,
      },
      sql,
    };
  }

  const attendedCol = findColumn(attendanceTable, [
    /^classes_attended$/i,
    /attended_classes|attended|present_count/i,
  ]);
  const totalClassesCol = findColumn(attendanceTable, [
    /^total_classes$/i,
    /conducted_classes|total_sessions|conducted/i,
  ]);
  if (attendedCol && totalClassesCol) {
    const sql = `SELECT ROUND(AVG(100.0 * CAST(${quoteId(attendedCol)} AS REAL) / NULLIF(CAST(${quoteId(totalClassesCol)} AS REAL), 0)), 2) AS avg_val FROM ${quoteId(attendanceTable.name)} WHERE ${quoteId(attendedCol)} IS NOT NULL AND ${quoteId(totalClassesCol)} > 0`;
    const res = executeReadOnlyQuery(sql, [], 10);
    const val = res.rows[0]?.avg_val;
    return {
      metric: {
        id: 'avg_attendance',
        label: 'Average Attendance',
        value: val !== null && val !== undefined ? Number(val) : null,
        unit: '%',
        subtitle: `Computed from ${attendedCol} / ${totalClassesCol}`,
        available: val !== null && val !== undefined,
        reason: val === null || val === undefined ? 'No non-null attendance records found.' : undefined,
        sql,
      },
      sql,
    };
  }

  const statusCol = findColumn(attendanceTable, [/status|present|is_present|attended/i]);
  if (statusCol) {
    const sql = `SELECT ROUND(100.0 * SUM(CASE WHEN LOWER(CAST(${quoteId(statusCol)} AS TEXT)) IN ('present', 'p', '1', 'true', 'yes') THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 2) AS avg_val FROM ${quoteId(attendanceTable.name)}`;
    const res = executeReadOnlyQuery(sql, [], 10);
    const val = res.rows[0]?.avg_val;
    return {
      metric: {
        id: 'avg_attendance',
        label: 'Average Attendance',
        value: val !== null && val !== undefined ? Number(val) : null,
        unit: '%',
        subtitle: `Present rate across ${attendanceTable.rowCount} logs`,
        available: val !== null && val !== undefined,
        sql,
      },
      sql,
    };
  }

  return {
    metric: {
      id: 'avg_attendance',
      label: 'Average Attendance',
      value: null,
      available: false,
      reason: 'No attendance percentage or status column detected in attendance table.',
    },
  };
}

function resolveAssessmentScoreExpression(
  assessmentsTable: TableSchema,
  alias = ''
): { expr: string; unit: '%' | 'pts'; subtitle: string } | null {
  const prefix = alias ? `${alias}.` : '';
  const internalCol = findColumn(assessmentsTable, [/^internal_marks$/i, /internal_score|ia_marks/i]);
  const examCol = findColumn(assessmentsTable, [/^exam_marks$/i, /external_marks|final_marks|end_sem/i]);

  if (internalCol && examCol) {
    return {
      expr: `(COALESCE(CAST(${prefix}${quoteId(internalCol)} AS REAL), 0) + COALESCE(CAST(${prefix}${quoteId(examCol)} AS REAL), 0))`,
      unit: '%',
      subtitle: `Combined ${internalCol} + ${examCol}`,
    };
  }

  const scoreCol = findColumn(assessmentsTable, [
    /total_marks|marks_obtained|obtained_marks|percentage|score|marks|gpa|cgpa|grade_points/i,
  ]);
  const maxCol = findColumn(assessmentsTable, [/max_marks|out_of/i]);

  if (!scoreCol) return null;

  const expr = maxCol
    ? `(100.0 * CAST(${prefix}${quoteId(scoreCol)} AS REAL) / NULLIF(CAST(${prefix}${quoteId(maxCol)} AS REAL), 0))`
    : `CAST(${prefix}${quoteId(scoreCol)} AS REAL)`;

  return {
    expr,
    unit: maxCol || /pct|percent/i.test(scoreCol) ? '%' : 'pts',
    subtitle: `Derived from ${assessmentsTable.name}.${scoreCol}`,
  };
}

function computeAcademicMetric(assessmentsTable: TableSchema | undefined): MetricItem {
  if (!assessmentsTable) {
    return {
      id: 'avg_performance',
      label: 'Avg Academic Score',
      value: null,
      available: false,
      reason: 'Table "assessments" not found in schema.',
    };
  }

  const resolved = resolveAssessmentScoreExpression(assessmentsTable);
  if (!resolved) {
    return {
      id: 'avg_performance',
      label: 'Avg Academic Score',
      value: null,
      available: false,
      reason: 'No marks or score column detected in assessments table.',
    };
  }

  const sql = `SELECT ROUND(AVG(${resolved.expr}), 2) AS avg_score FROM ${quoteId(assessmentsTable.name)}`;
  const res = executeReadOnlyQuery(sql, [], 10);
  const val = res.rows[0]?.avg_score;
  return {
    id: 'avg_performance',
    label: 'Avg Academic Score',
    value: val !== null && val !== undefined ? Number(val) : null,
    unit: resolved.unit,
    subtitle: resolved.subtitle,
    available: val !== null && val !== undefined,
    sql,
  };
}

function computeOutstandingFeesMetric(feesTable: TableSchema | undefined): MetricItem {
  if (!feesTable) {
    return {
      id: 'outstanding_fees',
      label: 'Outstanding Fees',
      value: null,
      available: false,
      reason: 'Table "fee_payments" not found in schema.',
    };
  }

  const pendingCol = findColumn(feesTable, [/pending|outstanding|balance|due_amount|amount_due/i]);
  if (pendingCol) {
    const sql = `SELECT ROUND(COALESCE(SUM(CAST(${quoteId(pendingCol)} AS REAL)), 0), 2) AS total_due FROM ${quoteId(feesTable.name)}`;
    const res = executeReadOnlyQuery(sql, [], 10);
    return {
      id: 'outstanding_fees',
      label: 'Outstanding Fees',
      value: Number(res.rows[0]?.total_due ?? 0),
      unit: 'INR',
      subtitle: `Sum of ${feesTable.name}.${pendingCol}`,
      available: true,
      sql,
    };
  }

  const totalCol = findColumn(feesTable, [/total_fee|total_amount|fee_amount|amount/i]);
  const paidCol = findColumn(feesTable, [/paid_amount|amount_paid|paid/i]);
  const statusCol = findColumn(feesTable, [/status|payment_status/i]);

  if (totalCol && paidCol) {
    const sql = `SELECT ROUND(COALESCE(SUM(MAX(0, CAST(${quoteId(totalCol)} AS REAL) - CAST(${quoteId(paidCol)} AS REAL))), 0), 2) AS total_due FROM ${quoteId(feesTable.name)}`;
    const res = executeReadOnlyQuery(sql, [], 10);
    return {
      id: 'outstanding_fees',
      label: 'Outstanding Fees',
      value: Number(res.rows[0]?.total_due ?? 0),
      unit: 'INR',
      subtitle: `${totalCol} minus ${paidCol}`,
      available: true,
      sql,
    };
  }

  if (totalCol && statusCol) {
    const sql = `SELECT ROUND(COALESCE(SUM(CAST(${quoteId(totalCol)} AS REAL)), 0), 2) AS total_due FROM ${quoteId(feesTable.name)} WHERE LOWER(CAST(${quoteId(statusCol)} AS TEXT)) IN ('pending', 'unpaid', 'overdue', 'partial', 'due')`;
    const res = executeReadOnlyQuery(sql, [], 10);
    return {
      id: 'outstanding_fees',
      label: 'Outstanding Fees',
      value: Number(res.rows[0]?.total_due ?? 0),
      unit: 'INR',
      subtitle: `Filtered by ${statusCol}`,
      available: true,
      sql,
    };
  }

  return {
    id: 'outstanding_fees',
    label: 'Outstanding Fees',
    value: null,
    available: false,
    reason: 'No fee amount or balance column found in fee_payments.',
  };
}

export function getDashboardOverview() {
  const status = getDatabaseStatus();
  if (!status.connected) {
    return {
      connected: false,
      error: status.error,
      metrics: [] as MetricItem[],
      totalRecords: 0,
    };
  }

  const schema = discoverSchema();
  const studentsTable = findTable(schema, ['students']);
  const coursesTable = findTable(schema, ['courses']);
  const enrollmentsTable = findTable(schema, ['enrollments']);
  const attendanceTable = findTable(schema, ['attendance']);
  const assessmentsTable = findTable(schema, ['assessments']);
  const feesTable = findTable(schema, ['fee_payments', 'fees']);

  const metrics: MetricItem[] = [
    studentsTable
      ? {
          id: 'total_students',
          label: 'Total Students',
          value: studentsTable.rowCount,
          subtitle: `Records in ${studentsTable.name}`,
          available: true,
          sql: `SELECT COUNT(*) AS count FROM ${quoteId(studentsTable.name)}`,
        }
      : {
          id: 'total_students',
          label: 'Total Students',
          value: null,
          available: false,
          reason: 'Table "students" not found.',
        },
    coursesTable
      ? {
          id: 'total_courses',
          label: 'Total Courses',
          value: coursesTable.rowCount,
          subtitle: `Catalog in ${coursesTable.name}`,
          available: true,
          sql: `SELECT COUNT(*) AS count FROM ${quoteId(coursesTable.name)}`,
        }
      : {
          id: 'total_courses',
          label: 'Total Courses',
          value: null,
          available: false,
          reason: 'Table "courses" not found.',
        },
    enrollmentsTable
      ? {
          id: 'total_enrollments',
          label: 'Total Enrollments',
          value: enrollmentsTable.rowCount,
          subtitle: `Active links in ${enrollmentsTable.name}`,
          available: true,
          sql: `SELECT COUNT(*) AS count FROM ${quoteId(enrollmentsTable.name)}`,
        }
      : {
          id: 'total_enrollments',
          label: 'Total Enrollments',
          value: null,
          available: false,
          reason: 'Table "enrollments" not found.',
        },
    computeAttendanceMetric(attendanceTable).metric,
    computeAcademicMetric(assessmentsTable),
    computeOutstandingFeesMetric(feesTable),
  ];

  return {
    connected: true,
    totalRecords: schema.totalRecords,
    discoveredAt: schema.discoveredAt,
    metrics,
  };
}

export function getDepartmentAnalytics(): ChartDataset[] {
  const status = getDatabaseStatus();
  if (!status.connected) return [];

  const schema = discoverSchema();
  const studentsTable = findTable(schema, ['students']);
  const coursesTable = findTable(schema, ['courses']);
  const enrollmentsTable = findTable(schema, ['enrollments']);

  const charts: ChartDataset[] = [];

  if (studentsTable) {
    const deptCol = findColumn(studentsTable, [/department|dept|program|branch|major|school/i]);
    if (deptCol) {
      const sql = `SELECT COALESCE(CAST(${quoteId(deptCol)} AS TEXT), 'Unspecified') AS department, COUNT(*) AS students FROM ${quoteId(studentsTable.name)} GROUP BY ${quoteId(deptCol)} ORDER BY students DESC LIMIT 15`;
      const res = executeReadOnlyQuery(sql, [], 25);
      charts.push({
        id: 'students_by_department',
        title: 'Student Distribution by Department',
        subtitle: `Grouped by ${studentsTable.name}.${deptCol}`,
        available: res.rows.length > 0,
        chartType: 'bar',
        xKey: 'department',
        yKeys: ['students'],
        data: res.rows,
        sql,
      });
    } else {
      charts.push({
        id: 'students_by_department',
        title: 'Student Distribution by Department',
        available: false,
        reason: 'No department/program column detected on students table.',
        chartType: 'bar',
        xKey: 'department',
        yKeys: ['students'],
        data: [],
      });
    }
  }

  if (coursesTable && enrollmentsTable) {
    const join = findJoinKey(enrollmentsTable, coursesTable);
    const courseNameCol = findColumn(coursesTable, [/course_name|title|name|course_code|code/i]);
    if (join && courseNameCol) {
      const sql = `SELECT c.${quoteId(courseNameCol)} AS course, COUNT(*) AS enrollments FROM ${quoteId(enrollmentsTable.name)} e JOIN ${quoteId(coursesTable.name)} c ON e.${quoteId(join.fromCol)} = c.${quoteId(join.toCol)} GROUP BY c.${quoteId(courseNameCol)} ORDER BY enrollments DESC LIMIT 12`;
      const res = executeReadOnlyQuery(sql, [], 25);
      charts.push({
        id: 'course_enrollment_distribution',
        title: 'Course Enrollment Distribution',
        subtitle: `Top courses by ${enrollmentsTable.name} count`,
        available: res.rows.length > 0,
        chartType: 'bar',
        xKey: 'course',
        yKeys: ['enrollments'],
        data: res.rows,
        sql,
      });
    }
  }

  return charts;
}

export function getAttendanceAnalytics(): ChartDataset {
  const status = getDatabaseStatus();
  if (!status.connected) {
    return {
      id: 'attendance_overview',
      title: 'Attendance Overview',
      available: false,
      reason: status.error || 'Database not connected.',
      chartType: 'bar',
      xKey: 'category',
      yKeys: ['count'],
      data: [],
    };
  }

  const schema = discoverSchema();
  const attendanceTable = findTable(schema, ['attendance']);
  if (!attendanceTable) {
    return {
      id: 'attendance_overview',
      title: 'Attendance Overview',
      available: false,
      reason: 'Table "attendance" not found.',
      chartType: 'bar',
      xKey: 'category',
      yKeys: ['count'],
      data: [],
    };
  }

  const pctCol = findColumn(attendanceTable, [/attendance_?(?:pct|percent|percentage)|percentage|pct/i]);
  if (pctCol) {
    const sql = `
      SELECT
        CASE
          WHEN CAST(${quoteId(pctCol)} AS REAL) >= 85 THEN '85% and above'
          WHEN CAST(${quoteId(pctCol)} AS REAL) >= 75 THEN '75% - 84%'
          WHEN CAST(${quoteId(pctCol)} AS REAL) >= 60 THEN '60% - 74%'
          ELSE 'Below 60%'
        END AS bracket,
        COUNT(*) AS count
      FROM ${quoteId(attendanceTable.name)}
      WHERE ${quoteId(pctCol)} IS NOT NULL
      GROUP BY bracket
      ORDER BY CASE bracket
        WHEN '85% and above' THEN 1
        WHEN '75% - 84%' THEN 2
        WHEN '60% - 74%' THEN 3
        ELSE 4
      END
    `;
    const res = executeReadOnlyQuery(sql, [], 20);
    return {
      id: 'attendance_overview',
      title: 'Attendance Distribution Brackets',
      subtitle: `Computed from ${attendanceTable.name}.${pctCol}`,
      available: res.rows.length > 0,
      chartType: 'bar',
      xKey: 'bracket',
      yKeys: ['count'],
      data: res.rows,
      sql,
    };
  }

  const attendedCol = findColumn(attendanceTable, [
    /^classes_attended$/i,
    /attended_classes|attended|present_count/i,
  ]);
  const totalClassesCol = findColumn(attendanceTable, [
    /^total_classes$/i,
    /conducted_classes|total_sessions|conducted/i,
  ]);
  if (attendedCol && totalClassesCol) {
    const pctExpr = `(100.0 * CAST(${quoteId(attendedCol)} AS REAL) / NULLIF(CAST(${quoteId(totalClassesCol)} AS REAL), 0))`;
    const sql = `
      SELECT
        CASE
          WHEN ${pctExpr} >= 85 THEN '85% and above'
          WHEN ${pctExpr} >= 75 THEN '75% - 84%'
          WHEN ${pctExpr} >= 60 THEN '60% - 74%'
          ELSE 'Below 60%'
        END AS bracket,
        COUNT(*) AS count
      FROM ${quoteId(attendanceTable.name)}
      WHERE ${quoteId(attendedCol)} IS NOT NULL AND ${quoteId(totalClassesCol)} > 0
      GROUP BY bracket
      ORDER BY CASE bracket
        WHEN '85% and above' THEN 1
        WHEN '75% - 84%' THEN 2
        WHEN '60% - 74%' THEN 3
        ELSE 4
      END
    `;
    const res = executeReadOnlyQuery(sql, [], 20);
    return {
      id: 'attendance_overview',
      title: 'Attendance Distribution Brackets',
      subtitle: `Computed from ${attendedCol} / ${totalClassesCol}`,
      available: res.rows.length > 0,
      chartType: 'bar',
      xKey: 'bracket',
      yKeys: ['count'],
      data: res.rows,
      sql,
    };
  }

  const statusCol = findColumn(attendanceTable, [/status|present/i]);
  if (statusCol) {
    const sql = `SELECT CAST(${quoteId(statusCol)} AS TEXT) AS status, COUNT(*) AS count FROM ${quoteId(attendanceTable.name)} GROUP BY ${quoteId(statusCol)} ORDER BY count DESC LIMIT 10`;
    const res = executeReadOnlyQuery(sql, [], 20);
    return {
      id: 'attendance_overview',
      title: 'Attendance Status Breakdown',
      subtitle: `Grouped by ${attendanceTable.name}.${statusCol}`,
      available: res.rows.length > 0,
      chartType: 'pie',
      xKey: 'status',
      yKeys: ['count'],
      data: res.rows,
      sql,
    };
  }

  return {
    id: 'attendance_overview',
    title: 'Attendance Overview',
    available: false,
    reason: 'No attendance percentage, attended/total classes, or status column found.',
    chartType: 'bar',
    xKey: 'category',
    yKeys: ['count'],
    data: [],
  };
}

export function getAcademicAnalytics(): ChartDataset[] {
  const status = getDatabaseStatus();
  if (!status.connected) return [];

  const schema = discoverSchema();
  const assessmentsTable = findTable(schema, ['assessments']);
  const studentsTable = findTable(schema, ['students']);
  const coursesTable = findTable(schema, ['courses']);
  const charts: ChartDataset[] = [];

  if (!assessmentsTable) {
    return [
      {
        id: 'academic_distribution',
        title: 'Academic Performance Distribution',
        available: false,
        reason: 'Table "assessments" not found.',
        chartType: 'bar',
        xKey: 'band',
        yKeys: ['count'],
        data: [],
      },
    ];
  }

  const resolved = resolveAssessmentScoreExpression(assessmentsTable, 'a');

  if (resolved) {
    const expr = resolved.expr;

    const distSql = `
      SELECT
        CASE
          WHEN ${expr} >= 85 THEN 'Distinction (85+)'
          WHEN ${expr} >= 70 THEN 'First Class (70-84)'
          WHEN ${expr} >= 55 THEN 'Second Class (55-69)'
          WHEN ${expr} >= 40 THEN 'Pass (40-54)'
          ELSE 'Below 40'
        END AS band,
        COUNT(*) AS count
      FROM ${quoteId(assessmentsTable.name)} a
      GROUP BY band
      ORDER BY CASE band
        WHEN 'Distinction (85+)' THEN 1
        WHEN 'First Class (70-84)' THEN 2
        WHEN 'Second Class (55-69)' THEN 3
        WHEN 'Pass (40-54)' THEN 4
        ELSE 5
      END
    `;
    const distRes = executeReadOnlyQuery(distSql, [], 20);
    charts.push({
      id: 'academic_distribution',
      title: 'Academic Performance Distribution',
      subtitle: `${resolved.subtitle} bands across ${assessmentsTable.name}`,
      available: distRes.rows.length > 0,
      chartType: 'bar',
      xKey: 'band',
      yKeys: ['count'],
      data: distRes.rows,
      sql: distSql,
    });

    if (studentsTable) {
      const deptCol = findColumn(studentsTable, [/department|dept|program|branch|major|school/i]);
      const join = findJoinKey(assessmentsTable, studentsTable);
      if (deptCol && join) {
        const deptSql = `
          SELECT s.${quoteId(deptCol)} AS department, ROUND(AVG(${expr}), 2) AS average_score
          FROM ${quoteId(assessmentsTable.name)} a
          JOIN ${quoteId(studentsTable.name)} s ON a.${quoteId(join.fromCol)} = s.${quoteId(join.toCol)}
          GROUP BY s.${quoteId(deptCol)}
          ORDER BY average_score DESC
          LIMIT 15
        `;
        const deptRes = executeReadOnlyQuery(deptSql, [], 25);
        charts.push({
          id: 'department_academic_comparison',
          title: 'Department-Wise Academic Comparison',
          subtitle: `Average total score by ${studentsTable.name}.${deptCol}`,
          available: deptRes.rows.length > 0,
          chartType: 'bar',
          xKey: 'department',
          yKeys: ['average_score'],
          data: deptRes.rows,
          sql: deptSql,
        });
      }
    }

    if (coursesTable) {
      const courseNameCol = findColumn(coursesTable, [/course_name|title|name|course_code/i]);
      const join = findJoinKey(assessmentsTable, coursesTable);
      if (courseNameCol && join) {
        const courseSql = `
          SELECT c.${quoteId(courseNameCol)} AS course, ROUND(AVG(${expr}), 2) AS average_score
          FROM ${quoteId(assessmentsTable.name)} a
          JOIN ${quoteId(coursesTable.name)} c ON a.${quoteId(join.fromCol)} = c.${quoteId(join.toCol)}
          GROUP BY c.${quoteId(courseNameCol)}
          ORDER BY average_score DESC
          LIMIT 12
        `;
        const courseRes = executeReadOnlyQuery(courseSql, [], 25);
        charts.push({
          id: 'course_academic_performance',
          title: 'Course Average Performance',
          subtitle: `Average total score across ${coursesTable.name}`,
          available: courseRes.rows.length > 0,
          chartType: 'bar',
          xKey: 'course',
          yKeys: ['average_score'],
          data: courseRes.rows,
          sql: courseSql,
        });
      }
    }
  }

  return charts;
}

export function getFeeAnalytics(): ChartDataset {
  const status = getDatabaseStatus();
  if (!status.connected) {
    return {
      id: 'fee_payment_status',
      title: 'Fee Payment Status',
      available: false,
      reason: status.error || 'Database not connected.',
      chartType: 'pie',
      xKey: 'status',
      yKeys: ['count'],
      data: [],
    };
  }

  const schema = discoverSchema();
  const feesTable = findTable(schema, ['fee_payments', 'fees']);
  if (!feesTable) {
    return {
      id: 'fee_payment_status',
      title: 'Fee Payment Status',
      available: false,
      reason: 'Table "fee_payments" not found.',
      chartType: 'pie',
      xKey: 'status',
      yKeys: ['count'],
      data: [],
    };
  }

  const statusCol = findColumn(feesTable, [/status|payment_status|fee_status/i]);
  const amountCol = findColumn(feesTable, [/amount|total_fee|paid_amount|fee_amount/i]);

  if (statusCol) {
    const sql = amountCol
      ? `SELECT COALESCE(CAST(${quoteId(statusCol)} AS TEXT), 'Unknown') AS status, COUNT(*) AS count, ROUND(COALESCE(SUM(CAST(${quoteId(amountCol)} AS REAL)), 0), 2) AS total_amount FROM ${quoteId(feesTable.name)} GROUP BY ${quoteId(statusCol)} ORDER BY count DESC`
      : `SELECT COALESCE(CAST(${quoteId(statusCol)} AS TEXT), 'Unknown') AS status, COUNT(*) AS count FROM ${quoteId(feesTable.name)} GROUP BY ${quoteId(statusCol)} ORDER BY count DESC`;
    const res = executeReadOnlyQuery(sql, [], 20);
    return {
      id: 'fee_payment_status',
      title: 'Fee Payment Status Breakdown',
      subtitle: `Grouped by ${feesTable.name}.${statusCol}`,
      available: res.rows.length > 0,
      chartType: 'pie',
      xKey: 'status',
      yKeys: ['count'],
      data: res.rows,
      sql,
    };
  }

  return {
    id: 'fee_payment_status',
    title: 'Fee Payment Status',
    available: false,
    reason: 'No status column found in fee_payments.',
    chartType: 'pie',
    xKey: 'status',
    yKeys: ['count'],
    data: [],
  };
}
