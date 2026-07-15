import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNativeDateAdapter } from '@angular/material/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideEchartsCore } from 'ngx-echarts';

import { echarts } from '../../core/echarts.config';
import { AdvancedAnalytics } from './advanced-analytics';

describe('AdvancedAnalytics', () => {
  let component: AdvancedAnalytics;
  let fixture: ComponentFixture<AdvancedAnalytics>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdvancedAnalytics],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNativeDateAdapter(),
        provideAnimationsAsync(),
        provideEchartsCore({ echarts }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdvancedAnalytics);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
