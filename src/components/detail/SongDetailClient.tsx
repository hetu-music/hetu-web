"use client";

import { CommentsProvider } from "@/components/detail/comments/CommentsContext";
import CommentSheet from "@/components/detail/comments/CommentSheet";
import AcousticsSection from "@/components/detail/AcousticsSection";
import CommentsSection from "@/components/detail/comments/CommentsSection";
import { SupplementsSection } from "@/components/detail/Collations";
import CreatorNotes from "@/components/detail/CreatorNotes";
import DisputeNotice from "@/components/detail/DisputeNotice";
import ImageryCaption from "@/components/detail/ImageryCaption";
import LyricsFolio, { scrollToLine } from "@/components/detail/LyricsFolio";
import RelatedWorks from "@/components/detail/RelatedWorks";
import ScoreSection from "@/components/detail/ScoreSection";
import {
  type NavItem,
  ReadingProgress,
  SectionPlaceNav,
} from "@/components/detail/SectionNav";
import SongColophon from "@/components/detail/SongColophon";
import SongHero from "@/components/detail/SongHero";
import FavoriteButton from "@/components/shared/FavoriteButton";
import FloatingActionButtons from "@/components/shared/FloatingActionButtons";
import { addToast } from "@/components/ui/toast";
import TopBar, { type TopBarAction } from "@/components/shared/topbar/TopBar";
import { useUserContext } from "@/context/UserContext";
import { useScrollTop } from "@/hooks/ui/useScrollTop";
import type { SongDetailClientProps, SongImageryMark } from "@/lib/types";
import {
  resolveCollations,
  sortSupplements,
} from "@/lib/utils/utils-collations";
import { buildFolio, markLines, parseNotes } from "@/lib/utils/utils-folio";
import { whenIdle } from "@/lib/utils/idle";
import { sharePage } from "@/lib/utils/share";
import { getCoverUrl, getNmnUrl } from "@/lib/utils/utils-song";
import {
  type CoverTone,
  NEUTRAL_TONE,
  toneFromImage,
} from "@/lib/utils/utils-tone";
import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import React, { useCallback, useEffect, useMemo, useState } from "react";

// 看大图的面板（缩放、拖动、旋转）单独分包：只有点封面、乐谱才用得到，不放进首屏的包里。
// 页面空闲时预先下载，第一次点开不用等
const loadImageModal = () => import("@/components/shared/ImageModal");
const ImageModal = dynamic(loadImageModal, { ssr: false });

/** 题签最多展示的意象数 */
const STRIP_LIMIT = 7;

const SongDetailClient: React.FC<SongDetailClientProps> = ({
  song,
  imagery,
  excerpt,
  collations,
  acoustics,
}) => {
  const t = useTranslations("song");
  const tNav = useTranslations("common.nav");
  const { user, loaded: userLoaded } = useUserContext();
  const hasBenefits = userLoaded && !!user?.hasBenefits;

  const [tone, setTone] = useState<CoverTone | null>(null);
  const [activeImagery, setActiveImagery] = useState<number | null>(null);
  const [imageModal, setImageModal] = useState<{
    src: string;
    alt: string;
    title: string;
    layout?: "fit" | "scroll";
  } | null>(null);
  // 打开过一次才挂载；之后留着，关闭时才放得完退场动画
  const [modalMounted, setModalMounted] = useState(false);
  if (imageModal && !modalMounted) setModalMounted(true);
  useEffect(() => whenIdle(() => void loadImageModal()), []);

  // ── 正文与意象 ──────────────────────────────────────────────────────────
  const folio = useMemo(
    () =>
      buildFolio(song.lyrics, {
        title: song.title,
        lyricsStart: song.lyrics_start,
      }),
    [song.lyrics, song.title, song.lyrics_start],
  );
  const notes = useMemo(() => parseNotes(song.comment), [song.comment]);
  const anchorCtx = useMemo(
    () => ({ lines: folio.lines, paragraphs: notes?.paragraphs ?? [] }),
    [folio.lines, notes],
  );
  // 同一张表里，挂在歌词上的是校记，记在整首歌上的是补遗
  const collationByLine = useMemo(
    () =>
      resolveCollations(
        collations.filter((c) => c.anchor === "lyrics"),
        anchorCtx,
      ).byLine,
    [collations, anchorCtx],
  );
  const supplements = useMemo(
    () => sortSupplements(collations.filter((c) => c.anchor === "song")),
    [collations],
  );
  const marked = useMemo(
    () => markLines(folio.lines, imagery.marks),
    [folio.lines, imagery.marks],
  );
  const markById = useMemo(
    () => new Map(imagery.marks.map((m) => [m.id, m])),
    [imagery.marks],
  );

  // 每个意象在本曲写到的句数与首次出现位置
  const lineStats = useMemo(() => {
    const stats = new Map<number, { count: number; first: number }>();
    marked.forEach((line, i) => {
      for (const id of line.ids) {
        const s = stats.get(id);
        if (s) s.count += 1;
        else stats.set(id, { count: 1, first: i });
      }
    });
    return stats;
  }, [marked]);

  // 题签：只列正文里找得到的意象；本曲写得多的在前，同数时全库少见的在前
  const stripMarks = useMemo(() => {
    return imagery.marks
      .filter((m) => lineStats.has(m.id))
      .sort((a, b) => {
        const diff =
          (lineStats.get(b.id)?.count ?? 0) - (lineStats.get(a.id)?.count ?? 0);
        return diff !== 0 ? diff : a.songCount - b.songCount;
      })
      .slice(0, STRIP_LIMIT);
  }, [imagery.marks, lineStats]);
  const visibleImageryCount = lineStats.size;

  const selectImagery = useCallback((id: number | null) => {
    setActiveImagery(id);
  }, []);

  const selectFromStrip = useCallback(
    (id: number) => {
      setActiveImagery((prev) => (prev === id ? null : id));
      // 滚到该意象第一次出现的那一句附近
      const first = lineStats.get(id)?.first;
      if (first !== undefined) scrollToLine(first);
    },
    [lineStats],
  );

  const closeCaption = useCallback(() => setActiveImagery(null), []);
  const activeMark: SongImageryMark | null =
    activeImagery !== null ? (markById.get(activeImagery) ?? null) : null;

  // ── 其他交互 ────────────────────────────────────────────────────────────
  const handleShare = useCallback(async () => {
    const artistText = song.artist ? ` - ${song.artist.join("、")}` : "";
    const outcome = await sharePage({
      title: t("shareTitle"),
      text: t("shareText", { title: song.title, artist: artistText }),
    });
    if (outcome === "copied") addToast("success", t("copySuccess"));
    else if (outcome === "failed") addToast("error", t("copyError"));
  }, [song.title, song.artist, t]);

  const handleCoverLoad = useCallback((img: HTMLImageElement) => {
    setTone(toneFromImage(img) ?? NEUTRAL_TONE);
  }, []);

  const tocItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [{ id: "info", label: t("folio.sections.cover") }];
    if (notes) items.push({ id: "notes", label: t("folio.sections.notes") });
    if (supplements.length > 0)
      items.push({ id: "supplements", label: t("folio.sections.supplements") });
    items.push({ id: "lyrics", label: t("folio.sections.text") });
    if (acoustics)
      items.push({ id: "acoustics", label: t("folio.sections.acoustics") });
    if (song.nmn_status)
      items.push({ id: "score", label: t("sections.score") });
    items.push({ id: "comments", label: t("folio.sections.comments") });
    items.push({ id: "colophon", label: t("folio.sections.colophon") });
    if (imagery.related.length > 0)
      items.push({ id: "related", label: t("folio.sections.related") });
    return items;
  }, [
    acoustics,
    song.nmn_status,
    imagery.related.length,
    notes,
    supplements.length,
    t,
  ]);

  const topBarActions = useMemo<TopBarAction[]>(
    () => [
      {
        key: "share",
        icon: Share2,
        label: tNav("share"),
        onClick: handleShare,
      },
    ],
    [tNav, handleShare],
  );

  const appliedTone = tone ?? NEUTRAL_TONE;

  return (
    <div
      className="relative min-h-screen overflow-x-clip bg-[#FAFAFA] dark:bg-[#0B0F19] transition-colors duration-500 [--tone:var(--tone-light)] dark:[--tone:var(--tone-dark)]"
      style={
        {
          "--tone-light": appliedTone.light,
          "--tone-dark": appliedTone.dark,
        } as React.CSSProperties
      }
    >
      {/* 封面取色铺底：取到颜色后缓缓晕开 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-225 transition-opacity duration-1400 ease-out"
        style={{
          opacity: tone ? 1 : 0,
          background: `radial-gradient(ellipse 70% 55% at 18% 0%, ${appliedTone.wash}, transparent 70%), radial-gradient(ellipse 50% 40% at 95% 10%, ${appliedTone.wash}, transparent 70%)`,
        }}
      />

      <TopBar
        exit={{ kind: "back" }}
        nav={
          <SectionPlaceNav
            title={song.title}
            items={tocItems}
            tocLabel={t("folio.toc")}
          />
        }
        pinned={<FavoriteButton songId={song.id} />}
        actions={topBarActions}
      >
        <ImageryCaption
          mark={activeMark}
          lineCount={
            activeImagery !== null
              ? (lineStats.get(activeImagery)?.count ?? 0)
              : 0
          }
          onClose={closeCaption}
        />
        <ReadingProgress />
      </TopBar>

      <CommentsProvider
        songId={song.id}
        anchorCtx={anchorCtx}
        onSheetOpen={closeCaption}
      >
        <main className="relative pt-32 md:pt-40 pb-32 max-w-6xl mx-auto px-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
          {song.dispute_note && <DisputeNotice note={song.dispute_note} />}

          <SongHero
            song={song}
            stripMarks={stripMarks}
            imageryTotal={visibleImageryCount}
            excerpt={excerpt}
            activeImagery={activeImagery}
            showPlayer={hasBenefits}
            onSelectImagery={selectFromStrip}
            onCoverLoad={handleCoverLoad}
            onOpenCover={() =>
              setImageModal({
                src: getCoverUrl(song),
                alt: song.album || song.title,
                title: t("coverTitle", { title: song.title }),
              })
            }
          />

          {notes && <CreatorNotes notes={notes} />}

          {supplements.length > 0 && (
            <SupplementsSection supplements={supplements} />
          )}

          <LyricsFolio
            songId={song.id}
            rawLyrics={song.lyrics}
            lines={folio.lines}
            marked={marked}
            markById={markById}
            activeImagery={activeImagery}
            onSelectImagery={selectImagery}
            collationByLine={collationByLine}
          />

          {acoustics && (
            <AcousticsSection
              songId={song.id}
              duration={song.length ?? null}
              acoustics={acoustics}
              lines={folio.lines}
            />
          )}

          {song.nmn_status && (
            <ScoreSection
              song={song}
              onOpen={() =>
                setImageModal({
                  src: getNmnUrl(song),
                  alt: t("scoreTitle", { title: song.title }),
                  title: t("scoreTitle", { title: song.title }),
                  layout: "scroll",
                })
              }
            />
          )}

          <CommentsSection />

          <SongColophon
            song={song}
            credits={folio.credits}
            notices={folio.notices}
          />

          <RelatedWorks songs={imagery.related} />
        </main>

        <CommentSheet />
      </CommentsProvider>

      <ScrollFab />

      {modalMounted && (
        <ImageModal
          isOpen={imageModal !== null}
          onClose={() => setImageModal(null)}
          src={imageModal?.src ?? ""}
          alt={imageModal?.alt ?? ""}
          title={imageModal?.title ?? ""}
          layout={imageModal?.layout}
        />
      )}
    </div>
  );
};

export default SongDetailClient;

/** 回到顶部的显隐随滚动变化，放在这里，免得整页跟着重渲染 */
function ScrollFab() {
  const { showScrollTop, scrollToTop } = useScrollTop();
  return (
    <FloatingActionButtons
      showScrollTop={showScrollTop}
      onScrollToTop={scrollToTop}
    />
  );
}
