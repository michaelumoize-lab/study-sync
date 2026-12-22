"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import {
  HelpCircle,
  Sparkles,
  Play,
  MoreVertical,
  Trash2,
  FileText,
  BookOpen,
  Trophy,
  Clock,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { GenerateQuizDialog } from "./generate-quiz-dialog";
import { deleteQuizAction } from "@/actions/quizzes";
import type { CourseWithStats } from "@/types/course";
import type { DocumentItem } from "@/types/document";
import type { QuizSummary } from "@/types/quiz";

interface CourseQuizzesViewProps {
  course: CourseWithStats;
  documents: DocumentItem[];
  initialQuizzes: QuizSummary[];
}

export function CourseQuizzesView({
  course,
  documents,
  initialQuizzes,
}: CourseQuizzesViewProps) {
  const [quizzes, setQuizzes] = useState<QuizSummary[]>(initialQuizzes);
  const [quizToDelete, setQuizToDelete] = useState<QuizSummary | null>(null);
  const [isPending, startTransition] = useTransition();

  const readyDocs = documents.filter((d) => d.status === "READY");

  const handleConfirmDelete = () => {
    if (!quizToDelete) return;
    const target = quizToDelete;
    setQuizToDelete(null);

    startTransition(async () => {
      const res = await deleteQuizAction(target.id, course.slug);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setQuizzes((prev) => prev.filter((q) => q.id !== target.id));
      toast.success(`Deleted "${target.title}"`);
    });
  };

  if (readyDocs.length === 0 && quizzes.length === 0) {
    return (
      <div className="rounded-2xl border border-border/70 bg-card/40 p-8 sm:p-10 text-center space-y-4">
        <div className="flex size-14 mx-auto items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400 ring-8 ring-emerald-500/5">
          <HelpCircle className="size-7" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="text-lg font-bold tracking-tight text-foreground">
            Practice Exams &amp; Quizzes
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {documents.length === 0
              ? "Upload course materials first to generate diagnostic 4-option multiple-choice quizzes."
              : "Your uploaded documents are still processing. Once a document is Ready, you can generate practice quizzes from it."}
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
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              Practice Quizzes
            </h3>
            <Badge
              variant="secondary"
              className="rounded-full text-[11px] bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
            >
              {quizzes.length} {quizzes.length === 1 ? "Quiz" : "Quizzes"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Test your understanding with instant grounded feedback and track retake improvement.
          </p>
        </div>

        <GenerateQuizDialog
          courseId={course.id}
          courseSlug={course.slug}
          documents={documents}
        />
      </div>

      {quizzes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-emerald-500/30 bg-emerald-500/[0.03] p-8 sm:p-10 text-center space-y-4">
          <div className="flex size-12 mx-auto items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Sparkles className="size-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h4 className="text-sm font-semibold text-foreground">
              Generate your first practice quiz
            </h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Every question comes with 4 answer choices, instant explanations, and exact
              lecture page citations from your {readyDocs.length} ready{" "}
              {readyDocs.length === 1 ? "document" : "documents"}.
            </p>
          </div>
          <div className="pt-1">
            <GenerateQuizDialog
              courseId={course.id}
              courseSlug={course.slug}
              documents={documents}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {quizzes.map((quiz) => (
            <div
              key={quiz.id}
              className="group flex flex-col justify-between rounded-2xl border border-border/70 bg-card/60 p-5 transition-all duration-200 hover:border-emerald-500/40 hover:bg-card shadow-xs"
            >
              <div className="space-y-3.5">
                {/* Top row: source badge + menu */}
                <div className="flex items-start justify-between gap-2">
                  <Badge
                    variant="outline"
                    className="max-w-[82%] gap-1.5 text-[11px] font-normal text-muted-foreground border-border/70 bg-background/50"
                  >
                    {quiz.sourceDocumentTitle ? (
                      <>
                        <FileText className="size-3 shrink-0 text-emerald-400" />
                        <span className="truncate">{quiz.sourceDocumentTitle}</span>
                      </>
                    ) : (
                      <>
                        <BookOpen className="size-3 shrink-0 text-emerald-400" />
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
                        aria-label={`Options for ${quiz.title}`}
                      >
                        <MoreVertical className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem asChild>
                        <Link
                          href={`/courses/${course.slug}/quizzes/${quiz.id}`}
                          className="cursor-pointer"
                        >
                          <Play className="size-3.5 mr-2" />
                          {quiz.attemptCount > 0 ? "Retake Quiz" : "Take Quiz"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        disabled={isPending}
                        onClick={() => setQuizToDelete(quiz)}
                        className="text-destructive focus:text-destructive cursor-pointer"
                      >
                        <Trash2 className="size-3.5 mr-2" />
                        Delete Quiz
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Title + Meta */}
                <div className="space-y-1">
                  <Link
                    href={`/courses/${course.slug}/quizzes/${quiz.id}`}
                    className="block font-semibold text-sm text-foreground group-hover:text-emerald-400 transition-colors line-clamp-2"
                  >
                    {quiz.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {quiz.questionCount}{" "}
                    {quiz.questionCount === 1 ? "question" : "questions"} ·{" "}
                    {quiz.attemptCount}{" "}
                    {quiz.attemptCount === 1 ? "attempt" : "attempts"}
                  </p>
                </div>

                {/* Score & Retake Trend */}
                {quiz.bestScore !== null ? (
                  <div className="rounded-xl border border-border/60 bg-background/50 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Trophy className="size-3.5 text-amber-400" />
                        Best Score
                      </span>
                      <span className="font-bold text-emerald-400">
                        {quiz.bestScore}%
                      </span>
                    </div>
                    {quiz.recentScores.length > 1 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground overflow-x-auto">
                        <TrendingUp className="size-3 shrink-0 text-emerald-400" />
                        <span>
                          {quiz.recentScores.map((s) => `${s}%`).join(" → ")}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-border/60 bg-background/30 px-3 py-2.5 text-xs text-muted-foreground">
                    Not attempted yet
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="mt-5 pt-3.5 border-t border-border/50 flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
                  <Clock className="size-3 shrink-0" />
                  {quiz.lastAttemptAt
                    ? `Taken ${formatDistanceToNow(new Date(quiz.lastAttemptAt), {
                        addSuffix: true,
                      })}`
                    : `Created ${formatDistanceToNow(new Date(quiz.createdAt), {
                        addSuffix: true,
                      })}`}
                </span>

                <Button
                  asChild
                  size="sm"
                  variant="secondary"
                  className="h-8 gap-1.5 text-xs bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/20"
                >
                  <Link href={`/courses/${course.slug}/quizzes/${quiz.id}`}>
                    <Play className="size-3 fill-current" />
                    <span>{quiz.attemptCount > 0 ? "Retake" : "Start"}</span>
                  </Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(quizToDelete)}
        onOpenChange={(open) => !open && setQuizToDelete(null)}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete practice quiz?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{" "}
              <span className="font-medium text-foreground">
                &ldquo;{quizToDelete?.title}&rdquo;
              </span>{" "}
              along with its questions and attempt history. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete Quiz
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
