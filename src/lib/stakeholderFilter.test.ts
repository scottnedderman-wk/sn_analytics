import { expect, test } from "bun:test";
import type { RepoStakeholder } from "./model";
import { isMe, matchesStakeholder, ME_FILTER, meLabel } from "./stakeholderFilter";

const person = (name: string | null, email: string | null): RepoStakeholder => ({
  name,
  email,
  role: "developer",
  approved: false,
});
const me = { username: "Scott.Nedderman@workiva.com", displayName: "Scott Nedderman" };

test("a stakeholder is me when the emails match, ignoring case", () => {
  expect(isMe(person("S. N.", "scott.nedderman@workiva.com"), me)).toBe(true);
  expect(isMe(person("Scott Nedderman", "someone@workiva.com"), me)).toBe(false);
  expect(isMe(person("Scott Nedderman", null), me)).toBe(false);
  expect(isMe(person("x", "scott.nedderman@workiva.com"), null)).toBe(false);
});

test("the filter keeps repos where I am a stakeholder, by email not name", () => {
  const mine = [person("Other", "a@workiva.com"), person("Scott", "scott.nedderman@workiva.com")];
  const theirs = [person("Scott Nedderman", "different@workiva.com")];
  expect(matchesStakeholder(mine, ME_FILTER, me)).toBe(true);
  expect(matchesStakeholder(theirs, ME_FILTER, me)).toBe(false);
  expect(matchesStakeholder(undefined, ME_FILTER, me)).toBe(false);
  expect(matchesStakeholder(undefined, "all", me)).toBe(true);
  expect(matchesStakeholder(mine, "Other", me)).toBe(true);
  expect(matchesStakeholder(mine, "Nobody", me)).toBe(false);
});

test("the pinned label uses the display name, else the email", () => {
  expect(meLabel(me)).toBe("Me (Scott Nedderman)");
  expect(meLabel({ username: "pat@workiva.com" })).toBe("Me (pat@workiva.com)");
});
