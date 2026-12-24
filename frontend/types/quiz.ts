import type { QuizCitation } from "@/db/schema/quizzes";

export interface QuizQuestionItem {
  id: string;
  quizId: string;
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  citation: QuizCitation | null;
}

export interface QuizAttemptItem {
  id: string;
  quizId: string;
  scorePercent: number;
  userAnswers: Record<string, number>;
  completedAt: Date;
}

export interface QuizSummary {
  id: string;
  courseId: string;
  title: string;
  sourceDocumentId: string | null;
  sourceDocumentTitle: string | null;
  questionCount: number;
  attemptCount: number;
  bestScore: number | null;
  latestScore: number | null;
  recentScores: number[]; // oldest to newest (up to 5) for trend display
  lastAttemptAt: Date | null;
  createdAt: Date;
}

export interface QuizDetail extends QuizSummary {
  questions: QuizQuestionItem[];
  attempts: QuizAttemptItem[];
}
