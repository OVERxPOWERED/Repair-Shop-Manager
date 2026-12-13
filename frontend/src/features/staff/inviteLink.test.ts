import { describe, expect, it, beforeEach } from "vitest";
import {
  buildJoinLink,
  clearPendingJoinCode,
  extractJoinCodeFromUrl,
  getPendingJoinCode,
  normalizeJoinCode,
  storePendingJoinCode,
} from "./inviteLink";

describe("inviteLink", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("normalizes valid join codes", () => {
    expect(normalizeJoinCode(" fx-e4tkej9l ")).toBe("FX-E4TKEJ9L");
    expect(normalizeJoinCode("")).toBeNull();
    expect(normalizeJoinCode("ab")).toBeNull();
    expect(normalizeJoinCode("invalid code!")).toBeNull();
  });

  it("builds canonical https join URLs", () => {
    expect(buildJoinLink("fx-e4tkej9l")).toBe(
      "https://fixpro-web-one.vercel.app/join/?code=FX-E4TKEJ9L"
    );
    expect(buildJoinLink(null)).toBe("https://fixpro-web-one.vercel.app/join/");
  });

  it("extracts join code from deep link URLs", () => {
    expect(
      extractJoinCodeFromUrl("https://fixpro-web-one.vercel.app/join/?code=fx-123456")
    ).toBe("FX-123456");
    expect(
      extractJoinCodeFromUrl("https://fixpro-web-one.vercel.app/join?code=FX-ABCD")
    ).toBe("FX-ABCD");
    expect(
      extractJoinCodeFromUrl("https://fixpro-web-one.vercel.app/home/?code=FX-ABCD")
    ).toBeNull();
  });

  it("persists and clears pending join code", () => {
    storePendingJoinCode("fx-9988aabb");
    expect(getPendingJoinCode()).toBe("FX-9988AABB");
    clearPendingJoinCode();
    expect(getPendingJoinCode()).toBeNull();
  });
});
