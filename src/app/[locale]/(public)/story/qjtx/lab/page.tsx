import InkStory from "@/components/story/qjtx/ink/InkStory";
import { getQjtxTimeline } from "@/lib/server/service-story";
import { setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

/** 滚动叙事轻量版的打样，只在开发环境打开 */

type Props = {
  params: Promise<{ locale: string }>;
};

export const metadata: Metadata = {
  title: "倾尽天下 · 打样",
  robots: { index: false, follow: false },
};

export default async function QjtxLabPage({ params }: Props) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  return <InkStory events={await getQjtxTimeline()} />;
}
