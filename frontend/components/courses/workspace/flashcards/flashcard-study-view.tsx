"use client";

import { useState, useEffect, useCallback, useMemo, useTransition } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Shuffle,
  FileText,
  Sparkles,
  CheckCircle2,
  Filter,
  AlertCircle,
  Trophy,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { PdfPreviewDialog } from "../pdf-preview-dialog";
import {
  rateFlashcardAction,
  resetDeckProgressAction,
} from "@/actions/flashcards";
import type { CourseWithStats } from "@/types/course";
import type { DocumentItem } from "@/types/document";
import type {
  FlashcardDeckDetail,
  FlashcardItem,
  FlashcardRating,
} from "@/types/flashcard";

interface FlashcardStudyViewProps {
  course: CourseWithStats;
  deck: FlashcardDeckDetail;
  documents: DocumentItem[];
}

const RATING_BADGE_STYLES: Record<FlashcardRating, string> = {
  NEW: "bg-muted text-muted-foreground border-border/70",
  HARD: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  MEDIUM: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  EASY: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
};

export function FlashcardStudyView({
  course,
  deck,
  documents,
}: FlashcardStudyViewProps) {
  const [cards, setCards] = useState<FlashcardItem[]>(deck.cards);
  const [filterMode, setFilterMode] = useState<"all" | "review">("all");
  const [cardOrder, setCardOrder] = useState<string[]>(() =>
    deck.cards.map((c) => c.id)
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [showDetachedExcerpt, setShowDetachedExcerpt] = useState(false);
  const [sessionRatings, setSessionRatings] = useState<
    Record<string, FlashcardRating>
  >({});

  // PDF citation preview state
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [previewPage, setPreviewPage] = useState<number | undefined>(undefined);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const [isResetPending, startResetTransition] = useTransition();

  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const docMap = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  // Active study queue respecting order and filter
  const queue = useMemo(() => {
    const ordered = cardOrder
      .map((id) => cardMap.get(id))
      .filter((c): c is FlashcardItem => Boolean(c));

    if (filterMode === "review") {
      return ordered.filter((c) => c.rating !== "EASY");
    }
    return ordered;
  }, [cardOrder, cardMap, filterMode]);

  const currentCard = queue[currentIndex] ?? null;

  // Live mastery stats across the entire deck
  const stats = useMemo(() => {
    let easy = 0;
    let medium = 0;
    let hard = 0;
    let fresh = 0;
    for (const c of cards) {
      if (c.rating === "EASY") easy++;
      else if (c.rating === "MEDIUM") medium++;
      else if (c.rating === "HARD") hard++;
      else fresh++;
    }
    const total = cards.length;
    const masteryPct = total > 0 ? Math.round((easy / total) * 100) : 0;
    return { easy, medium, hard, fresh, total, masteryPct };
  }, [cards]);

  const handleFlip = useCallback(() => {
    setIsFlipped((prev) => !prev);
    setShowDetachedExcerpt(false);
  }, []);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    setIsFlipped(false);
    setShowDetachedExcerpt(false);
    if (currentIndex < queue.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else {
      setIsComplete(true);
    }
  }, [currentIndex, queue.length]);

  const handlePrev = useCallback(() => {
    if (currentIndex <= 0) return;
    setIsFlipped(false);
    setShowDetachedExcerpt(false);
    setIsComplete(false);
    setCurrentIndex((i) => i - 1);
  }, [currentIndex]);

  const handleRate = useCallback(
    (rating: "HARD" | "MEDIUM" | "EASY") => {
      if (!currentCard) return;

      const ratedId = currentCard.id;
      const previousRating = currentCard.rating;

      // Optimistic update
      setCards((prev) =>
        prev.map((c) =>
          c.id === ratedId
            ? { ...c, rating, lastReviewedAt: new Date() }
            : c
        )
      );
      setSessionRatings((prev) => ({ ...prev, [ratedId]: rating }));

      // Advance to next card (or finish)
      setIsFlipped(false);
      setShowDetachedExcerpt(false);

      if (filterMode === "review" && rating === "EASY") {
        // Card leaves the "review" queue; clamp index
        const remainingCount = queue.length - 1;
        if (remainingCount <= 0) {
          setIsComplete(true);
          setCurrentIndex(0);
        } else if (currentIndex >= remainingCount) {
          setIsComplete(true);
          setCurrentIndex(remainingCount - 1);
        }
      } else if (currentIndex < queue.length - 1) {
        setCurrentIndex((i) => i + 1);
      } else {
        setIsComplete(true);
      }

      // Persist rating in background
      rateFlashcardAction({
        cardId: ratedId,
        rating,
        courseSlug: course.slug,
      }).then((res) => {
        if (!res.success) {
          // Revert optimistic update on failure
          setCards((prev) =>
            prev.map((c) =>
              c.id === ratedId ? { ...c, rating: previousRating } : c
            )
          );
          toast.error(res.error || "Failed to save card rating");
        }
      });
    },
    [currentCard, course.slug, currentIndex, filterMode, queue.length]
  );

  const handleShuffle = () => {
    const shuffled = [...cardOrder];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setCardOrder(shuffled);
    setCurrentIndex(0);
    setIsFlipped(false);
    setIsComplete(false);
    setShowDetachedExcerpt(false);
    toast.success("Deck shuffled");
  };

  const handleToggleFilter = () => {
    const nextMode = filterMode === "all" ? "review" : "all";
    setFilterMode(nextMode);
    setCurrentIndex(0);
    setIsFlipped(false);
    setIsComplete(false);
    setShowDetachedExcerpt(false);
  };

  const handleRestartSession = (mode: "all" | "review" = "all") => {
    setFilterMode(mode);
    setCurrentIndex(0);
    setIsFlipped(false);
    setIsComplete(false);
    setShowDetachedExcerpt(false);
    setSessionRatings({});
  };

  const handleResetProgress = () => {
    startResetTransition(async () => {
      const res = await resetDeckProgressAction(deck.id, course.slug);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setCards((prev) =>
        prev.map((c) => ({ ...c, rating: "NEW", lastReviewedAt: null }))
      );
      setFilterMode("all");
      setCurrentIndex(0);
      setIsFlipped(false);
      setIsComplete(false);
      setSessionRatings({});
      toast.success("Deck progress reset");
    });
  };

  const handleCitationClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentCard?.citation) return;

    const { documentId, pageNumber, isDetached } = currentCard.citation;
    if (!isDetached && documentId) {
      const doc = docMap.get(documentId);
      if (doc) {
        setPreviewDoc(doc);
        setPreviewPage(pageNumber);
        setIsPreviewOpen(true);
        return;
      }
    }
    setShowDetachedExcerpt((prev) => !prev);
  };

  // Keyboard shortcuts (Space flip, 1/2/3 rate, Left/Right navigate)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPreviewOpen || isComplete || !currentCard) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        handleFlip();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (isFlipped && e.key === "1") {
        e.preventDefault();
        handleRate("HARD");
      } else if (isFlipped && e.key === "2") {
        e.preventDefault();
        handleRate("MEDIUM");
      } else if (isFlipped && e.key === "3") {
        e.preventDefault();
        handleRate("EASY");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isPreviewOpen,
    isComplete,
    currentCard,
    isFlipped,
    handleFlip,
    handleNext,
    handlePrev,
    handleRate,
  ]);

  const sessionBreakdown = useMemo(() => {
    let hard = 0;
    let medium = 0;
    let easy = 0;
    for (const r of Object.values(sessionRatings)) {
      if (r === "HARD") hard++;
      else if (r === "MEDIUM") medium++;
      else if (r === "EASY") easy++;
    }
    return { hard, medium, easy };
  }, [sessionRatings]);

  return (
    <div className="mx-auto max-w-4xl flex flex-col min-h-[calc(100vh-7rem)] justify-between gap-6 pb-6">
      {/* Top Study Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="gap-1.5 text-muted-foreground hover:text-foreground -ml-2"
            >
              <Link href={`/courses/${course.slug}?tab=flashcards`}>
                <ArrowLeft className="size-4" />
                <span className="hidden sm:inline">Decks</span>
              </Link>
            </Button>
            <div className="h-4 w-px bg-border/70 hidden sm:block" />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                {deck.title}
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                {course.title}
                {deck.sourceDocumentTitle
                  ? ` · ${deck.sourceDocumentTitle}`
                  : " · All Course Materials"}
              </p>
            </div>
          </div>

          {/* Study Controls */}
          <div className="flex items-center gap-1.5">
            <Button
              variant={filterMode === "review" ? "secondary" : "outline"}
              size="sm"
              onClick={handleToggleFilter}
              className={cn(
                "h-8 gap-1.5 text-xs cursor-pointer",
                filterMode === "review" &&
                  "bg-purple-500/15 text-purple-300 border-purple-500/30"
              )}
              title="Toggle between all cards and unmastered cards"
            >
              <Filter className="size-3.5" />
              <span>
                {filterMode === "review" ? "Needs Review" : "All Cards"}
              </span>
            </Button>

            <Button
              variant="outline"
              size="icon"
              onClick={handleShuffle}
              className="size-8 cursor-pointer"
              title="Shuffle deck"
              aria-label="Shuffle deck"
            >
              <Shuffle className="size-3.5" />
            </Button>

            <Button
              variant="outline"
              size="icon"
              onClick={handleResetProgress}
              disabled={isResetPending}
              className="size-8 cursor-pointer"
              title="Reset deck progress"
              aria-label="Reset deck progress"
            >
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        </div>

        {/* Live Deck Mastery Bar */}
        <div className="rounded-xl border border-border/70 bg-card/50 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-foreground flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-400" />
              Mastered {stats.easy} / {stats.total} ({stats.masteryPct}%)
            </span>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="text-rose-400">{stats.hard} Hard</span>
              <span>·</span>
              <span className="text-amber-400">{stats.medium} Medium</span>
              <span>·</span>
              <span className="text-emerald-400">{stats.easy} Easy</span>
            </div>
          </div>
          <Progress
            value={stats.masteryPct}
            className="h-2 bg-muted/80 [&>[data-slot=progress-indicator]]:bg-gradient-to-r [&>[data-slot=progress-indicator]]:from-purple-500 [&>[data-slot=progress-indicator]]:to-emerald-400"
          />
        </div>
      </div>

      {/* Main Stage: Either Completion Summary, Empty Filter State, or 3D Card */}
      {isComplete || queue.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-6">
          <div className="w-full max-w-lg rounded-3xl border border-border/70 bg-card/70 p-8 text-center space-y-6 shadow-lg">
            <div className="flex size-16 mx-auto items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-8 ring-emerald-500/5">
              <Trophy className="size-8" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-bold tracking-tight text-foreground">
                {stats.easy === stats.total && stats.total > 0
                  ? "Deck Mastered!"
                  : filterMode === "review" && queue.length === 0
                  ? "All caught up!"
                  : "Review Session Complete"}
              </h2>
              <p className="text-sm text-muted-foreground">
                You&apos;ve mastered {stats.easy} of {stats.total} cards (
                {stats.masteryPct}%) in this deck.
              </p>
            </div>

            {/* Session Breakdown */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3">
                <div className="text-lg font-bold text-rose-400">
                  {sessionBreakdown.hard || stats.hard}
                </div>
                <div className="text-[11px] text-rose-300/80">Hard</div>
              </div>
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3">
                <div className="text-lg font-bold text-amber-400">
                  {sessionBreakdown.medium || stats.medium}
                </div>
                <div className="text-[11px] text-amber-300/80">Medium</div>
              </div>
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3">
                <div className="text-lg font-bold text-emerald-400">
                  {sessionBreakdown.easy || stats.easy}
                </div>
                <div className="text-[11px] text-emerald-300/80">Easy</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
              {stats.total - stats.easy > 0 && (
                <Button
                  onClick={() => handleRestartSession("review")}
                  className="w-full sm:w-auto gap-2 bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
                >
                  <Sparkles className="size-4" />
                  <span>
                    Review Remaining ({stats.total - stats.easy})
                  </span>
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => handleRestartSession("all")}
                className="w-full sm:w-auto gap-2 cursor-pointer"
              >
                <RotateCcw className="size-4" />
                <span>Study All Cards</span>
              </Button>
              <Button
                asChild
                variant="ghost"
                className="w-full sm:w-auto cursor-pointer"
              >
                <Link href={`/courses/${course.slug}?tab=flashcards`}>
                  Back to Decks
                </Link>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-5">
          {/* Card Counter */}
          <div className="flex items-center justify-between w-full text-xs text-muted-foreground px-1">
            <span>
              Card{" "}
              <strong className="text-foreground">{currentIndex + 1}</strong> of{" "}
              <strong className="text-foreground">{queue.length}</strong>
            </span>
            {currentCard && (
              <Badge
                variant="outline"
                className={cn(
                  "text-[10px] uppercase tracking-wider font-semibold",
                  RATING_BADGE_STYLES[currentCard.rating]
                )}
              >
                {currentCard.rating}
              </Badge>
            )}
          </div>

          {/* 3D Flip Card Stage */}
          {currentCard && (
            <div
              className="w-full [perspective:1200px]"
              onClick={handleFlip}
              role="button"
              tabIndex={0}
              aria-label={
                isFlipped
                  ? "Flashcard answer shown. Click to flip back to question."
                  : "Flashcard question shown. Click to reveal answer."
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleFlip();
                }
              }}
            >
              <div
                className={cn(
                  "relative w-full min-h-[340px] sm:min-h-[400px] cursor-pointer transition-transform duration-500 motion-reduce:transition-none [transform-style:preserve-3d]",
                  isFlipped && "[transform:rotateY(180deg)]"
                )}
              >
                {/* FRONT FACE (Question) */}
                <div className="absolute inset-0 flex flex-col justify-between rounded-3xl border border-border/80 bg-gradient-to-b from-card to-card/70 p-6 sm:p-10 shadow-xl [backface-visibility:hidden]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-widest text-purple-400">
                      Question
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Tap or press Space
                    </span>
                  </div>

                  <div className="flex-1 flex items-center justify-center py-6 overflow-y-auto">
                    <div className="prose prose-base sm:prose-lg dark:prose-invert max-w-none text-center font-medium text-foreground leading-relaxed">
                      <ReactMarkdown
                        remarkPlugins={[remarkMath]}
                        rehypePlugins={[rehypeKatex]}
                      >
                        {currentCard.front}
                      </ReactMarkdown>
                    </div>
                  </div>

                  <div className="flex items-center justify-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-3 py-1 text-[11px] text-muted-foreground">
                      <Eye className="size-3" />
                      Reveal answer
                    </span>
                  </div>
                </div>

                {/* BACK FACE (Answer + Citation) */}
                <div className="absolute inset-0 flex flex-col justify-between rounded-3xl border border-purple-500/40 bg-gradient-to-b from-card via-card/90 to-purple-950/15 p-6 sm:p-10 shadow-xl [backface-visibility:hidden] [transform:rotateY(180deg)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
                      Answer
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Rate your recall below
                    </span>
                  </div>

                  <div className="flex-1 flex items-center justify-center py-5 overflow-y-auto">
                    <div className="prose prose-sm sm:prose-base dark:prose-invert max-w-none text-center text-foreground leading-relaxed">
                      <ReactMarkdown
                        remarkPlugins={[remarkMath]}
                        rehypePlugins={[rehypeKatex]}
                      >
                        {currentCard.back}
                      </ReactMarkdown>
                    </div>
                  </div>

                  {/* Grounded Source Citation */}
                  {currentCard.citation && (
                    <div
                      className="space-y-2 pt-2 border-t border-border/50"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          onClick={handleCitationClick}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/70 hover:bg-muted/80 px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer max-w-full"
                        >
                          {currentCard.citation.isDetached ? (
                            <AlertCircle className="size-3.5 shrink-0 text-amber-400" />
                          ) : (
                            <FileText className="size-3.5 shrink-0 text-purple-400" />
                          )}
                          <span className="truncate max-w-[220px] sm:max-w-[340px]">
                            {currentCard.citation.documentTitle}
                          </span>
                          <span className="shrink-0 font-medium text-foreground">
                            p. {currentCard.citation.pageNumber}
                          </span>
                          {currentCard.citation.isDetached && (
                            <span className="shrink-0 text-[10px] text-amber-400">
                              (Archived)
                            </span>
                          )}
                        </button>
                      </div>

                      {showDetachedExcerpt && currentCard.citation.excerpt && (
                        <div className="rounded-xl border border-border/60 bg-background/80 p-3 text-xs text-muted-foreground leading-relaxed text-left">
                          <p className="font-medium text-foreground mb-1">
                            Cached Source Excerpt (Page{" "}
                            {currentCard.citation.pageNumber})
                          </p>
                          <p className="italic">
                            &ldquo;{currentCard.citation.excerpt}...&rdquo;
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Rating & Navigation Controls */}
          <div className="w-full space-y-3 pt-1">
            {isFlipped ? (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleRate("HARD")}
                  className="h-12 sm:h-13 flex-col gap-0.5 rounded-2xl border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                >
                  <span className="text-sm font-semibold">Hard</span>
                  <span className="text-[10px] opacity-75 hidden sm:inline">
                    Press 1 · Review soon
                  </span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleRate("MEDIUM")}
                  className="h-12 sm:h-13 flex-col gap-0.5 rounded-2xl border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 hover:text-amber-300 cursor-pointer"
                >
                  <span className="text-sm font-semibold">Medium</span>
                  <span className="text-[10px] opacity-75 hidden sm:inline">
                    Press 2 · Almost there
                  </span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleRate("EASY")}
                  className="h-12 sm:h-13 flex-col gap-0.5 rounded-2xl border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300 cursor-pointer"
                >
                  <span className="text-sm font-semibold">Easy</span>
                  <span className="text-[10px] opacity-75 hidden sm:inline">
                    Press 3 · Mastered
                  </span>
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                onClick={handleFlip}
                className="w-full h-12 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-semibold cursor-pointer"
              >
                Show Answer
              </Button>
            )}

            {/* Prev / Next Bar */}
            <div className="flex items-center justify-between pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handlePrev}
                disabled={currentIndex === 0}
                className="gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <ChevronLeft className="size-4" />
                <span>Previous</span>
              </Button>

              <span className="text-[11px] text-muted-foreground hidden sm:inline">
                Space: Flip · 1 / 2 / 3: Rate · ← / →: Navigate
              </span>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleNext}
                className="gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <span>
                  {currentIndex === queue.length - 1 ? "Finish" : "Skip / Next"}
                </span>
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Citation Preview Dialog */}
      <PdfPreviewDialog
        document={previewDoc}
        open={isPreviewOpen}
        onOpenChange={setIsPreviewOpen}
        initialPage={previewPage}
      />
    </div>
  );
}
