import { Crown, ShieldCheck, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { UserRole } from "@/types/database";

export function RoleBadge({ role }: { role: UserRole }) {
  if (role === "admin") {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-amber-500/40 bg-amber-500/15 text-amber-300"
      >
        <ShieldCheck className="h-3 w-3" />
        Admin
      </Badge>
    );
  }

  if (role === "host") {
    return (
      <Badge variant="default" className="gap-1">
        <Crown className="h-3 w-3" />
        Host
      </Badge>
    );
  }

  return (
    <Badge variant="secondary" className="gap-1">
      <User className="h-3 w-3" />
      Member
    </Badge>
  );
}
