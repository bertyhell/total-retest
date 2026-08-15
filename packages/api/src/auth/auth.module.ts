import { Global, Module, OnModuleInit } from '@nestjs/common';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import { AppConfig } from '../config/app-config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

// Global because guards in other modules (MediaAuthGuard, IngestGuard) need
// AuthService, and authentication is cross-cutting by nature.
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig): JwtModuleOptions => ({
        secret: config.jwtSecret,
        // jsonwebtoken types `expiresIn` as a template literal ("7d" | "15m" | …)
        // that a value read from the environment cannot satisfy statically.
        // The format is validated at sign time and documented in .env.example.
        signOptions: { expiresIn: config.jwtExpiresIn as `${number}${'s' | 'm' | 'h' | 'd'}` },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule implements OnModuleInit {
  constructor(private readonly auth: AuthService) {}

  /** Create the admin account on first boot so there is somebody to log in as. */
  async onModuleInit(): Promise<void> {
    await this.auth.seedAdminIfEmpty();
  }
}
