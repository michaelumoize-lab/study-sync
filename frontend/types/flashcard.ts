import type { FlashcardCitation } from "@/db/schema/flashcards";

export type FlashcardRating = "NEW" | "HARD" | "MEDIUM" | "EASY";

export interface FlashcardItem {
  id: string;
  deckId: string;
  front: string;
  back: string;
  citation: FlashcardCitation | null;
  rating: FlashcardRating;
  lastReviewedAt: Date | null;
  createdAt: Date;
}

export interface FlashcardDeckSummary {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  sourceDocumentId: string | null;
  sourceDocumentTitle: string | null;
  totalCards: number;
  masteredCards: number;
  hardCount: number;
  mediumCount: number;
  easyCount: number;
  newCount: number;
  lastReviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FlashcardDeckDetail extends FlashcardDeckSummary {
  cards: FlashcardItem[];
}
