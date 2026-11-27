import fs from 'node:fs';
import path from 'node:path';

const targetPath = path.resolve(process.cwd(), 'src/environments/environment.prod.ts');

const rawUrl = (
  process.env.API_URL ||
  process.env.NG_APP_API_URL ||
  process.env.BACKEND_URL ||
  ''
).trim();

if (!rawUrl) {
  console.warn(
    '[write-env] API_URL (or NG_APP_API_URL / BACKEND_URL) is not set; keeping existing environment.prod.ts.',
  );
  process.exit(0);
}

const trimmed = rawUrl.replace(/\/+$/, '');
const apiUrl = trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;

const content = `export const environment = {
  production: true,
  apiUrl: ${JSON.stringify(apiUrl)},
  dataSource: 'real' as 'real' | 'mock',
  demoAuth: false,
  features: {
    recommendations: true,
    sensors: true,
    iotStatus: true,
    monitoring: true,
    interventions: true,
    subscriptionApi: true,
    alerts: false,
    reports: false,
    inspections: false,
    notifications: false,
    plantationsApi: false,
  },
};
`;

fs.writeFileSync(targetPath, content, 'utf8');
console.log(`[write-env] Wrote src/environments/environment.prod.ts with apiUrl=${apiUrl}`);
