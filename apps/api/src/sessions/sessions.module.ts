import { Module } from "@nestjs/common";
import { ChallengeModule } from "../challenge/challenge.module";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";

@Module({ imports: [ChallengeModule], controllers: [SessionsController], providers: [SessionsService], exports: [SessionsService] })
export class SessionsModule {}
