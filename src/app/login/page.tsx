import { redirect } from "next/navigation";
import { Film } from "lucide-react";
import { DiscordLoginButton } from "@/components/auth/discord-login-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { sanitizeRedirectPath } from "@/lib/auth/roles";
import { getCurrentSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  missing_code: "Discord sign-in did not return an authorization code.",
  oauth_failed: "Could not complete Discord OAuth sign-in. Please try again.",
  profile_sync_failed: "Signed in, but failed to sync your community profile.",
  server_config:
    "Server authentication configuration is incomplete (check SUPABASE_SERVICE_ROLE_KEY).",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { user } = await getCurrentSession();
  const params = await searchParams;
  const nextPath = sanitizeRedirectPath(params.next);

  if (user) {
    redirect(nextPath);
  }

  const supabaseReady = isSupabaseConfigured();
  const errorText = params.error
    ? ERROR_MESSAGES[params.error] ?? "Authentication failed."
    : null;

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center py-12">
      <Card>
        <CardHeader className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Film className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl">Sign in to Movie Night</CardTitle>
          <CardDescription>
            Connect your Discord account to suggest movies, upvote picks, and
            vote in weekly community polls.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!supabaseReady && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
              Supabase environment variables are not configured yet. Set{" "}
              <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
              in <code className="font-mono">.env.local</code>.
            </div>
          )}

          {errorText && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
              {errorText}
            </div>
          )}

          <DiscordLoginButton nextPath={nextPath} disabled={!supabaseReady} />
        </CardContent>
      </Card>
    </div>
  );
}
