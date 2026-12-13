import type { User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  extractDiscordIdentity,
  parseHostDiscordIds,
  resolveBootstrapRole,
  sanitizeRedirectPath,
  validateRoleChange,
} from "./roles";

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
  it("assigns host when discordId is listed in HOST_DISCORD_IDS", () => {
    const hostIds = new Set(["111", "222"]);
    expect(resolveBootstrapRole("111", null, hostIds)).toBe("host");
    expect(resolveBootstrapRole("222", "member", hostIds)).toBe("host");
  });

  it("preserves existing host role even if not in HOST_DISCORD_IDS", () => {
    expect(resolveBootstrapRole("999", "host", new Set(["111"]))).toBe(
      "host"
    );
  });

  it("defaults to member for new or existing non-host users", () => {
    expect(resolveBootstrapRole("999", null, new Set(["111"]))).toBe("member");
    expect(resolveBootstrapRole("999", "member", new Set())).toBe("member");
  });
});

describe("validateRoleChange", () => {
  it("rejects non-host actors with 403", () => {
    const result = validateRoleChange({
      actorRole: "member",
      actorId: "u1",
      targetId: "u2",
      targetCurrentRole: "member",
      newRole: "host",
      totalHostCount: 1,
    });
    expect(result).toEqual({
      ok: false,
      status: 403,
      error: "Only hosts can manage member roles.",
    });
  });

  it("prevents demoting the last remaining host", () => {
    const result = validateRoleChange({
      actorRole: "host",
      actorId: "u1",
      targetId: "u1",
      targetCurrentRole: "host",
      newRole: "member",
      totalHostCount: 1,
    });
    expect(result).toEqual({
      ok: false,
      status: 400,
      error: "Cannot demote the last remaining host.",
    });
  });

  it("allows demoting a host when another host exists", () => {
    const result = validateRoleChange({
      actorRole: "host",
      actorId: "u1",
      targetId: "u2",
      targetCurrentRole: "host",
      newRole: "member",
      totalHostCount: 2,
    });
    expect(result).toEqual({ ok: true });
  });

  it("allows promoting a member to host", () => {
    const result = validateRoleChange({
      actorRole: "host",
      actorId: "u1",
      targetId: "u2",
      targetCurrentRole: "member",
      newRole: "host",
      totalHostCount: 1,
    });
    expect(result).toEqual({ ok: true });
  });
});

describe("sanitizeRedirectPath", () => {
  it("keeps safe relative paths", () => {
    expect(sanitizeRedirectPath("/host/members")).toBe("/host/members");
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
