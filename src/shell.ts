const rail = document.querySelector<HTMLElement>("#rail")!;
if (document.body.dataset.page !== "home") {
  const opener = document.querySelector<HTMLButtonElement>("#open-menu")!;
  const closer = document.querySelector<HTMLButtonElement>("#close-menu")!;
  const shade = document.querySelector<HTMLElement>("#shade")!;
  const narrow = matchMedia("(max-width: 959px)");

  function menu(open: boolean, restore = false) {
    opener.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("drawer", open);
    shade.hidden = !open;
    rail.inert = narrow.matches && !open;
    document.querySelector<HTMLElement>("#content")!.inert = open;
    document.querySelector<HTMLElement>(".mobile")!.inert = open;
    if (open) closer.focus();
    else if (restore) opener.focus();
  }

  opener.onclick = () => menu(true);
  closer.onclick = shade.onclick = () => menu(false, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !shade.hidden) menu(false, true);
  });
  narrow.addEventListener("change", () => menu(false));
  window.addEventListener("pageshow", () => menu(false));
  menu(false);
}
export {};
