"use client";

import { useEffect, useState, useMemo, useTransition } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { MarkdownContent } from "@/components/ui/markdown-content";
import { RelativeTime } from "@/components/ui/relative-time";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  ChevronRight,
  ChevronLeft,
  FileText,
  AlertCircle,
  Trophy,
  RotateCcw,
  History,
  BookOpen,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { cleanDocumentTitle } from "@/lib/document-title";
import { PdfPreviewDialog } from "../pdf-preview-dialog";
import { submitQuizAttemptAction } from "@/actions/quizzes";
import type { CourseWithStats } from "@/types/course";
import type { DocumentItem } from "@/types/document";
import type { QuizAttemptItem, QuizDetail } from "@/types/quiz";

interface QuizRunnerViewProps {
  course: CourseWithStats;
  quiz: QuizDetail;
  documents: DocumentItem[];
}

const OPTION_LABELS = ["A", "B", "C", "D"] as const;

function getQuizProgressStorageKey(quizId: string): string {
  return `studysync:quiz-progress:${quizId}`;
}

function InlineMathMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex]}
      components={{
        p: ({ children }) => <span>{children}</span>,
      }}
    >
      {content}
    </ReactMarkdown>
  );
}

export function QuizRunnerView({
  course,
  quiz,
  documents,
}: QuizRunnerViewProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [hasLoadedProgress, setHasLoadedProgress] = useState(false);
  const [attempts, setAttempts] = useState<QuizAttemptItem[]>(quiz.attempts);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [latestSubmittedAttempt, setLatestSubmittedAttempt] =
    useState<QuizAttemptItem | null>(null);
  const [showDetachedExcerpt, setShowDetachedExcerpt] = useState(false);
  const [isSubmitting, startSubmitTransition] = useTransition();

  // Restore saved in-progress answers after hydration
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(getQuizProgressStorageKey(quiz.id));
      if (raw) {
        const parsed = JSON.parse(raw) as {
          answers?: Record<string, unknown>;
          currentIndex?: unknown;
        };
        const validIds = new Set(quiz.questions.map((q) => q.id));
        const restoredAnswers: Record<string, number> = {};
        if (parsed.answers && typeof parsed.answers === "object") {
          for (const [qId, opt] of Object.entries(parsed.answers)) {
            if (
              validIds.has(qId) &&
              typeof opt === "number" &&
              Number.isInteger(opt) &&
              opt >= 0 &&
              opt <= 3
            ) {
              restoredAnswers[qId] = opt;
            }
          }
        }
        if (Object.keys(restoredAnswers).length > 0) {
          setAnswers(restoredAnswers);
        }
        if (
          typeof parsed.currentIndex === "number" &&
          Number.isInteger(parsed.currentIndex) &&
          quiz.questions.length > 0
        ) {
          const clamped = Math.max(
            0,
            Math.min(parsed.currentIndex, quiz.questions.length - 1)
          );
          setCurrentIndex(clamped);
        }
      }
    } catch {
      // Ignore storage/parse errors (e.g. private browsing or corrupt entry)
    } finally {
      setHasLoadedProgress(true);
    }
  }, [quiz.id, quiz.questions]);

  // Persist in-progress answers and position across page reloads
  useEffect(() => {
    if (!hasLoadedProgress || isSubmitted) return;
    try {
      if (Object.keys(answers).length === 0 && currentIndex === 0) {
        window.localStorage.removeItem(getQuizProgressStorageKey(quiz.id));
      } else {
        window.localStorage.setItem(
          getQuizProgressStorageKey(quiz.id),
          JSON.stringify({ answers, currentIndex })
        );
      }
    } catch {
      // Ignore storage quota / privacy errors
    }
  }, [quiz.id, answers, currentIndex, hasLoadedProgress, isSubmitted]);

  // PDF preview modal state
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [previewPage, setPreviewPage] = useState<number | undefined>(undefined);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const docMap = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  const questions = quiz.questions;
  const currentQuestion = questions[currentIndex] ?? null;
  const selectedOption = currentQuestion
    ? answers[currentQuestion.id]
    : undefined;
  const hasAnsweredCurrent = selectedOption !== undefined;

  const answeredCount = Object.keys(answers).length;
  const progressPct =
    questions.length > 0
      ? Math.round((answeredCount / questions.length) * 100)
      : 0;

  const currentCorrectCount = useMemo(() => {
    let count = 0;
    for (const q of questions) {
      if (answers[q.id] === q.correctOptionIndex) count++;
    }
    return count;
  }, [questions, answers]);

  const handleSelectOption = (optionIndex: number) => {
    if (!currentQuestion || hasAnsweredCurrent) return;
    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: optionIndex }));
    setShowDetachedExcerpt(false);
  };

  const handleNext = () => {
    setShowDetachedExcerpt(false);
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    }
  };

  const handlePrev = () => {
    setShowDetachedExcerpt(false);
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
    }
  };

  const handleFinishQuiz = () => {
    startSubmitTransition(async () => {
      const res = await submitQuizAttemptAction({
        quizId: quiz.id,
        courseSlug: course.slug,
        userAnswers: answers,
      });

      if (!res.success) {
        toast.error(res.error);
        return;
      }

      try {
        window.localStorage.removeItem(getQuizProgressStorageKey(quiz.id));
      } catch {
        // Ignore storage errors
      }
      setLatestSubmittedAttempt(res.data);
      setAttempts((prev) => [res.data, ...prev]);
      setIsSubmitted(true);
      toast.success(`Quiz completed! You scored ${res.data.scorePercent}%.`);
    });
  };

  const handleRetake = () => {
    try {
      window.localStorage.removeItem(getQuizProgressStorageKey(quiz.id));
    } catch {
      // Ignore storage errors
    }
    setAnswers({});
    setCurrentIndex(0);
    setIsSubmitted(false);
    setLatestSubmittedAttempt(null);
    setShowDetachedExcerpt(false);
  };

  const handleCitationClick = () => {
    if (!currentQuestion?.citation) return;
    const { documentId, pageNumber, isDetached } = currentQuestion.citation;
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

  // Attempts sorted oldest -> newest for history progression display
  const chronologicalAttempts = useMemo(
    () => [...attempts].reverse(),
    [attempts]
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-10">
      {/* Top Bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="gap-1.5 text-muted-foreground hover:text-foreground -ml-2"
            >
              <Link href={`/courses/${course.slug}?tab=quizzes`}>
                <ArrowLeft className="size-4" />
                <span className="hidden sm:inline">Quizzes</span>
              </Link>
            </Button>
            <div className="h-4 w-px bg-border/70 hidden sm:block" />
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                {quiz.title}
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                {course.title}
                {quiz.sourceDocumentTitle
                  ? ` · ${cleanDocumentTitle(quiz.sourceDocumentTitle)}`
                  : " · All Course Materials"}
              </p>
            </div>
          </div>

          <Badge
            variant="outline"
            className="text-xs border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
          >
            {answeredCount} / {questions.length} Answered
          </Badge>
        </div>

        <Progress
          value={progressPct}
          className="h-1.5 bg-muted/80 [&>[data-slot=progress-indicator]]:bg-emerald-500"
        />
      </div>

      {/* Results & Retake History View */}
      {isSubmitted ? (
        <div className="space-y-6">
          <div className="rounded-3xl border border-border/70 bg-card/70 p-8 text-center space-y-5 shadow-lg">
            <div className="flex size-16 mx-auto items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-8 ring-emerald-500/5">
              <Trophy className="size-8" />
            </div>

            <div className="space-y-1">
              <div className="text-4xl font-extrabold tracking-tight text-foreground">
                {latestSubmittedAttempt?.scorePercent ??
                  Math.round((currentCorrectCount / Math.max(questions.length, 1)) * 100)}
                %
              </div>
              <p className="text-sm text-muted-foreground">
                You answered{" "}
                <strong className="text-foreground">
                  {currentCorrectCount}
                </strong>{" "}
                out of{" "}
                <strong className="text-foreground">{questions.length}</strong>{" "}
                questions correctly.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button
                onClick={handleRetake}
                className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                <RotateCcw className="size-4" />
                <span>Retake Quiz</span>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/courses/${course.slug}?tab=quizzes`}>
                  Back to Quizzes
                </Link>
              </Button>
            </div>
          </div>

          {/* Attempt History Progression */}
          {chronologicalAttempts.length > 0 && (
            <div className="rounded-2xl border border-border/70 bg-card/50 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <History className="size-4 text-emerald-400" />
                <span>Attempt History ({chronologicalAttempts.length})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {chronologicalAttempts.map((att, idx) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between rounded-xl border border-border/60 bg-background/60 px-3.5 py-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <span className="font-semibold text-foreground">
                        Attempt {idx + 1}
                      </span>
                      <p className="text-[11px] text-muted-foreground">
                        <RelativeTime date={att.completedAt} />
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "font-bold",
                        att.scorePercent >= 80
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : att.scorePercent >= 60
                          ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                      )}
                    >
                      {att.scorePercent}%
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Review All Questions */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Question Review
            </h3>
            {questions.map((q, idx) => {
              const chosen = answers[q.id];
              const isRight = chosen === q.correctOptionIndex;
              return (
                <div
                  key={q.id}
                  className="rounded-2xl border border-border/70 bg-card/50 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm font-medium text-foreground">
                      <span className="text-muted-foreground mr-2">
                        Q{idx + 1}.
                      </span>
                      <InlineMathMarkdown content={q.question} />
                    </div>
                    {isRight ? (
                      <CheckCircle2 className="size-5 shrink-0 text-emerald-400" />
                    ) : (
                      <XCircle className="size-5 shrink-0 text-rose-400" />
                    )}
                  </div>
                  <div className="text-xs space-y-1">
                    {!isRight && chosen !== undefined && (
                      <div className="text-rose-400">
                        Your answer: {OPTION_LABELS[chosen]}.{" "}
                        <InlineMathMarkdown content={q.options[chosen]} />
                      </div>
                    )}
                    <div className="text-emerald-400">
                      Correct answer: {OPTION_LABELS[q.correctOptionIndex]}.{" "}
                      <InlineMathMarkdown
                        content={q.options[q.correctOptionIndex]}
                      />
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground leading-relaxed pt-1 border-t border-border/50">
                    <InlineMathMarkdown content={q.explanation} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : currentQuestion ? (
        /* Active Question Card */
        <div className="space-y-5">
          <div className="rounded-3xl border border-border/80 bg-card/70 p-6 sm:p-8 space-y-6 shadow-md">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold uppercase tracking-wider text-emerald-400">
                Question {currentIndex + 1} of {questions.length}
              </span>
              {attempts.length > 0 && (
                <span>
                  Previous best:{" "}
                  <strong className="text-foreground">
                    {Math.max(...attempts.map((a) => a.scorePercent))}%
                  </strong>
                </span>
              )}
            </div>

            <MarkdownContent
              content={currentQuestion.question}
              enableCodeHighlight={false}
              className="prose-base font-medium"
            />

            {/* 4 Options */}
            <div className="space-y-2.5">
              {currentQuestion.options.map((optionText, idx) => {
                const isSelected = selectedOption === idx;
                const isCorrectOption =
                  idx === currentQuestion.correctOptionIndex;

                let stateClasses =
                  "border-border/70 bg-background/50 hover:border-emerald-500/40 hover:bg-background/90 text-foreground";
                if (hasAnsweredCurrent) {
                  if (isCorrectOption) {
                    stateClasses =
                      "border-emerald-500/60 bg-emerald-500/15 text-emerald-200";
                  } else if (isSelected && !isCorrectOption) {
                    stateClasses =
                      "border-rose-500/60 bg-rose-500/15 text-rose-200";
                  } else {
                    stateClasses =
                      "border-border/40 bg-background/30 text-muted-foreground opacity-70";
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={hasAnsweredCurrent}
                    onClick={() => handleSelectOption(idx)}
                    className={cn(
                      "w-full flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all",
                      !hasAnsweredCurrent && "cursor-pointer",
                      stateClasses
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold border mt-0.5",
                        hasAnsweredCurrent && isCorrectOption
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                          : hasAnsweredCurrent && isSelected && !isCorrectOption
                          ? "border-rose-400 bg-rose-500/20 text-rose-300"
                          : "border-border/80 bg-muted/60 text-muted-foreground"
                      )}
                    >
                      {OPTION_LABELS[idx]}
                    </span>
                    <span className="flex-1 text-sm leading-relaxed">
                      <InlineMathMarkdown content={optionText} />
                    </span>
                    {hasAnsweredCurrent && isCorrectOption && (
                      <CheckCircle2 className="size-5 shrink-0 text-emerald-400 mt-0.5" />
                    )}
                    {hasAnsweredCurrent && isSelected && !isCorrectOption && (
                      <XCircle className="size-5 shrink-0 text-rose-400 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Instant Grounded Explanation + Citation */}
            {hasAnsweredCurrent && (
              <div
                className={cn(
                  "rounded-2xl border p-4 space-y-3",
                  selectedOption === currentQuestion.correctOptionIndex
                    ? "border-emerald-500/30 bg-emerald-500/[0.07]"
                    : "border-rose-500/30 bg-rose-500/[0.07]"
                )}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {selectedOption === currentQuestion.correctOptionIndex ? (
                    <>
                      <CheckCircle2 className="size-4 text-emerald-400" />
                      <span className="text-emerald-400">Correct!</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="size-4 text-rose-400" />
                      <span className="text-rose-400">
                        Not quite — the correct answer is{" "}
                        {OPTION_LABELS[currentQuestion.correctOptionIndex]}.
                      </span>
                    </>
                  )}
                </div>

                <div className="text-xs sm:text-sm text-foreground/90 leading-relaxed flex items-start gap-2">
                  <BookOpen className="size-4 shrink-0 text-muted-foreground mt-0.5" />
                  <div>
                    <InlineMathMarkdown content={currentQuestion.explanation} />
                  </div>
                </div>

                {currentQuestion.citation && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCitationClick}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/70 hover:bg-muted/80 px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      {currentQuestion.citation.isDetached ? (
                        <AlertCircle className="size-3.5 text-amber-400" />
                      ) : (
                        <FileText className="size-3.5 text-emerald-400" />
                      )}
                      <span className="truncate max-w-[240px]">
                        {cleanDocumentTitle(currentQuestion.citation.documentTitle)}
                      </span>
                      <span className="font-medium text-foreground">
                        p. {currentQuestion.citation.pageNumber}
                      </span>
                      {currentQuestion.citation.isDetached && (
                        <span className="text-[10px] text-amber-400">
                          (Archived)
                        </span>
                      )}
                    </button>

                    {showDetachedExcerpt &&
                      currentQuestion.citation.excerpt && (
                        <div className="rounded-xl border border-border/60 bg-background/80 p-3 text-xs text-muted-foreground italic">
                          &ldquo;{currentQuestion.citation.excerpt}...&rdquo;
                        </div>
                      )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handlePrev}
              disabled={currentIndex === 0}
              className="gap-1.5 text-xs cursor-pointer"
            >
              <ChevronLeft className="size-4" />
              <span>Previous</span>
            </Button>

            {currentIndex < questions.length - 1 ? (
              <Button
                type="button"
                onClick={handleNext}
                disabled={!hasAnsweredCurrent}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                <span>Next Question</span>
                <ChevronRight className="size-4" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleFinishQuiz}
                disabled={answeredCount < questions.length || isSubmitting}
                className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>Saving Score...</span>
                  </>
                ) : (
                  <>
                    <Trophy className="size-4" />
                    <span>Finish &amp; Save Score</span>
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      ) : null}

      <PdfPreviewDialog
        document={previewDoc}
        open={isPreviewOpen}
        onOpenChange={setIsPreviewOpen}
        initialPage={previewPage}
      />
    </div>
  );
}
