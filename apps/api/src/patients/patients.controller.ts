import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import {
  institutionSchema,
  kvkkSchema,
  listQuerySchema,
  patientSchema,
  type InstitutionInput,
  type KvkkInput,
  type ListQuery,
  type PatientInputParsed,
} from './patient.schema';
import { PatientsService, quickPatientSchema, type QuickPatientInput } from './patients.service';

@Controller()
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @RequirePermission('hasta:oku')
  @Get('patients')
  search(@Query('q') q: string = '', @CurrentUser() user: AuthUser) {
    return this.patients.search(q, user.id);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/list')
  list(@Query(new ZodPipe(listQuerySchema)) query: ListQuery, @CurrentUser() user: AuthUser) {
    return this.patients.list(query, user.id);
  }

  @RequirePermission('hasta:yaz')
  @Post('patients/quick')
  quickCreate(@Body(new ZodPipe(quickPatientSchema)) body: QuickPatientInput, @CurrentUser() user: AuthUser) {
    return this.patients.quickCreate(body, user.id);
  }

  @RequirePermission('hasta:yaz')
  @Post('patients')
  create(@Body(new ZodPipe(patientSchema)) body: PatientInputParsed, @CurrentUser() user: AuthUser) {
    return this.patients.create(body, user);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.patients.detail(id, user);
  }

  @RequirePermission('hasta:yaz')
  @Put('patients/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(patientSchema)) body: PatientInputParsed, @CurrentUser() user: AuthUser) {
    return this.patients.update(id, body, user);
  }

  @RequirePermission('hasta:yaz')
  @Post('patients/:id/kvkk')
  consent(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(kvkkSchema)) body: KvkkInput, @CurrentUser() user: AuthUser) {
    return this.patients.recordConsent(id, body, user);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id/kvkk/signature')
  signature(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.patients.signature(id, user);
  }

  @RequirePermission('kurum:oku')
  @Get('institutions')
  institutions() {
    return this.patients.institutions();
  }

  @RequirePermission('kurum:oku', 'ayar:yonet')
  @Post('institutions')
  createInstitution(@Body(new ZodPipe(institutionSchema)) body: InstitutionInput, @CurrentUser() user: AuthUser) {
    return this.patients.saveInstitution(body, user.id);
  }

  @RequirePermission('kurum:oku', 'ayar:yonet')
  @Put('institutions/:id')
  updateInstitution(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(institutionSchema)) body: InstitutionInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.patients.saveInstitution(body, user.id, id);
  }
}
