import { Module } from '@nestjs/common';
import { AuthController } from './authController.js';
import { AuthService } from './authService.js';
import { MeController } from './meController.js';
import { PasswordService } from './passwordService.js';
import { SessionService } from './sessionService.js';
import { TokenService } from './tokenService.js';
import { UsersService } from './usersService.js';

@Module({
  controllers: [AuthController, MeController],
  providers: [
    AuthService,
    PasswordService,
    SessionService,
    TokenService,
    UsersService,
  ],
  // The global AuthGuard (registered in AppModule) needs these two.
  exports: [SessionService, TokenService],
})
export class AuthModule {}
