import { Module } from "@nestjs/common";
import { ChallengeModule } from "../challenge/challenge.module";
import { JoinService } from "../join/join.service";
import { GamificationService } from "./gamification.service";
import { PlayController } from "./play.controller";
import { PlayService } from "./play.service";
import { PracticeService } from "./practice.service";

@Module({ imports: [ChallengeModule], controllers: [PlayController], providers: [PlayService, PracticeService, GamificationService, JoinService] })
export class PlayModule {}
