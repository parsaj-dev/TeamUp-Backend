import { MigrationInterface, QueryRunner } from 'typeorm';

export class Initial1796956690381 implements MigrationInterface {
  name = 'Initial1796956690381';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(
      `CREATE TABLE "skills" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" text, CONSTRAINT "UQ_81f05095507fd84aa2769b4a522" UNIQUE ("name"), CONSTRAINT "PK_0d3212120f4ecedf90864d7e298" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_81f05095507fd84aa2769b4a52" ON "skills" ("name") `,
    );
    await queryRunner.query(
      `CREATE TABLE "interests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" text, CONSTRAINT "UQ_616348777087f88bb8cb743e601" UNIQUE ("name"), CONSTRAINT "PK_a2dc7b6f9a8bcf9e3f9312a879d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_616348777087f88bb8cb743e60" ON "interests" ("name") `,
    );
    await queryRunner.query(
      `CREATE TABLE "work_experiences" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "profileId" uuid NOT NULL, "dateRange" character varying NOT NULL, "workName" character varying NOT NULL, "description" text NOT NULL, CONSTRAINT "PK_3189db15aaccc2861851ea3da17" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "portfolio_projects" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "profileId" uuid NOT NULL, "title" character varying NOT NULL, "description" text NOT NULL, "tags" text NOT NULL DEFAULT '[]', "imageUrl" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_aafa8e5cadcfcc5746510e8666d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "user_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "userType" character varying, "program" character varying, "signupExperience" text, "status" character varying, "institution" character varying, "bio" text, "avatarUrl" character varying, "bannerUrl" character varying, "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "REL_8481388d6325e752cd4d7e26c6" UNIQUE ("userId"), CONSTRAINT "PK_1ec6662219f4605723f1e41b6cb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_memberships_role_enum" AS ENUM('Owner', 'Member', 'Mentor')`,
    );
    await queryRunner.query(
      `CREATE TABLE "project_memberships" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "projectId" uuid NOT NULL, "role" "public"."project_memberships_role_enum" NOT NULL, "joinedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_856d7bae2d9bddc94861d41eded" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_3d549f371c2acf326fc8993473" ON "project_memberships" ("userId", "projectId") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."tasks_status_enum" AS ENUM('To Do', 'In Progress', 'Done', 'Blocked')`,
    );
    await queryRunner.query(
      `CREATE TABLE "tasks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "milestoneId" uuid NOT NULL, "assigneeId" uuid, "name" character varying NOT NULL, "description" text NOT NULL, "status" "public"."tasks_status_enum" NOT NULL DEFAULT 'To Do', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_8d12ff38fcc62aaba2cab748772" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "milestones" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "projectId" uuid NOT NULL, "title" character varying NOT NULL, "date" TIMESTAMP WITH TIME ZONE NOT NULL, "active" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_0bdbfe399c777a6a8520ff902d9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."applications_status_enum" AS ENUM('Pending', 'Accepted', 'Declined', 'Invited')`,
    );
    await queryRunner.query(
      `CREATE TABLE "applications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "applicantId" uuid NOT NULL, "projectId" uuid NOT NULL, "status" "public"."applications_status_enum" NOT NULL DEFAULT 'Pending', "roleAppliedFor" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_938c0a27255637bde919591888f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e26f2ccd7a388ecf8f6c46c714" ON "applications" ("applicantId", "projectId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "user_project_bookmarks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "projectId" uuid NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_baaafb9a441f0917f6a9d91ccef" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_19dfbd15184429ca912f51a68e" ON "user_project_bookmarks" ("userId", "projectId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "projects" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "ownerId" uuid NOT NULL, "title" character varying NOT NULL, "description" text NOT NULL, "numOfMembers" character varying, "projectType" character varying, "mentorRequest" character varying, "preferredMentor" character varying, "requiredSkills" text NOT NULL DEFAULT '[]', "tags" text NOT NULL DEFAULT '[]', "requiredRoles" text, "imageUrl" character varying, "startDate" TIMESTAMP WITH TIME ZONE, "endDate" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_6271df0a7aed1d6c0691ce6ac50" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cognitoSub" character varying NOT NULL, "email" character varying NOT NULL, "firstName" character varying NOT NULL, "lastName" character varying NOT NULL, "preferredUsername" character varying, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_8dae86a9940f71b14c18d868b37" UNIQUE ("cognitoSub"), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8dae86a9940f71b14c18d868b3" ON "users" ("cognitoSub") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_97672ac88f789774dd47f7c8be" ON "users" ("email") `,
    );
    await queryRunner.query(
      `CREATE TABLE "user_profile_skills" ("profileId" uuid NOT NULL, "skillId" uuid NOT NULL, CONSTRAINT "PK_083bdc4af192465eb44f5631c9f" PRIMARY KEY ("profileId", "skillId"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9f95ff804136fa4ea8b1bfe823" ON "user_profile_skills" ("profileId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_39467addf238f304556ff1d92c" ON "user_profile_skills" ("skillId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "user_profile_interests" ("profileId" uuid NOT NULL, "interestId" uuid NOT NULL, CONSTRAINT "PK_519351a1844551fcda226ac131d" PRIMARY KEY ("profileId", "interestId"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4b15bb4dd529ba31093c4e7049" ON "user_profile_interests" ("profileId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c4fd23d00bfdcb90fdba310c80" ON "user_profile_interests" ("interestId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "work_experiences" ADD CONSTRAINT "FK_7c38234563a146ba674d48b96a2" FOREIGN KEY ("profileId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "portfolio_projects" ADD CONSTRAINT "FK_7ebdeef9bf813488d72eed1d864" FOREIGN KEY ("profileId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profiles" ADD CONSTRAINT "FK_8481388d6325e752cd4d7e26c6d" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_memberships" ADD CONSTRAINT "FK_bd67b3007ede89cb06a0c8a5abd" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_memberships" ADD CONSTRAINT "FK_5f19347882ccafc35f4c7293abd" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_6dc5020fc4c6814347816455e7a" FOREIGN KEY ("milestoneId") REFERENCES "milestones"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" ADD CONSTRAINT "FK_9a16d2c86252529f622fa53f1e3" FOREIGN KEY ("assigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "milestones" ADD CONSTRAINT "FK_662a1f9d865fe49768fa369fd0f" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "applications" ADD CONSTRAINT "FK_909867e55cc94e350ae38383cb5" FOREIGN KEY ("applicantId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "applications" ADD CONSTRAINT "FK_19840be159549c33730e4393439" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_project_bookmarks" ADD CONSTRAINT "FK_0486348a3ae1c81c92599225cb1" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_project_bookmarks" ADD CONSTRAINT "FK_28f3cf2190627d06078e22f4352" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "projects" ADD CONSTRAINT "FK_a8e7e6c3f9d9528ed35fe5bae33" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_skills" ADD CONSTRAINT "FK_9f95ff804136fa4ea8b1bfe823e" FOREIGN KEY ("profileId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_skills" ADD CONSTRAINT "FK_39467addf238f304556ff1d92cd" FOREIGN KEY ("skillId") REFERENCES "skills"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_interests" ADD CONSTRAINT "FK_4b15bb4dd529ba31093c4e70496" FOREIGN KEY ("profileId") REFERENCES "user_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_interests" ADD CONSTRAINT "FK_c4fd23d00bfdcb90fdba310c808" FOREIGN KEY ("interestId") REFERENCES "interests"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_profile_interests" DROP CONSTRAINT "FK_c4fd23d00bfdcb90fdba310c808"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_interests" DROP CONSTRAINT "FK_4b15bb4dd529ba31093c4e70496"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_skills" DROP CONSTRAINT "FK_39467addf238f304556ff1d92cd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profile_skills" DROP CONSTRAINT "FK_9f95ff804136fa4ea8b1bfe823e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "projects" DROP CONSTRAINT "FK_a8e7e6c3f9d9528ed35fe5bae33"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_project_bookmarks" DROP CONSTRAINT "FK_28f3cf2190627d06078e22f4352"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_project_bookmarks" DROP CONSTRAINT "FK_0486348a3ae1c81c92599225cb1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "applications" DROP CONSTRAINT "FK_19840be159549c33730e4393439"`,
    );
    await queryRunner.query(
      `ALTER TABLE "applications" DROP CONSTRAINT "FK_909867e55cc94e350ae38383cb5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "milestones" DROP CONSTRAINT "FK_662a1f9d865fe49768fa369fd0f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" DROP CONSTRAINT "FK_9a16d2c86252529f622fa53f1e3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tasks" DROP CONSTRAINT "FK_6dc5020fc4c6814347816455e7a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_memberships" DROP CONSTRAINT "FK_5f19347882ccafc35f4c7293abd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_memberships" DROP CONSTRAINT "FK_bd67b3007ede89cb06a0c8a5abd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_profiles" DROP CONSTRAINT "FK_8481388d6325e752cd4d7e26c6d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "portfolio_projects" DROP CONSTRAINT "FK_7ebdeef9bf813488d72eed1d864"`,
    );
    await queryRunner.query(
      `ALTER TABLE "work_experiences" DROP CONSTRAINT "FK_7c38234563a146ba674d48b96a2"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c4fd23d00bfdcb90fdba310c80"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4b15bb4dd529ba31093c4e7049"`,
    );
    await queryRunner.query(`DROP TABLE "user_profile_interests"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_39467addf238f304556ff1d92c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9f95ff804136fa4ea8b1bfe823"`,
    );
    await queryRunner.query(`DROP TABLE "user_profile_skills"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_97672ac88f789774dd47f7c8be"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8dae86a9940f71b14c18d868b3"`,
    );
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TABLE "projects"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_19dfbd15184429ca912f51a68e"`,
    );
    await queryRunner.query(`DROP TABLE "user_project_bookmarks"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e26f2ccd7a388ecf8f6c46c714"`,
    );
    await queryRunner.query(`DROP TABLE "applications"`);
    await queryRunner.query(`DROP TYPE "public"."applications_status_enum"`);
    await queryRunner.query(`DROP TABLE "milestones"`);
    await queryRunner.query(`DROP TABLE "tasks"`);
    await queryRunner.query(`DROP TYPE "public"."tasks_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3d549f371c2acf326fc8993473"`,
    );
    await queryRunner.query(`DROP TABLE "project_memberships"`);
    await queryRunner.query(
      `DROP TYPE "public"."project_memberships_role_enum"`,
    );
    await queryRunner.query(`DROP TABLE "user_profiles"`);
    await queryRunner.query(`DROP TABLE "portfolio_projects"`);
    await queryRunner.query(`DROP TABLE "work_experiences"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_616348777087f88bb8cb743e60"`,
    );
    await queryRunner.query(`DROP TABLE "interests"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_81f05095507fd84aa2769b4a52"`,
    );
    await queryRunner.query(`DROP TABLE "skills"`);
  }
}
