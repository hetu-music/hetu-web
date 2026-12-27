import AnalysisClient from "@/components/lab/analysis/AnalysisClient";
import { setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";

type Props = {
  params: Promise<{ locale: string }>;
};

export const metadata: Metadata = {
  title: "音乐分析样品",
  robots: { index: false, follow: false },
};

export default async function AnalysisLabPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <AnalysisClient />;
}
