interface VerificationEmailParams {
  to: string;
  name?: string | null;
  url: string;
}

const DEFAULT_FROM = "StudySync <onboarding@resend.dev>";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Sends a verification email via Resend.
 * In non-production environments without RESEND_API_KEY, logs the verification URL
 * to the server console so local development stays unblocked.
 */
export async function sendVerificationEmail({
  to,
  name,
  url,
}: VerificationEmailParams): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "RESEND_API_KEY is required in production to send verification emails."
      );
    }
    console.info(
      `[Email Verification] RESEND_API_KEY not set — verification link for ${to}: ${url}`
    );
    return;
  }

  const greetingName = escapeHtml(name?.trim() || "there");
  const safeUrl = escapeHtml(url);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Verify your StudySync email address",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #111827;">
          <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your email address</h2>
          <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #374151;">
            Hi ${greetingName}, welcome to StudySync! Click the button below to verify your email and unlock your study workspaces and AI Tutor.
          </p>
          <p style="margin: 24px 0;">
            <a href="${safeUrl}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-size: 14px; font-weight: 600;">
              Verify Email Address
            </a>
          </p>
          <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #6b7280;">
            If the button doesn't work, copy and paste this link into your browser:<br />
            <a href="${safeUrl}" style="color: #2563eb; word-break: break-all;">${safeUrl}</a>
          </p>
        </div>
      `,
      text: `Hi ${name?.trim() || "there"},\n\nVerify your StudySync email address by opening this link:\n${url}\n`,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error(
      `[Email Verification] Resend API returned ${response.status}: ${body.slice(0, 300)}`
    );
    throw new Error("Failed to send verification email.");
  }
}
