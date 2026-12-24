"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import {
  Layers,
  Sparkles,
  Play,
  MoreVertical,
  Trash2,
  RotateCcw,
  FileText,
  BookOpen,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PdfUploadDialog } from "../pdf-upload-dialog";
import { GenerateDeckDialog } from "./generate-deck-dialog";
import {
  deleteFlashcardDeckAction,
  resetDeckProgressAction,
} from "@/actions/flashcards";
import type { CourseWithStats } from "@/types/course";
import type { DocumentItem } from "@/types/document";
import type { FlashcardDeckSummary } from "@/types/flashcard";

interface CourseFlashcardsViewProps {
  course: CourseWithStats;
  documents: DocumentItem[];
  initialDecks: FlashcardDeckSummary[];
}

export function CourseFlashcardsView({
  course,
  documents,
  initialDecks,
}: CourseFlashcardsViewProps) {
  const [decks, setDecks] = useState<FlashcardDeckSummary[]>(initialDecks);
  const [deckToDelete, setDeckToDelete] = useState<FlashcardDeckSummary | null>(
    null
  );
  const [isPending, startTransition] = useTransition();

  const readyDocs = documents.filter((d) => d.status === "READY");

  const handleResetDeck = (deck: FlashcardDeckSummary) => {
    startTransition(async () => {
      const res = await resetDeckProgressAction(deck.id, course.slug);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setDecks((prev) =>
        prev.map((d) =>
          d.id === deck.id
            ? {
                ...d,
                masteredCards: 0,
                easyCount: 0,
                mediumCount: 0,
                hardCount: 0,
                newCount: d.totalCards,
                lastReviewedAt: null,
              }
            : d
        )
      );
      toast.success(`Reset progress for "${deck.title}"`);
    });
  };

  const handleConfirmDelete = () => {
    if (!deckToDelete) return;
    const target = deckToDelete;
    setDeckToDelete(null);

    startTransition(async () => {
      const res = await deleteFlashcardDeckAction(target.id, course.slug);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setDecks((prev) => prev.filter((d) => d.id !== target.id));
      toast.success(`Deleted "${target.title}"`);
    });
  };

  // Empty state: No READY documents yet
  if (readyDocs.length === 0 && decks.length === 0) {
    return (
      <div className="rounded-2xl border border-border/70 bg-card/40 p-8 sm:p-10 text-center space-y-4">
        <div className="flex size-14 mx-auto items-center justify-center rounded-2xl bg-purple-500/10 text-purple-400 ring-8 ring-purple-500/5">
          <Layers className="size-7" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-lg font-bold tracking-tight text-foreground">
            Active Recall Flashcards
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {documents.length === 0
              ? "Upload course slides or lecture notes to generate grounded flashcard decks with page citations."
              : "Your uploaded documents are still processing. Once a document is Ready, you can generate flashcards from it."}
          </p>
        </div>
        {documents.length === 0 && (
          <div className="pt-2">
            <PdfUploadDialog
              courseId={course.id}
              courseSlug={course.slug}
              courseTitle={course.title}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              Flashcard Decks
            </h3>
            <Badge
              variant="secondary"
              className="rounded-full text-[11px] bg-purple-500/10 text-purple-400 border-purple-500/20"
            >
              {decks.length} {decks.length === 1 ? "Deck" : "Decks"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Generate grounded active-recall decks from your lecture PDFs and track mastery.
          </p>
        </div>

        <GenerateDeckDialog
          courseId={course.id}
          courseSlug={course.slug}
          documents={documents}
        />
      </div>

      {/* Empty Decks State (has READY docs) */}
      {decks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-purple-500/30 bg-purple-500/[0.03] p-8 sm:p-10 text-center space-y-4">
          <div className="flex size-12 mx-auto items-center justify-center rounded-2xl bg-purple-500/15 text-purple-400">
            <Sparkles className="size-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h4 className="text-sm font-semibold text-foreground">
              Ready to build your first deck
            </h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              StudySync will extract key definitions, formulas, and concepts from your{" "}
              {readyDocs.length} ready {readyDocs.length === 1 ? "document" : "documents"} and
              attach exact page citations to every card.
            </p>
          </div>
          <div className="pt-1">
            <GenerateDeckDialog
              courseId={course.id}
              courseSlug={course.slug}
              documents={documents}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {decks.map((deck) => {
            const masteryPct =
              deck.totalCards > 0
                ? Math.round((deck.masteredCards / deck.totalCards) * 100)
                : 0;

            return (
              <div
                key={deck.id}
                className="group flex flex-col justify-between rounded-2xl border border-border/70 bg-card/60 p-5 transition-all duration-200 hover:border-purple-500/40 hover:bg-card shadow-xs"
              >
                <div className="space-y-3.5">
                  {/* Top Row: Source badge + Menu */}
                  <div className="flex items-start justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="max-w-[82%] gap-1.5 text-[11px] font-normal text-muted-foreground border-border/70 bg-background/50"
                    >
                      {deck.sourceDocumentTitle ? (
                        <>
                          <FileText className="size-3 shrink-0 text-purple-400" />
                          <span className="truncate">{deck.sourceDocumentTitle}</span>
                        </>
                      ) : (
                        <>
                          <BookOpen className="size-3 shrink-0 text-purple-400" />
                          <span className="truncate">All Course Materials</span>
                        </>
                      )}
                    </Badge>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-foreground -mr-1.5 -mt-1"
                          aria-label={`Options for ${deck.title}`}
                        >
                          <MoreVertical className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem asChild>
                          <Link
                            href={`/courses/${course.slug}/flashcards/${deck.id}`}
                            className="cursor-pointer"
                          >
                            <Play className="size-3.5 mr-2" />
                            Study Deck
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={isPending}
                          onClick={() => handleResetDeck(deck)}
                          className="cursor-pointer"
                        >
                          <RotateCcw className="size-3.5 mr-2" />
                          Reset Progress
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          disabled={isPending}
                          onClick={() => setDeckToDelete(deck)}
                          className="text-destructive focus:text-destructive cursor-pointer"
                        >
                          <Trash2 className="size-3.5 mr-2" />
                          Delete Deck
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Title & Description */}
                  <div className="space-y-1">
                    <Link
                      href={`/courses/${course.slug}/flashcards/${deck.id}`}
                      className="block font-semibold text-sm text-foreground group-hover:text-purple-400 transition-colors line-clamp-2"
                    >
                      {deck.title}
                    </Link>
                    {deck.description && (
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                        {deck.description}
                      </p>
                    )}
                  </div>

                  {/* Mastery Progress */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <CheckCircle2 className="size-3 text-emerald-400" />
                        Mastered {deck.masteredCards} / {deck.totalCards}
                      </span>
                      <span className="font-medium text-foreground">
                        {masteryPct}%
                      </span>
                    </div>
                    <Progress
                      value={masteryPct}
                      className="h-1.5 bg-muted/80 [&>[data-slot=progress-indicator]]:bg-purple-500"
                    />
                  </div>

                  {/* Rating Breakdown */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    {deck.newCount > 0 && (
                      <span className="rounded-md bg-muted/80 px-2 py-0.5 text-muted-foreground">
                        {deck.newCount} New
                      </span>
                    )}
                    {deck.hardCount > 0 && (
                      <span className="rounded-md bg-rose-500/10 px-2 py-0.5 text-rose-400">
                        {deck.hardCount} Hard
                      </span>
                    )}
                    {deck.mediumCount > 0 && (
                      <span className="rounded-md bg-amber-500/10 px-2 py-0.5 text-amber-400">
                        {deck.mediumCount} Medium
                      </span>
                    )}
                    {deck.easyCount > 0 && (
                      <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-400">
                        {deck.easyCount} Easy
                      </span>
                    )}
                  </div>
                </div>

                {/* Footer */}
                <div className="mt-5 pt-3.5 border-t border-border/50 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
                    <Clock className="size-3 shrink-0" />
                    {deck.lastReviewedAt
                      ? `Reviewed ${formatDistanceToNow(new Date(deck.lastReviewedAt), {
                          addSuffix: true,
                        })}`
                      : `Created ${formatDistanceToNow(new Date(deck.createdAt), {
                          addSuffix: true,
                        })}`}
                  </span>

                  <Button
                    asChild
                    size="sm"
                    variant="secondary"
                    className="h-8 gap-1.5 text-xs bg-purple-500/15 text-purple-300 hover:bg-purple-500/25 border border-purple-500/20"
                  >
                    <Link href={`/courses/${course.slug}/flashcards/${deck.id}`}>
                      <Play className="size-3 fill-current" />
                      <span>Study</span>
                    </Link>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deckToDelete)}
        onOpenChange={(open) => !open && setDeckToDelete(null)}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete flashcard deck?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{" "}
              <span className="font-medium text-foreground">
                &ldquo;{deckToDelete?.title}&rdquo;
              </span>{" "}
              and all {deckToDelete?.totalCards} cards inside it. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete Deck
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
