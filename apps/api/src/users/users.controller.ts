import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import {
  createUserSchema,
  passwordSchema,
  updateUserSchema,
  UsersService,
  type CreateUserInput,
  type UpdateUserInput,
} from './users.service';

const resetSchema = z.object({ password: passwordSchema });

/** Ayarlar > Kullanıcılar. Yalnız ayar:yonet (yönetici). */
@RequirePermission('ayar:yonet')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body(new ZodPipe(createUserSchema)) body: CreateUserInput, @CurrentUser() actor: AuthUser) {
    return this.users.create(body, actor);
  }

  @Put(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateUserSchema)) body: UpdateUserInput, @CurrentUser() actor: AuthUser) {
    return this.users.update(id, body, actor);
  }

  @Post(':id/password')
  @HttpCode(204)
  async reset(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resetSchema)) body: { password: string }, @CurrentUser() actor: AuthUser) {
    await this.users.resetPassword(id, body.password, actor);
  }
}
