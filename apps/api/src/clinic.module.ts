import { Module } from '@nestjs/common';
import { AnamnesisController } from './anamnesis/anamnesis.controller';
import { AnamnesisService } from './anamnesis/anamnesis.service';
import { AppointmentsController } from './appointments/appointments.controller';
import { AppointmentsService } from './appointments/appointments.service';
import { AccessLogService } from './common/access-log.service';
import { MetaController } from './meta/meta.controller';
import { PatientsController } from './patients/patients.controller';
import { PatientsService } from './patients/patients.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

/** Klinik iş modülleri: meta listeler, hasta, randevu, pano, raporlar. */
@Module({
  controllers: [MetaController, PatientsController, AppointmentsController, ReportsController, UsersController, AnamnesisController],
  providers: [AccessLogService, PatientsService, AppointmentsService, ReportsService, UsersService, AnamnesisService],
})
export class ClinicModule {}
