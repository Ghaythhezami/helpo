import type { Metadata } from "next";
import { pageMetadata } from "@/lib/meta";
import { LessonQuest } from "@/components/student/lesson-quest";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("meta.title.game");
}

export default async function QuestPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  return <LessonQuest lessonId={lessonId} />;
}
