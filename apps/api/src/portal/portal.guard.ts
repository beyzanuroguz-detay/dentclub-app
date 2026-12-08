import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { TokenService } from '../auth/token.service';
import { Database, DB } from '../db/db.module';
import { patients } from '../db/schema';

/** Hasta portalı koruması: yalnız hasta token'ı (issuer dentclub-hasta) geçer. */
@Injectable()
export class PortalGuard implements CanActivate {
  constructor(private readonly tokens: TokenService, @Inject(DB) private readonly db: Database) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Giriş yapmanız gerekiyor.');
    let id: string;
    try {
      id = await this.tokens.verifyPatient(header.slice(7));
    } catch {
      throw new UnauthorizedException('Oturum geçersiz ya da süresi dolmuş.');
    }
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new UnauthorizedException('Oturum geçersiz ya da süresi dolmuş.');
    req.patientId = p.id;
    return true;
  }
}

export const CurrentPatient = createParamDecorator((_: unknown, ctx: ExecutionContext): string => ctx.switchToHttp().getRequest().patientId);
