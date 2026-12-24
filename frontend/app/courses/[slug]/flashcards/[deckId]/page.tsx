import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getServerSession } from "@/lib/get-session";
import { getCourseByIdOrSlug } from "@/data/courses";
import { getDocumentsForCourse } from "@/data/documents";
import { getFlashcardDeckWithCards } from "@/data/flashcards";
import { WorkspaceTitleSync } from "@/components/courses/workspace-context";
import { FlashcardStudyView } from "@/components/courses/workspace/flashcards/flashcard-study-view";

interface FlashcardStudyPageProps {
  params: Promise<{ slug: string; deckId: string }>;
}

export async function generateMetadata({
  params,
}: FlashcardStudyPageProps): Promise<Metadata> {
  const { slug, deckId } = await params;
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { title: "Study Flashcards — StudySync" };
  }

  const [course, deck] = await Promise.all([
    getCourseByIdOrSlug(slug, session.user.id),
    getFlashcardDeckWithCards(deckId, session.user.id),
  ]);

  if (!course || !deck || deck.courseId !== course.id) {
    return { title: "Deck Not Found — StudySync" };
  }

  return {
    title: `${deck.title} — ${course.title} Flashcards`,
    description:
      deck.description ||
      `Active recall flashcard study deck for ${course.title}`,
  };
}

export default async function FlashcardStudyPage({
  params,
}: FlashcardStudyPageProps) {
  const { slug, deckId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(
      `/auth/sign-in?redirectTo=${encodeURIComponent(
        `/courses/${slug}/flashcards/${deckId}`
      )}`
    );
  }

  const course = await getCourseByIdOrSlug(slug, session.user.id);
  if (!course) {
    notFound();
  }

  const [deck, documents] = await Promise.all([
    getFlashcardDeckWithCards(deckId, session.user.id),
    getDocumentsForCourse(course.id, session.user.id),
  ]);

  if (!deck || deck.courseId !== course.id) {
    notFound();
  }

  return (
    <>
      <WorkspaceTitleSync title={`${course.title} · Flashcards`} />
      <FlashcardStudyView course={course} deck={deck} documents={documents} />
    </>
  );
}
