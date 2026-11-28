import type { Metadata } from "next";
import { pageMetadata } from "@/lib/meta";
import { ChallengePlay } from "@/components/student/challenge-play";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("ca.meta.title");
}

export default async function ChallengePage({ params }: { params: Promise<{ sessionId: string }> }) {
  return <ChallengePlay sessionId={(await params).sessionId} />;
}
