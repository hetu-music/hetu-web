import XiangClient from "@/components/lab/places/XiangClient";
import { alsoSeen, type AlsoSeen } from "@/components/lab/places/xiang-data";
import type { Place } from "@/lib/places/types";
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
  title: "河图志 · 湘水原型",
  robots: { index: false, follow: false },
};

export default async function PlacesXiangLabPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  let places: Place[] = [];
  let also: AlsoSeen = {};
  try {
    const [placeList, lyrics, index] = await Promise.all([
      getPlaces(locale),
      // 一律按简体找词，找到以后再转字形
      getCachedLyricsLines("zh-CN"),
      loadImageryIndex(),
    ]);
    places = placeList;
    also = alsoSeen(
      placeList,
      lyrics,
      new Map(index.songs.map((s) => [s.id, s.title])),
      locale === "zh-TW" ? (s) => toTraditional(s) ?? s : (s) => s,
    );
  } catch (e) {
    console.error("[lab/places/xiang] 加载河图志失败", e);
  }
  return <XiangClient places={places} also={also} />;
}

export const revalidate = 21600;
