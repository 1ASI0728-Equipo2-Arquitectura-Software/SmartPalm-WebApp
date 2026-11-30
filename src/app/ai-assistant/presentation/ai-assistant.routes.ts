import { Routes } from '@angular/router';

export const aiAssistantRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./views/ai-assistant-hub/ai-assistant-hub.component').then(
        (m) => m.AiAssistantHubComponent,
      ),
  },
];
