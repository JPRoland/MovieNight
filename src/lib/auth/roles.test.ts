import type { User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  extractDiscordIdentity,
  hasHostAccess,
  isAdmin,
  parseHostDiscordIds,
  resolveBootstrapRole,
  sanitizeRedirectPath,
  validateBanChange,
  validateRoleChange,
} from "./roles";

describe("role predicates", () => {
  it("distinguishes admin from host and member privileges", () => {
    expect(isAdmin("admin")).toBe(true);
    expect(isAdmin("host")).toBe(false);
    expect(isAdmin("member")).toBe(false);

    expect(hasHostAccess("admin")).toBe(true);
    expect(hasHostAccess("host")).toBe(true);
    expect(hasHostAccess("member")).toBe(false);
    expect(hasHostAccess(null)).toBe(false);
  });
});

describe("parseHostDiscordIds", () => {
  it("returns an empty set for undefined or blank values", () => {
    expect(parseHostDiscordIds(undefined).size).toBe(0);
    expect(parseHostDiscordIds("   ").size).toBe(0);
  });

  it("parses comma-separated Discord IDs and trims whitespace", () => {
    const ids = parseHostDiscordIds(" 123456 , , 789012,345678 ");
    expect(Array.from(ids)).toEqual(["123456", "789012", "345678"]);
  });
});

describe("resolveBootstrapRole", () => {
  it("prioritizes ADMIN_DISCORD_IDS and existing admin role over host", () => {
    const hostIds = new Set(["111", "222"]);
    const adminIds = new Set(["111", "333"]);
    expect(resolveBootstrapRole("111", "host", hostIds, adminIds)).toBe(
      "admin"
    );
    expect(resolveBootstrapRole("333", null, hostIds, adminIds)).toBe("admin");
    expect(resolveBootstrapRole("999", "admin", hostIds, adminIds)).toBe(
      "admin"
    );
  });

  it("assigns host when discordId is listed in HOST_DISCORD_IDS or already host", () => {
    const hostIds = new Set(["111", "222"]);
    expect(resolveBootstrapRole("111", null, hostIds)).toBe("host");
    expect(resolveBootstrapRole("222", "member", hostIds)).toBe("host");
    expect(resolveBootstrapRole("999", "host", new Set(["111"]))).toBe(
      "host"
    );
  });

  it("defaults to member for new or existing non-staff users", () => {
    expect(resolveBootstrapRole("999", null, new Set(["111"]))).toBe("member");
    expect(resolveBootstrapRole("999", "member", new Set())).toBe("member");
  });
});

describe("validateRoleChange", () => {
  it("rejects hosts and members with 403", () => {
    expect(
      validateRoleChange({
        actorRole: "host",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "member",
        targetIsBanned: false,
        newRole: "host",
        totalActiveAdminCount: 1,
      })
    ).toEqual({
      ok: false,
      status: 403,
      error: "Only admins can manage member roles.",
    });

    expect(
      validateRoleChange({
        actorRole: "member",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "member",
        targetIsBanned: false,
        newRole: "host",
        totalActiveAdminCount: 1,
      })
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("prevents demoting the last remaining active admin", () => {
    const result = validateRoleChange({
      actorRole: "admin",
      actorId: "u1",
      targetId: "u1",
      targetCurrentRole: "admin",
      targetIsBanned: false,
      newRole: "host",
      totalActiveAdminCount: 1,
    });
    expect(result).toEqual({
      ok: false,
      status: 400,
      error: "Cannot demote the last active admin.",
    });
  });

  it("allows admins to promote/demote hosts and demote another admin when >= 2 active admins exist", () => {
    expect(
      validateRoleChange({
        actorRole: "admin",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "member",
        targetIsBanned: false,
        newRole: "host",
        totalActiveAdminCount: 1,
      })
    ).toEqual({ ok: true });

    expect(
      validateRoleChange({
        actorRole: "admin",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "host",
        targetIsBanned: false,
        newRole: "member",
        totalActiveAdminCount: 1,
      })
    ).toEqual({ ok: true });

    expect(
      validateRoleChange({
        actorRole: "admin",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "admin",
        targetIsBanned: false,
        newRole: "host",
        totalActiveAdminCount: 2,
      })
    ).toEqual({ ok: true });
  });
});

describe("validateBanChange", () => {
  it("rejects non-admins, self-suspension, and suspending the last active admin", () => {
    expect(
      validateBanChange({
        actorRole: "host",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "member",
        targetIsBanned: false,
        nextIsBanned: true,
        totalActiveAdminCount: 1,
      })
    ).toMatchObject({ ok: false, status: 403 });

    expect(
      validateBanChange({
        actorRole: "admin",
        actorId: "u1",
        targetId: "u1",
        targetCurrentRole: "admin",
        targetIsBanned: false,
        nextIsBanned: true,
        totalActiveAdminCount: 2,
      })
    ).toMatchObject({ ok: false, status: 400 });

    expect(
      validateBanChange({
        actorRole: "admin",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "admin",
        targetIsBanned: false,
        nextIsBanned: true,
        totalActiveAdminCount: 1,
      })
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("allows admins to suspend and unsuspend members and hosts", () => {
    expect(
      validateBanChange({
        actorRole: "admin",
        actorId: "u1",
        targetId: "u2",
        targetCurrentRole: "host",
        targetIsBanned: false,
        nextIsBanned: true,
        totalActiveAdminCount: 1,
      })
    ).toEqual({ ok: true });
  });
});

describe("sanitizeRedirectPath", () => {
  it("keeps safe relative paths", () => {
    expect(sanitizeRedirectPath("/admin")).toBe("/admin");
    expect(sanitizeRedirectPath("/polls/abc?view=results")).toBe(
      "/polls/abc?view=results"
    );
  });

  it("rejects external or protocol-relative redirects", () => {
    expect(sanitizeRedirectPath("https://evil.example")).toBe("/");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/");
    expect(sanitizeRedirectPath(null)).toBe("/");
    expect(sanitizeRedirectPath(undefined)).toBe("/");
  });
});

describe("extractDiscordIdentity", () => {
  it("extracts discordId, username, and avatarUrl from Supabase user metadata", () => {
    const mockUser = {
      id: "uuid-1",
      user_metadata: {
        provider_id: "9876543210",
        full_name: "Cinephile",
        avatar_url: "https://cdn.discordapp.com/avatars/9876543210/abc.png",
      },
      identities: [],
    } as unknown as User;

    expect(extractDiscordIdentity(mockUser)).toEqual({
      discordId: "9876543210",
      username: "Cinephile",
      avatarUrl: "https://cdn.discordapp.com/avatars/9876543210/abc.png",
    });
  });
});
