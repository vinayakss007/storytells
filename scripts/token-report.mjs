// Token waste report: aggregates usage_events per project, stage, and model.
// Usage: node scripts/token-report.mjs [project id prefix or title fragment]
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dbFile = process.env.DATABASE_PATH || path.join(root, 'data', 'storyloom.db');
const db = new DatabaseSync(dbFile, { readOnly: true });

const filter = (process.argv[2] || '').toLowerCase();
const fmt = (n) => Number(n || 0).toLocaleString('en-US');

const projects = db.prepare('SELECT id, title FROM projects ORDER BY created_at DESC').all();
const rows = db
  .prepare(
    `SELECT project_id, stage, model,
            COUNT(*) AS calls,
            SUM(input_tokens) AS input,
            SUM(output_tokens) AS output,
            SUM(cost_usd) AS cost
       FROM usage_events
      GROUP BY project_id, stage, model
      ORDER BY SUM(output_tokens) DESC`,
  )
  .all();

const byProject = new Map();
for (const row of rows) {
  if (!byProject.has(row.project_id)) byProject.set(row.project_id, []);
  byProject.get(row.project_id).push(row);
}

for (const project of projects) {
  if (filter && !project.id.toLowerCase().startsWith(filter) && !project.title.toLowerCase().includes(filter)) continue;
  const list = byProject.get(project.id);
  if (!list) continue;
  const total = list.reduce(
    (acc, r) => ({ calls: acc.calls + r.calls, input: acc.input + r.input, output: acc.output + r.output, cost: acc.cost + r.cost }),
    { calls: 0, input: 0, output: 0, cost: 0 },
  );
  console.log(`\n# ${project.title}  (${project.id})`);
  console.log(`  total: ${fmt(total.calls)} calls, ${fmt(total.input)} in, ${fmt(total.output)} out, $${Number(total.cost).toFixed(2)}`);
  for (const r of list) {
    const outPerCall = r.calls ? Math.round(r.output / r.calls) : 0;
    console.log(
      `  - ${String(r.stage).padEnd(12)} ${String(r.model).padEnd(42)} calls=${String(r.calls).padStart(3)}  in=${fmt(r.input).padStart(9)}  out=${fmt(r.output).padStart(9)}  out/call=${fmt(outPerCall).padStart(7)}`,
    );
  }
}
