import type { Metadata } from "next";
import { pageMetadata } from "@/lib/meta";
import { OnboardingScreen } from "@/components/teacher/onboarding-screen";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("meta.title.welcome");
}

export default function WelcomePage() {
  return <OnboardingScreen />;
}
