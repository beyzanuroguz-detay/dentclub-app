import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { REPORT_PERIODS, reportRangeError, type ReportPeriod } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Bugün ekranındaki rapor kartları. Asistan göremez (rapor:oku). */
  @RequirePermission('rapor:oku')
  @Get('summary')
  summary(@Query('period') period: string = 'week', @CurrentUser() user: AuthUser) {
    if (!REPORT_PERIODS.includes(period as ReportPeriod)) {
      throw new BadRequestException('Dönem week, month ya da quarter olmalı.');
    }
    return this.reports.summary(period as ReportPeriod, user);
  }

  /** Raporlar sayfası (Y-01…Y-06): from/to YYYY-AA-GG, ikisi de dahil. */
  @RequirePermission('rapor:oku')
  @Get('detail')
  detail(@Query('from') from: string, @Query('to') to: string, @CurrentUser() user: AuthUser) {
    const err = reportRangeError(String(from ?? ''), String(to ?? ''));
    if (err) throw new BadRequestException(err);
    return this.reports.detail(from, to, user);
  }
}
