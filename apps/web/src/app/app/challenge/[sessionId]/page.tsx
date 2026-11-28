import type { Metadata } from "next";
import { pageMetadata } from "@/lib/meta";
import { ChallengeProjector } from "@/components/challenge/projector";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("ca.meta.title");
}

export default async function ChallengePage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return <ChallengeProjector sessionId={sessionId} />;
}
