import { requestUser, type AuthConfig, type Authenticator } from "@/lib/auth";

/** Who is signed in, and the CSRF token the page must send with writes. Behind the same gate as everything else. */
export function meRoutes(auth: Authenticator, config: AuthConfig) {
  return {
    "/api/me": {
      GET: (req: Request) => {
        const user = requestUser(req);
        if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
        const writers = config.writers;
        return Response.json({
          username: user.username,
          displayName: user.displayName || "",
          // Only https images are ever handed to the page.
          avatarUrl: user.avatarUrl?.startsWith("https://") ? user.avatarUrl : "",
          logoutUrl: auth.logoutUrl(),
          canWrite:
            writers.length === 0 ||
            writers.includes(user.username.toLowerCase()) ||
            writers.includes(user.userId.toLowerCase()),
          csrfToken: auth.csrfFor(req, user),
        });
      },
    },
  };
}
