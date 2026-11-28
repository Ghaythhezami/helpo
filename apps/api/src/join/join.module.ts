import { Module } from "@nestjs/common";
import { ChallengeModule } from "../challenge/challenge.module";
import { JoinController } from "./join.controller";
import { JoinService } from "./join.service";

@Module({ imports: [ChallengeModule], controllers: [JoinController], providers: [JoinService] })
export class JoinModule {}
