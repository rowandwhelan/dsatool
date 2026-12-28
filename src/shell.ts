// On a phone the tools are one row that scrolls sideways. Start with the current one in view.
const nav = document.querySelector<HTMLElement>("#rail nav")!;
const current = nav.querySelector<HTMLElement>("[aria-current]");
if (current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
export {};
