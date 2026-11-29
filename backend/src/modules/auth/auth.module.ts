import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { SecurityController } from './security.controller';

@Module({ controllers: [AuthController, SecurityController] })
export class AuthModule {}
