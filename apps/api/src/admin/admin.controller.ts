import { Body, Controller, Get, Param, Put, UseGuards } from "@nestjs/common";
import { PlanBody } from "@helpo/shared";
import type { z } from "zod";
import { ZodValidationPipe } from "../common/zod.pipe";
import { AdminGuard } from "./admin.guard";
import { AdminService } from "./admin.service";

@Controller("admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get("overview")
  overview() {
    return this.admin.overview();
  }

  /** PUT /admin/teachers/:id/plan: switch a teacher between FREE (one by one, daily limit) and PRO (parallel). */
  @Put("teachers/:id/plan")
  setPlan(@Param("id") id: string, @Body(new ZodValidationPipe(PlanBody)) body: z.infer<typeof PlanBody>) {
    return this.admin.setPlan(id, body.plan);
  }
}
