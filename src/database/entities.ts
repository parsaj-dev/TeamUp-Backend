import { User } from '../users/user.entity';
import { UserProfile } from '../profiles/profile.entity';
import { Skill } from '../skills/skill.entity';
import { Interest } from '../interests/interest.entity';
import { WorkExperience } from '../work-experiences/work-experience.entity';
import { Project } from '../projects/project.entity';
import { ProjectMembership } from '../projects/project-membership.entity';
import { Milestone } from '../milestones/milestone.entity';
import { Task } from '../tasks/task.entity';
import { Application } from '../applications/application.entity';
import { Bookmark } from '../bookmarks/bookmark.entity';
import { PortfolioProject } from '../portfolio-projects/portfolio-project.entity';

export const entities = [
  User,
  UserProfile,
  Skill,
  Interest,
  WorkExperience,
  Project,
  ProjectMembership,
  Milestone,
  Task,
  Application,
  Bookmark,
  PortfolioProject,
];
