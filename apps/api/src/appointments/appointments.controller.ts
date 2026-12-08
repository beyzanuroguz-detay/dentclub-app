import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { clinicToday } from '../common/clinic-time';
import { ZodPipe } from '../common/zod.pipe';
import {
  AppointmentsService,
  createAppointmentSchema,
  moveAppointmentSchema,
  statusChangeSchema,
  type MoveAppointmentInput,
  type CreateAppointmentInput,
  type StatusChangeInput,
} from './appointments.service';

@Controller()
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @RequirePermission('randevu:oku')
  @Get('appointments')
  list(
    @Query('date') date: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    if (from !== undefined || to !== undefined) return this.appointments.listRange(from ?? '', to ?? '', user.id);
    return this.appointments.listDay(date ?? clinicToday(), user.id);
  }

  @RequirePermission('randevu:yaz')
  @Post('appointments')
  create(@Body(new ZodPipe(createAppointmentSchema)) body: CreateAppointmentInput, @CurrentUser() user: AuthUser) {
    return this.appointments.create(body, user.id);
  }

  @RequirePermission('randevu:yaz')
  @Patch('appointments/:id')
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(moveAppointmentSchema)) body: MoveAppointmentInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.appointments.move(id, body, user.id);
  }

  @RequirePermission('randevu:yaz')
  @Patch('appointments/:id/status')
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(statusChangeSchema)) body: StatusChangeInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.appointments.changeStatus(id, body, user.id);
  }

  /** G-02 günlük pano. */
  @RequirePermission('randevu:oku')
  @Get('dashboard/today')
  today(@CurrentUser() user: AuthUser) {
    return this.appointments.today(user.id);
  }
}
