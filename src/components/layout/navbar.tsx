import Image from "next/image";
import Link from "next/link";
import { Film, LogOut, ShieldCheck, Vote } from "lucide-react";
import { RoleBadge } from "@/components/layout/role-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isAdmin } from "@/lib/auth/roles";
import type { Profile } from "@/types/database";

interface NavbarProps {
  profile: Profile | null;
}

export function Navbar({ profile }: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-foreground"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Film className="h-4 w-4" />
            </span>
            <span>Movie Night</span>
          </Link>

          <nav className="hidden items-center gap-1 sm:flex">
            <Link
              href="/"
              className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              Suggestions
            </Link>
            <Link
              href="/polls"
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Vote className="h-3.5 w-3.5" />
              Polls
            </Link>
            {isAdmin(profile?.role) && (
              <Link
                href="/admin"
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {profile ? (
            <>
              <div className="flex items-center gap-2.5">
                {profile.avatar_url ? (
                  <Image
                    src={profile.avatar_url}
                    alt={profile.username}
                    width={28}
                    height={28}
                    unoptimized
                    className="h-7 w-7 rounded-full border border-border object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs font-medium">
                    {profile.username.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span className="hidden text-sm font-medium sm:inline">
                  {profile.username}
                </span>
                <RoleBadge role={profile.role} />
                {profile.is_banned && (
                  <Badge
                    variant="outline"
                    className="border-rose-500/40 bg-rose-500/15 text-rose-300"
                  >
                    Suspended
                  </Badge>
                )}
              </div>

              <form action="/auth/signout" method="post">
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              </form>
            </>
          ) : (
            <Link href="/login">
              <Button size="sm">Sign in with Discord</Button>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
