# Самиздат66

A self-service library. Every book has an NFC tag, and one tag on the cabinet switches on checkout and return. No librarian and no app.

- `docs/`: the website, served by GitHub Pages
- `script/Code.gs`: the Google Apps Script that keeps loans in a private Google Sheet and sends the emails
- `dev/`: a local copy of the library for testing (needs Node.js)

## Setting it up

Sign in to Google as the library's account, not your personal one.

1. **Sheet.** Create a blank spreadsheet at <https://sheets.new> and name it `Самиздат66`. Never share it publicly: it holds names and emails.
2. **Script.** In the Sheet, open **Extensions → Apps Script**. Delete what is there, paste all of `script/Code.gs`, and save.
3. **Authorise.** Choose `setup` in the function list and press **Run**. Google warns that the app is unverified, because it is your own script: choose **Advanced → Go to …** and allow it. The Sheet now has its tabs; reload it to see the **Самиздат66** menu.
4. **Deploy.** In Apps Script, choose **Deploy → New deployment → Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**. Copy the address ending in `/exec`.
5. **Connect.** Paste that address into `docs/config.js`. It is not a secret.
6. **Website.** Push to GitHub, then under **Settings → Pages** choose *Deploy from a branch*, `main`, `/docs`.

After changing `Code.gs`, paste it again and use **Deploy → Manage deployments → Edit → New version**, which keeps the same address.

## Daily use

- **Add a book:** menu **Самиздат66 → Додај књигу**. Write the link it shows to the book's tag with NFC Tools (a URL record).
- **Many books at once:** fill in rows on the `Књиге` tab, leaving `Шифра` empty, then choose **Направи линкове за унете редове**.
- **Cabinet tag:** **Самиздат66 → Линк за орман**.
- **Withdraw a book:** set `Активна` to `не`.
- **Who has what:** the `Статистика` tab, refreshed every morning or from the menu.

Test each tag before locking it, because locking is permanent. Don't change `Шифра` or `Шифра ормана` once tags are written.

## Testing locally

    node --test dev/test.mjs
    node dev/server.mjs

## Licence

The code is under the [MIT licence](LICENSE). The fonts in `docs/fonts/` (IBM Plex Mono and Rubik Mono One) are under the SIL Open Font License, included next to them.
