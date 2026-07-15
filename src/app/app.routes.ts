import { Routes } from '@angular/router';

import { AiChannelAnalyticsComponent } from './pages/ai-channel-analytics/ai-channel-analytics';
import { ChannelSimulatorComponent } from './pages/channel-simulator/channel-simulator';
import { CoreAnalyticsComponent } from './pages/core-analytics/core-analytics';
import { AdvancedAnalytics } from './pages/advanced-analytics/advanced-analytics';
import { LandingPageComponent } from './pages/landing-page/landing-page';

export const routes: Routes = [
  { path: '', component: LandingPageComponent },
  { path: 'core', component: CoreAnalyticsComponent },
  { path: 'ai-channel', component: AiChannelAnalyticsComponent },
  { path: 'channel-simulator', component: ChannelSimulatorComponent },
  { path: 'pricing', component: AdvancedAnalytics },
];
