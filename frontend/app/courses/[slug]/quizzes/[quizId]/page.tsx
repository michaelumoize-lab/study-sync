import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getServerSession } from "@/lib/get-session";
import { getCourseByIdOrSlug } from "@/data/courses";
import { getDocumentsForCourse } from "@/data/documents";
import { getQuizWithQuestionsAndAttempts } from "@/data/quizzes";
import { WorkspaceTitleSync } from "@/components/courses/workspace-context";
import { QuizRunnerView } from "@/components/courses/workspace/quizzes/quiz-runner-view";

interface QuizRunnerPageProps {
  params: Promise<{ slug: string; quizId: string }>;
}

export async function generateMetadata({
  params,
}: QuizRunnerPageProps): Promise<Metadata> {
  const { slug, quizId } = await params;
  const session = await getServerSession();
  if (!session?.user?.id) {
    return { title: "Practice Quiz — StudySync" };
  }

  const [course, quiz] = await Promise.all([
    getCourseByIdOrSlug(slug, session.user.id),
    getQuizWithQuestionsAndAttempts(quizId, session.user.id),
  ]);

  if (!course || !quiz || quiz.courseId !== course.id) {
    return { title: "Quiz Not Found — StudySync" };
  }

  return {
    title: `${quiz.title} — ${course.title} Quiz`,
    description: `Practice quiz for ${course.title} with grounded explanations.`,
  };
}

export default async function QuizRunnerPage({ params }: QuizRunnerPageProps) {
  const { slug, quizId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(
      `/auth/sign-in?redirectTo=${encodeURIComponent(
        `/courses/${slug}/quizzes/${quizId}`
      )}`
    );
  }

  const course = await getCourseByIdOrSlug(slug, session.user.id);
  if (!course) {
    notFound();
  }

  const [quiz, documents] = await Promise.all([
    getQuizWithQuestionsAndAttempts(quizId, session.user.id),
    getDocumentsForCourse(course.id, session.user.id),
  ]);

  if (!quiz || quiz.courseId !== course.id) {
    notFound();
  }

  return (
    <>
      <WorkspaceTitleSync title={`${course.title} · Quiz`} />
      <QuizRunnerView course={course} quiz={quiz} documents={documents} />
    </>
  );
}
