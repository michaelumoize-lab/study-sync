"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Layers, Loader2, FileText, BookOpen } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { generateFlashcardDeckAction } from "@/actions/flashcards";
import type { DocumentItem } from "@/types/document";

interface GenerateDeckDialogProps {
  courseId: string;
  courseSlug: string;
  documents: DocumentItem[];
  trigger?: React.ReactNode;
}

const CARD_COUNT_OPTIONS = [5, 10, 20] as const;

export function GenerateDeckDialog({
  courseId,
  courseSlug,
  documents,
  trigger,
}: GenerateDeckDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [cardCount, setCardCount] = useState<5 | 10 | 20>(10);
  const [selectedDocId, setSelectedDocId] = useState<string>("all");
  const [topicFocus, setTopicFocus] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const readyDocs = documents.filter((d) => d.status === "READY");

  const handleOpenChange = (nextOpen: boolean) => {
    if (isPending) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      setError(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await generateFlashcardDeckAction({
        courseId,
        courseSlug,
        cardCount,
        documentId: selectedDocId === "all" ? null : selectedDocId,
        topicFocus: topicFocus.trim() || undefined,
        title: customTitle.trim() || undefined,
      });

      if (!result.success) {
        setError(result.error);
        toast.error(result.error);
        return;
      }

      toast.success(
        `Generated "${result.data.title}" (${result.data.cardCount} cards)`
      );
      setOpen(false);
      setTopicFocus("");
      setCustomTitle("");
      router.push(`/courses/${courseSlug}/flashcards/${result.data.deckId}`);
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button
            size="sm"
            disabled={readyDocs.length === 0}
            className="gap-2 bg-purple-600 hover:bg-purple-500 text-white shadow-xs cursor-pointer"
          >
            <Sparkles className="size-3.5" />
            <span>Generate New Deck</span>
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg rounded-2xl border-border/80 bg-card/95 backdrop-blur-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-purple-500/15 text-purple-400">
              <Layers className="size-4.5" />
            </div>
            <div>
              <DialogTitle className="text-base">
                Generate Flashcard Deck
              </DialogTitle>
              <DialogDescription className="text-xs">
                Create grounded active-recall flashcards cited directly from your course PDFs.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5 pt-2">
          {/* Card Count Selector */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-foreground">
              Number of Flashcards
            </Label>
            <div className="grid grid-cols-3 gap-2.5">
              {CARD_COUNT_OPTIONS.map((count) => {
                const active = cardCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={isPending}
                    onClick={() => setCardCount(count)}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-all cursor-pointer",
                      active
                        ? "border-purple-500 bg-purple-500/15 text-purple-300 shadow-xs"
                        : "border-border/70 bg-background/50 text-muted-foreground hover:border-border hover:text-foreground"
                    )}
                  >
                    <span className="text-base font-bold leading-none">
                      {count}
                    </span>
                    <span className="mt-1 text-[11px] opacity-80">
                      {count === 5
                        ? "Quick review"
                        : count === 10
                        ? "Balanced"
                        : "Deep dive"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Source Scope Selector */}
          <div className="space-y-2">
            <Label htmlFor="deck-scope" className="text-xs font-medium text-foreground">
              Source Material
            </Label>
            <Select
              value={selectedDocId}
              onValueChange={setSelectedDocId}
              disabled={isPending}
            >
              <SelectTrigger id="deck-scope" className="w-full rounded-xl bg-background/60">
                <SelectValue placeholder="Choose source material" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  <span className="flex items-center gap-2">
                    <BookOpen className="size-3.5 text-purple-400" />
                    <span>Entire Course ({readyDocs.length} Ready PDFs)</span>
                  </span>
                </SelectItem>
                {readyDocs.map((doc) => (
                  <SelectItem key={doc.id} value={doc.id}>
                    <span className="flex items-center gap-2">
                      <FileText className="size-3.5 text-muted-foreground" />
                      <span className="truncate max-w-[300px]">{doc.title}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Optional Topic Focus */}
          <div className="space-y-2">
            <Label htmlFor="topic-focus" className="text-xs font-medium text-foreground">
              Topic Focus <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Input
              id="topic-focus"
              value={topicFocus}
              onChange={(e) => setTopicFocus(e.target.value)}
              disabled={isPending}
              maxLength={200}
              placeholder="e.g., Key theorems, Chapter 3 definitions, TCP congestion control"
              className="rounded-xl bg-background/60 text-sm"
            />
          </div>

          {/* Optional Custom Title */}
          <div className="space-y-2">
            <Label htmlFor="deck-title" className="text-xs font-medium text-foreground">
              Deck Title <span className="text-muted-foreground font-normal">(optional — auto-named if blank)</span>
            </Label>
            <Input
              id="deck-title"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              disabled={isPending}
              maxLength={120}
              placeholder="e.g., Midterm 1 Core Concepts"
              className="rounded-xl bg-background/60 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {error}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              disabled={isPending}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isPending || readyDocs.length === 0}
              className="gap-2 bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Generating {cardCount} cards...</span>
                </>
              ) : (
                <>
                  <Sparkles className="size-4" />
                  <span>Generate Deck</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
