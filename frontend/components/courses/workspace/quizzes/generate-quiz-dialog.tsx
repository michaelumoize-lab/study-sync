"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, HelpCircle, Loader2, FileText, BookOpen } from "lucide-react";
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
import { generateQuizAction } from "@/actions/quizzes";
import type { DocumentItem } from "@/types/document";

interface GenerateQuizDialogProps {
  courseId: string;
  courseSlug: string;
  documents: DocumentItem[];
  trigger?: React.ReactNode;
}

const QUESTION_COUNT_OPTIONS = [5, 10, 15] as const;

export function GenerateQuizDialog({
  courseId,
  courseSlug,
  documents,
  trigger,
}: GenerateQuizDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(5);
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
      const result = await generateQuizAction({
        courseId,
        courseSlug,
        questionCount,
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
        `Generated "${result.data.title}" (${result.data.questionCount} questions)`
      );
      setOpen(false);
      setTopicFocus("");
      setCustomTitle("");
      router.push(`/courses/${courseSlug}/quizzes/${result.data.quizId}`);
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button
            size="sm"
            disabled={readyDocs.length === 0}
            className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs cursor-pointer"
          >
            <Sparkles className="size-3.5" />
            <span>Generate Practice Quiz</span>
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg rounded-2xl border-border/80 bg-card/95 backdrop-blur-md">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <HelpCircle className="size-4.5" />
            </div>
            <div>
              <DialogTitle className="text-base">
                Generate Practice Quiz
              </DialogTitle>
              <DialogDescription className="text-xs">
                Build a 4-option multiple-choice exam with instant grounded explanations.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5 pt-2">
          {/* Question Count */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-foreground">
              Number of Questions
            </Label>
            <div className="grid grid-cols-3 gap-2.5">
              {QUESTION_COUNT_OPTIONS.map((count) => {
                const active = questionCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={isPending}
                    onClick={() => setQuestionCount(count)}
                    className={cn(
                      "flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-all cursor-pointer",
                      active
                        ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                        : "border-border/70 bg-background/50 text-muted-foreground hover:border-border hover:text-foreground"
                    )}
                  >
                    <span className="text-base font-bold leading-none">
                      {count}
                    </span>
                    <span className="mt-1 text-[11px] opacity-80">
                      {count === 5
                        ? "Quick check"
                        : count === 10
                        ? "Standard"
                        : "Full exam"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scope Selector */}
          <div className="space-y-2">
            <Label htmlFor="quiz-scope" className="text-xs font-medium text-foreground">
              Source Material
            </Label>
            <Select
              value={selectedDocId}
              onValueChange={setSelectedDocId}
              disabled={isPending}
            >
              <SelectTrigger id="quiz-scope" className="w-full rounded-xl bg-background/60">
                <SelectValue placeholder="Choose source material" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  <span className="flex items-center gap-2">
                    <BookOpen className="size-3.5 text-emerald-400" />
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
            <Label htmlFor="quiz-topic" className="text-xs font-medium text-foreground">
              Topic Focus <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Input
              id="quiz-topic"
              value={topicFocus}
              onChange={(e) => setTopicFocus(e.target.value)}
              disabled={isPending}
              maxLength={200}
              placeholder="e.g., Normalization, SQL joins, concurrency control"
              className="rounded-xl bg-background/60 text-sm"
            />
          </div>

          {/* Optional Custom Title */}
          <div className="space-y-2">
            <Label htmlFor="quiz-title" className="text-xs font-medium text-foreground">
              Quiz Title <span className="text-muted-foreground font-normal">(optional — auto-named if blank)</span>
            </Label>
            <Input
              id="quiz-title"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              disabled={isPending}
              maxLength={120}
              placeholder="e.g., Week 5 Diagnostic Quiz"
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
              className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Generating {questionCount} questions...</span>
                </>
              ) : (
                <>
                  <Sparkles className="size-4" />
                  <span>Generate Quiz</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
