import { Routes } from '@angular/router';
import { authGuard } from './shared/infrastructure/guards/auth.guard';
import { noAuthGuard } from './shared/infrastructure/guards/no-auth.guard';
import { deskGuard } from './shared/infrastructure/guards/desk.guard';
import { adminGuard } from './shared/infrastructure/guards/admin.guard';
import { agronomistGuard } from './shared/infrastructure/guards/agronomist.guard';

/**
 * Agronomist desk + hidden platform admin console.
 * Admin entry: /auth/login/admin (not linked from public login).
 */
export const routes: Routes = [
  {
    path: 'auth',
    canActivate: [noAuthGuard],
    loadChildren: () =>
      import('./subscription-and-user-management/presentation/subscription-and-user-management.routes').then(
        (m) => m.authRoutes,
      ),
  },
  {
    path: 'admin',
    canActivate: [authGuard, adminGuard],
    loadChildren: () =>
      import('./platform-admin/presentation/platform-admin.routes').then(
        (m) => m.platformAdminRoutes,
      ),
  },
  {
    path: '',
    canActivate: [authGuard, deskGuard],
    loadComponent: () =>
      import('./shared/presentation/auth-shell/auth-shell.component').then((m) => m.AuthShellComponent),
    children: [
      {
        path: 'dashboard',
        loadChildren: () =>
          import('./crop-monitoring-dashboard/presentation/crop-monitoring-dashboard.routes').then(
            (m) => m.dashboardRoutes,
          ),
      },
      {
        path: 'plantaciones',
        loadComponent: () =>
          import(
            './field-technical-management/presentation/views/agronomist-plantations/agronomist-plantations.component'
          ).then((m) => m.AgronomistPlantationsComponent),
      },
      {
        path: 'monitoreo',
        loadChildren: () =>
          import('./features/iot-device-management/presentation/monitoring.routes').then((m) => m.monitoringRoutes),
      },
      {
        path: 'alertas',
        loadComponent: () =>
          import(
            './alert-and-notification/presentation/views/agronomist-alerts/agronomist-alerts.component'
          ).then((m) => m.AgronomistAlertsComponent),
      },
      {
        path: 'visitas',
        loadComponent: () =>
          import(
            './field-technical-management/presentation/views/agronomist-visits/agronomist-visits.component'
          ).then((m) => m.AgronomistVisitsComponent),
      },
      {
        path: 'recomendaciones',
        loadChildren: () =>
          import('./agronomic-recommendation/presentation/agronomic-recommendation.routes').then(
            (m) => m.recommendationRoutes,
          ),
      },
      {
        path: 'intervenciones',
        loadChildren: () =>
          import('./field-technical-management/presentation/intervention.routes').then(
            (m) => m.interventionRoutes,
          ),
      },
      {
        path: 'reportes',
        loadComponent: () =>
          import(
            './agronomic-recommendation/presentation/views/agronomist-reports/agronomist-reports.component'
          ).then((m) => m.AgronomistReportsComponent),
      },
      {
        path: 'asistente-ia',
        canActivate: [agronomistGuard],
        loadChildren: () =>
          import('./ai-assistant/presentation/ai-assistant.routes').then((m) => m.aiAssistantRoutes),
      },
      {
        path: 'profile',
        loadChildren: () =>
          import('./subscription-and-user-management/presentation/subscription-and-user-management.routes').then(
            (m) => m.profileRoutes,
          ),
      },
      {
        path: 'subscription',
        loadChildren: () =>
          import('./subscription-and-user-management/presentation/subscription-and-user-management.routes').then(
            (m) => m.subscriptionRoutes,
          ),
      },
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: '**', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
