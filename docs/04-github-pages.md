# Put the page on GitHub Pages

The page is plain files in `site/`. GitHub Pages hosts them for free from a
public repository. Only code and fake demo data are in the repository; the
real data stays in the Google Sheet.

## 1. Make the repository

On github.com: **New repository**, name it `booth-signup`, **Public**, and
leave "Add a README" unticked (there's one already).

## 2. Point the page at your Sheet

In `site/config.js`, paste the web app URL from
[03-google-setup.md](03-google-setup.md):

```js
window.BOOTH_CONFIG = {
  apiUrl: 'https://script.google.com/macros/s/AKfy...your id.../exec'
};
```

The address is public once the page is up, and that's fine: it does nothing
without a private family or leader link.

## 3. Push

From PowerShell, one at a time:

```powershell
cd path\to\booth-signup
```

```powershell
git init
```

```powershell
git add .
```

```powershell
git commit -m "Booth sign-up, first version"
```

```powershell
git branch -M main
```

```powershell
git remote add origin https://github.com/YOUR-GITHUB-NAME/booth-signup.git
```

```powershell
git push -u origin main
```

## 4. Turn on Pages

1. On GitHub, the **Actions** tab shows "Test and deploy" running. It runs the
   tests, then publishes `site/` to a `gh-pages` branch. Wait for the green check.
2. **Settings > Pages > Build and deployment**: Source **Deploy from a branch**,
   branch **gh-pages**, folder **/ (root)**, **Save**.
3. A minute later the page is at `https://YOUR-GITHUB-NAME.github.io/booth-signup/`.
   Put that address in the `site_url` setting in the Sheet.

From then on, every push to `main` tests and republishes the page. If a test
fails, nothing is published.

## A custom domain?

Not needed. Families open the page from their private link, so nobody types
the address. A domain (about $12 to $20 a year) only helps if many troops end
up using it and you want a neutral address that isn't tied to your GitHub name.
If you get one, keep "Girl Scouts" out of the name; it's their trademark.
