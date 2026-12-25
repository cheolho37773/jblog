import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { AdminExperiencesController } from './admin-experiences.controller';
import { AdminExperiencesService } from './admin-experiences.service';
import { AdminProfileController } from './admin-profile.controller';
import { AdminProfileService } from './admin-profile.service';
import { AdminProjectsController } from './admin-projects.controller';
import { AdminProjectsService } from './admin-projects.service';
import { AdminTechStacksController } from './admin-tech-stacks.controller';
import { AdminTechStacksService } from './admin-tech-stacks.service';
import { InternalProjectsController } from './internal-projects.controller';
import { PortfolioController } from './portfolio.controller';
import { PortfolioPublicService } from './portfolio-public.service';
import { ProjectsPublicService } from './projects-public.service';

// 포트폴리오 API: 공개·내부 조회와 관리자의 프로젝트·경력·기술스택·프로필 관리.
@Module({
  imports: [MediaModule],
  controllers: [
    PortfolioController,
    InternalProjectsController,
    AdminProjectsController,
    AdminExperiencesController,
    AdminTechStacksController,
    AdminProfileController,
  ],
  providers: [
    PortfolioPublicService,
    ProjectsPublicService,
    AdminProjectsService,
    AdminTechStacksService,
    AdminExperiencesService,
    AdminProfileService,
  ],
})
export class PortfolioModule {}
