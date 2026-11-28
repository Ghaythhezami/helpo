import type { Metadata } from "next";
import { pageMetadata } from "@/lib/meta";
import { ArenaPlay } from "@/components/student/arena";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("meta.title.game");
}

export default async function ArenaPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  return <ArenaPlay lessonId={lessonId} />;
}
