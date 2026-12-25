import { Module } from '@nestjs/common';
import { AdminExperiencesController } from './admin-experiences.controller';
import { AdminProfileController } from './admin-profile.controller';
import { AdminProjectsController } from './admin-projects.controller';
import { AdminTechStacksController } from './admin-tech-stacks.controller';
import { InternalProjectsController } from './internal-projects.controller';
import { PortfolioController } from './portfolio.controller';

// 포트폴리오 API. M4-01에서는 계약만 고정하고 모든 핸들러가 501이다(서비스는 M4-02·M4-03).
@Module({
  controllers: [
    PortfolioController,
    InternalProjectsController,
    AdminProjectsController,
    AdminExperiencesController,
    AdminTechStacksController,
    AdminProfileController,
  ],
})
export class PortfolioModule {}
