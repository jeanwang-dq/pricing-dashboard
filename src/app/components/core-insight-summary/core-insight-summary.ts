import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';

import { InsightSummary } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-insight-summary',
  imports: [MatCardModule],
  templateUrl: './core-insight-summary.html',
  styleUrl: './core-insight-summary.scss',
})
export class CoreInsightSummary {
  @Input({ required: true }) data!: InsightSummary;
}
