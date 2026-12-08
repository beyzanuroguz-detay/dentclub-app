import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IMAGE_MAX_BYTES } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { examinationSchema, imageMetaSchema, toothRecordSchema, type ExaminationParsed, type ImageMetaParsed, type ToothRecordParsed } from './dental.schema';
import { DentalService } from './dental.service';
import { ImagesService, type UploadedFileLike } from './images.service';

/**
 * Muayene ve şema: görmek hasta:oku; yazmak yalnız hekim (seans:onayla).
 * Görüntü yüklemek hasta:yaz (asistan da röntgen yükler).
 */
@Controller()
export class DentalController {
  constructor(
    private readonly dental: DentalService,
    private readonly images: ImagesService,
  ) {}

  @RequirePermission('hasta:oku')
  @Get('patients/:id/chart')
  chart(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dental.chart(id, user);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id/teeth/:tooth')
  tooth(@Param('id', ParseUUIDPipe) id: string, @Param('tooth', ParseIntPipe) tooth: number, @CurrentUser() user: AuthUser) {
    return this.dental.tooth(id, tooth, user);
  }

  @RequirePermission('seans:onayla')
  @Post('patients/:id/examinations')
  examine(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(examinationSchema)) body: ExaminationParsed, @CurrentUser() user: AuthUser) {
    return this.dental.createExamination(id, body, user);
  }

  @RequirePermission('hasta:oku')
  @Get('examinations/:id')
  examination(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dental.examination(id, user);
  }

  @RequirePermission('seans:onayla')
  @Post('patients/:id/tooth-records')
  addRecord(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(toothRecordSchema)) body: ToothRecordParsed, @CurrentUser() user: AuthUser) {
    return this.dental.addRecord(id, body, user);
  }

  @RequirePermission('seans:onayla')
  @Post('tooth-records/:id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.dental.closeRecord(id, user);
  }

  @RequirePermission('hasta:oku')
  @Get('patients/:id/images')
  listImages(@Param('id', ParseUUIDPipe) id: string, @Query('tooth') tooth: string | undefined, @CurrentUser() user: AuthUser) {
    return this.images.list(id, user, tooth ? Number(tooth) : undefined);
  }

  @RequirePermission('hasta:yaz')
  @Post('patients/:id/images')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMAGE_MAX_BYTES, files: 1 } }))
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedFileLike | undefined,
    @Body(new ZodPipe(imageMetaSchema)) meta: ImageMetaParsed,
    @CurrentUser() user: AuthUser,
  ) {
    return this.images.upload(id, file, meta, user);
  }

  @RequirePermission('hasta:oku')
  @Get('images/:id/file')
  async file(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void }) {
    const f = await this.images.file(id, user);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(f.stream, { type: f.mime, length: f.bytes });
  }
}
