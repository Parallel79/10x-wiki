/**
 * "Copy link" buttons on the members and people pages, bundled to
 * /assets/copy.js. Without it the link still shows in a read-only box that
 * can be selected and copied by hand.
 *
 *   <input id="invite-link" readonly value="https://…/sign-in?next=…">
 *   <button type="button" data-copy="invite-link" hidden>Copy link</button>
 */
document.querySelectorAll<HTMLButtonElement>("button[data-copy]").forEach((button) => {
  const field = document.getElementById(button.dataset.copy ?? "") as HTMLInputElement | null;
  if (!field || !navigator.clipboard) return;
  const label = [...button.childNodes]; // icon and words, put back as they were
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      button.textContent = "Copied";
    } catch {
      field.select();
      button.textContent = "Select and copy";
    }
    setTimeout(() => button.replaceChildren(...label), 2000);
  });
});
