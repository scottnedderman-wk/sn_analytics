import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { initialsFor, UserMenu } from "./UserMenu";

test("initials come from the display name, else the email's local part", () => {
  expect(initialsFor({ username: "scott.nedderman@workiva.com", displayName: "Scott Nedderman" })).toBe("SN");
  expect(initialsFor({ username: "scott.nedderman@workiva.com" })).toBe("SN");
  expect(initialsFor({ username: "pat@workiva.com" })).toBe("PA");
});

test("the menu shows the signed-in name with an account button, and nothing before it is known", () => {
  expect(renderToString(<UserMenu />)).toBe("");
  const html = renderToString(
    <UserMenu me={{ username: "pat@workiva.com", displayName: "Pat Lee", logoutUrl: "https://iam/logout" }} />,
  );
  expect(html).toContain('aria-label="Account menu"');
  expect(html).toContain("Pat Lee");
  expect(html).toContain(">PL<");
  expect(html).toContain('aria-expanded="false"');
  expect(html).not.toContain("Sign out"); // closed until clicked
});

test("an avatar image is used when there is one", () => {
  const html = renderToString(<UserMenu me={{ username: "pat@workiva.com", avatarUrl: "https://img/pat.png" }} />);
  expect(html).toContain('src="https://img/pat.png"');
});
