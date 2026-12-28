# Google sign-in setup

These steps let the app offer "Sign in with Google" next to `user` / `password`. They take about 10 minutes and need a Google account. Nothing here is required for password sign-in; without these settings the Google button is simply hidden.

## 1. Create a Google Cloud project

1. Open <https://console.cloud.google.com/> and sign in.
2. Use the project picker at the top of the page, select **New project**, name it (for example `kanban-studio-local`), and select **Create**.
3. Make sure the new project is selected in the project picker before continuing.

## 2. Configure the consent screen (Google Auth Platform)

In the console menu, open **Google Auth Platform** (on older consoles: **APIs & Services > OAuth consent screen**). If prompted, select **Get started**.

1. **Branding**: enter an app name (for example `Kanban Studio`), a user support email, and a developer contact email. Leave the logo, app domain, and authorized domains empty; they are not needed for `localhost`.
2. **Audience**: choose **External**. (**Internal** is only available to Google Workspace organizations.) Leave the publishing status as **Testing**.
3. **Audience > Test users**: select **Add users** and add every Google email you will sign in with. While the app is in Testing, Google refuses everyone else before they reach the app. This list should match `GOOGLE_ALLOWED_EMAILS` below.
4. **Data access**: no scopes need to be added here. The app requests only `openid`, `email`, and `profile`, which are non-sensitive, so Google's app verification is not required.

## 3. Create the OAuth client

1. Open **Google Auth Platform > Clients** (older consoles: **APIs & Services > Credentials > Create credentials > OAuth client ID**) and select **Create client**.
2. **Application type**: **Web application**. Name it (for example `Kanban Studio local`).
3. **Authorized JavaScript origins**: leave empty. Sign-in runs on the server.
4. **Authorized redirect URIs**: select **Add URI** and enter exactly:

   ```
   http://localhost:8000/api/auth/google/callback
   ```

   It must match character for character: `http` (not `https`), `localhost` (not `127.0.0.1`), port `8000`, and the path, with no trailing slash.
5. Select **Create**. Copy the **Client ID** and **Client secret**, and select **Download JSON** to keep a copy. The console may not show the secret again; if it is lost, add a new secret on the client's page.

New or changed client settings can take a few minutes to take effect.

## 4. Configure the app

Add these lines to `.env` in the project root (the same file as `OPENROUTER_API_KEY`):

```
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_ALLOWED_EMAILS=you@gmail.com,teammate@gmail.com
APP_BASE_URL=http://localhost:8000
```

- `GOOGLE_ALLOWED_EMAILS` is a comma-separated list; case does not matter. If it is empty, every Google sign-in is refused.
- `APP_BASE_URL` builds the redirect URI sent to Google. It is optional while you use `http://localhost:8000`. If you change the port, change it here and in the client's authorized redirect URIs.
- `.env` is ignored by git. Never commit the client secret.

Restart the app so it reads the new values: run the stop script and then the start script for your platform (see `README.md`). Then reload any open app tab (Ctrl+Shift+R, or Cmd+Shift+R on macOS); a tab opened before the restart keeps running the old page.

## 5. Check it works

1. Open <http://localhost:8000> using `localhost`, not `127.0.0.1`. The browser keeps a short-lived sign-in cookie per host name, so starting on `127.0.0.1` and returning from Google to `localhost` fails.
2. <http://localhost:8000/api/auth/providers> should show `{"google":true}`.
3. Select **Sign in with Google**, choose an allowlisted account, and approve. You return to the app signed in, with a new board that has the four default columns. The header shows "Signed in as" with your email.
4. Signing in again with the same account opens the same board. `user` / `password` still opens its own, separate board.
5. A Google account that is not in `GOOGLE_ALLOWED_EMAILS` returns to the sign-in screen with "This Google account is not allowed to sign in."

## Troubleshooting

| What you see | Likely cause | Fix |
| --- | --- | --- |
| No "Sign in with Google" button | The browser tab still runs the page from before the restart, or `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is missing | Reload the page (Ctrl+Shift+R, or Cmd+Shift+R on macOS). If it is still missing, open <http://localhost:8000/api/auth/providers>: `{"google":false}` means `.env` is incomplete or the app was not restarted |
| Google page: `Error 400: redirect_uri_mismatch` | The registered redirect URI differs from `APP_BASE_URL` + `/api/auth/google/callback` | Make them identical (scheme, host, port, path), then wait a few minutes |
| Google page: "Access blocked" or "has not completed the Google verification process" | The account is not a test user while the app is in Testing | Add it under **Audience > Test users** |
| "This Google account is not allowed to sign in." | The email is not in `GOOGLE_ALLOWED_EMAILS` | Add it and restart the app |
| "This Google account's email address is not verified." | Google reports the email as unverified | Use an account with a verified email |
| "Google sign-in was cancelled." | You declined on Google's consent screen | Try again and approve |
| "Google sign-in failed. Try again." | Wrong client secret, the sign-in took more than 10 minutes, the page was opened on `127.0.0.1`, or Google could not be reached | Check the secret, open the app on `localhost`, and retry |

## Later: running on a real domain

Google allows plain `http` only for `localhost`. For a hosted deployment, add an `https://your-domain/api/auth/google/callback` redirect URI to the client, set `APP_BASE_URL=https://your-domain` and `COOKIE_SECURE=true`, and publish the consent screen (Audience > Publish app) if people outside the test-user list need access.
