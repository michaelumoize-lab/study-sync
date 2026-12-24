import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "healthy",
    service: "StudySync Web Gateway",
    timestamp: new Date().toISOString(),
  });
}
