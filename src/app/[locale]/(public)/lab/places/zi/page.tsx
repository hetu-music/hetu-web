import ZiClient from "@/components/lab/places/ZiClient";
import { buildSpots, type ZiSpot } from "@/components/lab/places/zi-data";
import { loadImageryIndex } from "@/lib/server/imagery-index";
import { getCachedLyricsLines } from "@/lib/server/service-lyrics-lines";
import { getPlaces } from "@/lib/server/service-places";
import { toTraditional } from "@/lib/utils/utils-convert";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

type Props = {
  params: Promise<{ locale: string }>;
};

export const metadata: Metadata = {
  title: "河图志 · 字图原型",
  robots: { index: false, follow: false },
};

export default async function PlacesZiLabPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  let spots: ZiSpot[] = [];
  try {
    const [places, lyrics, index] = await Promise.all([
      getPlaces("zh-CN"),
      getCachedLyricsLines("zh-CN"),
      loadImageryIndex(),
    ]);
    spots = buildSpots(
      places,
      lyrics,
      new Map(index.songs.map((s) => [s.id, s])),
      locale === "zh-TW" ? (s) => toTraditional(s) ?? s : (s) => s,
    );
  } catch (e) {
    console.error("[lab/places/zi] 加载河图志失败", e);
  }
  return <ZiClient spots={spots} />;
}

export const revalidate = 21600;
