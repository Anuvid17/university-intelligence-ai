import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Box, BarChart2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { ThreeDataChart } from './ThreeDataChart';
import { formatChartNumber, formatFieldLabel } from './threeUtils';

interface DynamicChartProps {
  chartType: 'bar' | 'line' | 'pie' | 'area';
  data: Record<string, unknown>[];
  xKey: string;
  yKeys: string[];
  height?: number;
}

const CHART_COLORS = ['#3c8dbc', '#a61c24', '#00a65a', '#2c3e50', '#f39c12', '#00c0ef'];

export function DynamicChart({ chartType, data, xKey, yKeys, height = 330 }: DynamicChartProps) {
  const { theme } = useTheme();
  const [mode, setMode] = useState<'3d' | '2d'>('3d');

  if (!data || data.length === 0 || yKeys.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        No chart records returned from database.
      </div>
    );
  }

  const normalizedData = data.map((row) => {
    const copy: Record<string, unknown> = { ...row };
    for (const yk of yKeys) {
      const val = Number(copy[yk]);
      copy[yk] = Number.isFinite(val) ? val : 0;
    }
    const xVal = copy[xKey];
    copy[xKey] = xVal !== null && xVal !== undefined ? String(xVal) : 'Unknown';
    return copy;
  });

  const isDark = theme === 'dark';
  const tickColor = isDark ? '#cbd5e1' : '#334155';
  const axisStroke = isDark ? '#475569' : '#94a3b8';
  const xLabelText = formatFieldLabel(xKey);
  const yLabelText = yKeys.map(formatFieldLabel).join(' / ');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {xLabelText} vs. {yLabelText}
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#ecf0f5] p-0.5 dark:bg-[#0f1419]">
          <button
            type="button"
            onClick={() => setMode('3d')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              mode === '3d'
                ? 'bg-white text-[#3c8dbc] shadow-sm dark:bg-[#1e282c] dark:text-[#6cb6e3]'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Box className="h-3 w-3" />
            3D Figure
          </button>
          <button
            type="button"
            onClick={() => setMode('2d')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
              mode === '2d'
                ? 'bg-white text-[#3c8dbc] shadow-sm dark:bg-[#1e282c] dark:text-[#6cb6e3]'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <BarChart2 className="h-3 w-3" />
            2D Flat
          </button>
        </div>
      </div>

      {mode === '3d' ? (
        <ThreeDataChart
          chartType={chartType}
          data={normalizedData}
          xKey={xKey}
          yKeys={yKeys}
          height={height}
        />
      ) : chartType === 'pie' ? (
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer>
            <PieChart>
              <Pie
                data={normalizedData}
                dataKey={yKeys[0]}
                nameKey={xKey}
                cx="50%"
                cy="48%"
                innerRadius={56}
                outerRadius={92}
                paddingAngle={2}
                label={({ name, value }) => `${String(name)}: ${formatChartNumber(Number(value))}`}
                labelLine={{ stroke: axisStroke }}
              >
                {normalizedData.map((_, idx) => (
                  <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#1e293b',
                  borderRadius: '8px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      ) : chartType === 'line' ? (
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer>
            <LineChart data={normalizedData} margin={{ top: 22, right: 20, left: 10, bottom: 26 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
              <XAxis
                dataKey={xKey}
                stroke={axisStroke}
                tick={{ fontSize: 11, fill: tickColor }}
                label={{ value: xLabelText, position: 'insideBottom', offset: -14, fontSize: 11, fill: tickColor }}
              />
              <YAxis
                stroke={axisStroke}
                tick={{ fontSize: 11, fill: tickColor }}
                label={{ value: yLabelText, angle: -90, position: 'insideLeft', fontSize: 11, fill: tickColor }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#1e293b',
                  borderRadius: '8px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              {yKeys.map((yk, idx) => (
                <Line
                  key={yk}
                  type="monotone"
                  dataKey={yk}
                  stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                  strokeWidth={2.2}
                  dot={{ r: 3.5 }}
                >
                  <LabelList
                    dataKey={yk}
                    position="top"
                    formatter={(v: unknown) => formatChartNumber(Number(v))}
                    style={{ fontSize: 10, fill: tickColor, fontWeight: 600 }}
                  />
                </Line>
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : chartType === 'area' ? (
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer>
            <AreaChart data={normalizedData} margin={{ top: 22, right: 20, left: 10, bottom: 26 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
              <XAxis
                dataKey={xKey}
                stroke={axisStroke}
                tick={{ fontSize: 11, fill: tickColor }}
                label={{ value: xLabelText, position: 'insideBottom', offset: -14, fontSize: 11, fill: tickColor }}
              />
              <YAxis
                stroke={axisStroke}
                tick={{ fontSize: 11, fill: tickColor }}
                label={{ value: yLabelText, angle: -90, position: 'insideLeft', fontSize: 11, fill: tickColor }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#1e293b',
                  borderRadius: '8px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              {yKeys.map((yk, idx) => (
                <Area
                  key={yk}
                  type="monotone"
                  dataKey={yk}
                  stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                  fill={CHART_COLORS[idx % CHART_COLORS.length]}
                  fillOpacity={0.22}
                >
                  <LabelList
                    dataKey={yk}
                    position="top"
                    formatter={(v: unknown) => formatChartNumber(Number(v))}
                    style={{ fontSize: 10, fill: tickColor, fontWeight: 600 }}
                  />
                </Area>
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div style={{ width: '100%', height }}>
          <ResponsiveContainer>
            <BarChart
              data={normalizedData}
              margin={{ top: 22, right: 20, left: 12, bottom: normalizedData.length > 5 ? 34 : 22 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
              <XAxis
                dataKey={xKey}
                stroke={axisStroke}
                tick={{ fontSize: 11, fill: tickColor }}
                interval={0}
                angle={normalizedData.length > 5 ? -18 : 0}
                textAnchor={normalizedData.length > 5 ? 'end' : 'middle'}
                height={normalizedData.length > 5 ? 60 : 38}
                label={{ value: xLabelText, position: 'insideBottom', offset: -8, fontSize: 11, fill: tickColor }}
              />
              <YAxis
                stroke={axisStroke}
                tick={{ fontSize: 11, fill: tickColor }}
                label={{ value: yLabelText, angle: -90, position: 'insideLeft', fontSize: 11, fill: tickColor }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#1e293b',
                  borderRadius: '8px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
              />
              {yKeys.length > 1 && <Legend wrapperStyle={{ fontSize: '12px' }} />}
              {yKeys.map((yk, idx) => (
                <Bar
                  key={yk}
                  dataKey={yk}
                  fill={CHART_COLORS[idx % CHART_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44}
                >
                  {yKeys.length === 1 &&
                    normalizedData.map((_, cIdx) => (
                      <Cell key={cIdx} fill={CHART_COLORS[cIdx % CHART_COLORS.length]} />
                    ))}
                  <LabelList
                    dataKey={yk}
                    position="top"
                    formatter={(v: unknown) => formatChartNumber(Number(v))}
                    style={{ fontSize: 11, fill: tickColor, fontWeight: 600 }}
                  />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
