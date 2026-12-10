import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IMAGE_MAX_BYTES, type StockMoveQuery } from '@dentclub/shared';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import type { UploadedFileLike } from '../dental/images.service';
import {
  cycleQuerySchema, cycleSchema, deviceEventSchema, deviceSchema, stockAdjustSchema, stockItemSchema, stockMoveQuerySchema, stockReceiveSchema,
  type CycleParsed, type DeviceEventParsed, type DeviceParsed, type StockAdjustParsed, type StockItemParsed, type StockReceiveParsed,
} from './stock.schema';
import { StockService } from './stock.service';

/** Stok, cihaz ve sterilizasyon (Z-01…Z-06): hekim, asistan ve yönetici stok:yaz. */
@Controller()
@RequirePermission('stok:yaz')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get('stock/overview')
  overview() {
    return this.stock.overview();
  }

  @Get('stock/items')
  items(@Query('all') all?: string) {
    return this.stock.items(all === '1');
  }

  @Post('stock/items')
  createItem(@Body(new ZodPipe(stockItemSchema)) body: StockItemParsed, @CurrentUser() user: AuthUser) {
    return this.stock.saveItem(body, user);
  }

  @Patch('stock/items/:id')
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stockItemSchema)) body: StockItemParsed, @CurrentUser() user: AuthUser) {
    return this.stock.saveItem(body, user, id);
  }

  @Post('stock/items/:id/receive')
  receive(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stockReceiveSchema)) body: StockReceiveParsed, @CurrentUser() user: AuthUser) {
    return this.stock.receive(id, body, user);
  }

  @Post('stock/items/:id/adjust')
  adjust(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(stockAdjustSchema)) body: StockAdjustParsed, @CurrentUser() user: AuthUser) {
    return this.stock.adjust(id, body, user);
  }

  /** Sipariş listesinde "sipariş verildi" işareti (tekrar çağrılınca kalkar). */
  @Post('stock/items/:id/ordered')
  ordered(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.stock.toggleOrdered(id, user);
  }

  @Get('stock/orders')
  orders() {
    return this.stock.orderList();
  }

  @Get('stock/moves')
  moves(@Query(new ZodPipe(stockMoveQuerySchema)) q: StockMoveQuery, @CurrentUser() user: AuthUser) {
    return this.stock.moves(q, user);
  }

  /** Seansta seçilebilecek lotlar (lot izlenen, stokta, SKT'si geçmemiş). */
  @Get('stock/lots')
  lots() {
    return this.stock.lotOptions();
  }

  @Get('devices')
  devices() {
    return this.stock.devices();
  }

  @Post('devices')
  createDevice(@Body(new ZodPipe(deviceSchema)) body: DeviceParsed, @CurrentUser() user: AuthUser) {
    return this.stock.saveDevice(body, user);
  }

  @Patch('devices/:id')
  updateDevice(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(deviceSchema)) body: DeviceParsed, @CurrentUser() user: AuthUser) {
    return this.stock.saveDevice(body, user, id);
  }

  @Post('devices/:id/events')
  deviceEvent(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(deviceEventSchema)) body: DeviceEventParsed, @CurrentUser() user: AuthUser) {
    return this.stock.deviceEvent(id, body, user);
  }

  @Get('autoclave')
  cycles(@Query(new ZodPipe(cycleQuerySchema)) q: { from?: string; to?: string }) {
    return this.stock.cycles(q);
  }

  @Post('autoclave')
  @UseInterceptors(FileInterceptor('receipt', { limits: { fileSize: IMAGE_MAX_BYTES, files: 1 } }))
  createCycle(@UploadedFile() file: UploadedFileLike | undefined, @Body(new ZodPipe(cycleSchema)) body: CycleParsed, @CurrentUser() user: AuthUser) {
    return this.stock.createCycle(body, file, user);
  }

  @Get('autoclave/:id/receipt')
  async receipt(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void }) {
    const f = await this.stock.receipt(id);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(f.stream, { type: f.mime, length: f.bytes });
  }
}
