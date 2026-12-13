"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sanitizeRedirectPath } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/client";

interface DiscordLoginButtonProps {
  nextPath?: string;
  disabled?: boolean;
}

export function DiscordLoginButton({
  nextPath = "/",
  disabled = false,
}: DiscordLoginButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleLogin() {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const supabase = createClient();
      const safeNext = sanitizeRedirectPath(nextPath);
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "discord",
        options: {
          redirectTo,
        },
      });

      if (error) {
        setErrorMessage(error.message);
        setIsLoading(false);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to start Discord login."
      );
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button
        type="button"
        size="lg"
        className="w-full bg-[#5865F2] text-white hover:bg-[#4752C4]"
        onClick={handleLogin}
        disabled={disabled || isLoading}
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Connecting to Discord...
          </>
        ) : (
          "Continue with Discord"
        )}
      </Button>

      {errorMessage && (
        <p className="text-center text-sm text-rose-400">{errorMessage}</p>
      )}
    </div>
  );
}
