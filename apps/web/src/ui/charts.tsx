'use client';

import { Bar, BarChart, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatBRL } from '@finanzas/core/domain/money';

const tooltip = { contentStyle: { background: '#272624', border: '1px solid #2e2d2a', borderRadius: 8 }, itemStyle: { color: '#f3f2ee' } };

export function Donut({ data }: { data: { name: string; color: string; cents: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <PieChart>
        <Pie data={data} dataKey="cents" nameKey="name" innerRadius={70} outerRadius={120} stroke="#1c1b1a" strokeWidth={2}>
          {data.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
        </Pie>
        <Tooltip {...tooltip} formatter={(v) => formatBRL(Number(v))} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function Cashflow({ data }: { data: { month: string; income: number; expense: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={320}>
      <BarChart data={data}>
        <XAxis dataKey="month" stroke="#9a9993" fontSize={12} />
        <YAxis stroke="#9a9993" fontSize={12} tickFormatter={(v) => String(Math.round(v / 100))} />
        <Tooltip {...tooltip} cursor={{ fill: '#ffffff10' }} formatter={(v) => formatBRL(Number(v))} />
        <Legend />
        <Bar dataKey="income" name="Entradas" fill="#43b466" radius={4} />
        <Bar dataKey="expense" name="Saídas" fill="#df535e" radius={4} />
      </BarChart>
    </ResponsiveContainer>
  );
}
