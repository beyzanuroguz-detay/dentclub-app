import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { approveSessionSchema, sessionSchema, type SessionParsed } from './sessions.schema';
import { SessionsService } from './sessions.service';

/** Seans: görmek hasta:oku, girmek seans:yaz (asistan dahil), onaylamak seans:onayla (hekim). */
@Controller()
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @RequirePermission('hasta:oku')
  @Get('patients/:id/sessions')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.list(id, user);
  }

  @RequirePermission('seans:yaz')
  @Post('patients/:id/sessions')
  create(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sessionSchema)) body: SessionParsed, @CurrentUser() user: AuthUser) {
    return this.sessions.create(id, body, user);
  }

  @RequirePermission('seans:onayla')
  @Post('sessions/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(approveSessionSchema)) body: { satisfactionNote: string | null }, @CurrentUser() user: AuthUser) {
    return this.sessions.approve(id, body.satisfactionNote, user);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id/progress')
  progress(@Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.progress(id);
  }

  @RequirePermission('plan:oku')
  @Get('sessions/delayed')
  delayed(@CurrentUser() user: AuthUser) {
    return this.sessions.delayed(user);
  }
}
