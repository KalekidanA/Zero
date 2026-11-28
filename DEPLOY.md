# Deploy & install Zero

Zero is static files only. GitHub hosts the code; your data lives encrypted in each browser and never touches GitHub.

## 1. First deploy (GitHub Pages, ~5 minutes)

1. **Merge the work into `main`.** The deploy workflow (`.github/workflows/deploy.yml`) runs only on pushes to `main`, and `main` currently holds just PLAN.md. On GitHub: **Pull requests → New pull request → base: `main`, compare: `claude/phase-6-deploy-polish-fbkoq7` → Create → Merge**. (This branch contains phases 0–6.)
2. **Turn on Pages:** repo **Settings → Pages → Build and deployment → Source: "GitHub Actions"**.
3. **Watch the run:** **Actions → "Deploy to GitHub Pages"**. It runs `npm ci → npm test → npm run build → deploy`. A failing test stops the deploy. If the run started before step 2 and failed, click **Re-run all jobs**.
4. **Open** https://kalekidana.github.io/Zero/ (the `/Zero/` part is case-sensitive).

The repo can stay public: it holds no data. A private repo with Pages needs a paid GitHub plan.

## 2. Recommended: your own subdomain (PLAN.md 6.3)

Browser storage is per origin, and every Pages site under `kalekidana.github.io` shares one origin. Any other Pages project on your account could read or clear Zero's storage. A subdomain gives Zero its own origin.

1. **Do this before you enter real data.** If you already have data at the `github.io` URL, go to **Settings → Backup & move devices → Export .zero** first, because data does not follow a URL change.
2. **DNS:** at your domain registrar, add a `CNAME` record with host `zero` and value `kalekidana.github.io`. Wait for it to resolve (`dig zero.yourdomain.com` shows the github.io name).
3. **Optional but recommended:** verify the domain at **GitHub → your profile Settings → Pages → Add a domain**. This prevents domain takeover.
4. **Repo Settings → Pages → Custom domain:** `zero.yourdomain.com` → **Save**. When the DNS check passes, tick **Enforce HTTPS**. The certificate can take up to about an hour.
5. **Repo Settings → Secrets and variables → Actions → Variables → New repository variable:** name `ZERO_BASE`, value `/`.
6. **Actions → Deploy to GitHub Pages → Run workflow** (on `main`).
7. Open `https://zero.yourdomain.com/`, create your profile, and **Import .zero** if you exported in step 1.

To go back to the github.io URL, delete the `ZERO_BASE` variable, remove the custom domain, and re-run the workflow.

## 3. Install on your phone

Install from the final URL (the subdomain if you set one up). Each URL is a separate, empty app.

**iPhone / iPad (Safari only, because other iOS browsers can't install web apps):**
1. Open the URL in **Safari**.
2. Tap **Share** (the square with an up arrow) → scroll → **Add to Home Screen** → keep the name "Zero" → **Add**.
3. Open Zero **from the Home Screen icon** from now on. The Safari tab and the Home Screen app have separate storage on iOS.
4. Create your profile. **Settings → Storage** should then say "persistent ✓".

**Android (Chrome):**
1. Open the URL in **Chrome**.
2. Tap **⋮ → Install app** (or "Add to Home screen" → **Install**).
3. Open Zero from the app drawer or the Home screen.

**Desktop (Chrome / Edge):** click the install icon at the right of the address bar, or **⋮ → Cast, save and share → Install page as app**.

## 4. Updates

Push to `main` → the workflow redeploys. Open apps show an **"Update available — Reload"** toast. Tap Reload when you're not mid-edit, because updates never interrupt a save.

## 5. Daily-use safety checklist

- **There's no password recovery.** Write the passphrase down somewhere safe.
- **Export a `.zero` backup at least weekly.** The app nags after 7 days. On iPhone the file goes to Files → Downloads. Keep a copy off the phone.
- iOS can clear storage for web apps that haven't been opened for weeks, so backups are your safety net.
- Log anything odd in `BUGS.md` (what you did / what you expected / what happened), then run a bug-fix session.

## Local development

```sh
npm ci
npm run dev        # http://localhost:5173/Zero/
npm test           # vitest
npm run build      # tsc --noEmit && vite build  (ZERO_BASE=/ npm run build for a root deploy)
npm run preview    # serve dist/
```
