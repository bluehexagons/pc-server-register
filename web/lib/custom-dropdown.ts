import { escapeHtml } from "./html.js";

export type DropdownOption = { value: string; label: string };

type DropdownMarkupOptions = {
  id: string;
  labelId: string;
  value: string;
  options: DropdownOption[];
};

let activeDropdown: HTMLElement | null = null;
let typeahead = "";
let typeaheadTimeout = 0;
let documentListenerInstalled = false;
const rootsWithListeners = new WeakSet<HTMLElement>();

function dropdownWithin(root: ParentNode, id: string): HTMLElement | null {
  return (
    [...root.querySelectorAll<HTMLElement>(".custom-dropdown")].find(
      (dropdown) => dropdown.id === id,
    ) ?? null
  );
}

function optionsFor(dropdown: HTMLElement): HTMLButtonElement[] {
  return [...dropdown.querySelectorAll<HTMLButtonElement>(".dropdown-option")];
}

function closeDropdown(restoreFocus = false): void {
  if (!activeDropdown) return;
  const dropdown = activeDropdown;
  typeahead = "";
  window.clearTimeout(typeaheadTimeout);
  const menu = dropdown.querySelector<HTMLElement>(".dropdown-menu");
  const trigger = dropdown.querySelector<HTMLButtonElement>(".dropdown-trigger");
  if (menu) menu.hidden = true;
  dropdown.classList.remove("is-open", "opens-up");
  trigger?.setAttribute("aria-expanded", "false");
  activeDropdown = null;
  if (restoreFocus) trigger?.focus();
}

function focusOption(dropdown: HTMLElement, index: number): void {
  const options = optionsFor(dropdown);
  if (!options.length) return;
  const option = options[(index + options.length) % options.length];
  option?.focus();
}

function openDropdown(dropdown: HTMLElement, preferredIndex?: number): void {
  if (activeDropdown && activeDropdown !== dropdown) closeDropdown();
  const menu = dropdown.querySelector<HTMLElement>(".dropdown-menu");
  const trigger = dropdown.querySelector<HTMLButtonElement>(".dropdown-trigger");
  if (!menu || !trigger) return;

  activeDropdown = dropdown;
  dropdown.classList.add("is-open");
  menu.hidden = false;
  trigger.setAttribute("aria-expanded", "true");

  const bounds = dropdown.getBoundingClientRect();
  dropdown.classList.toggle(
    "opens-up",
    bounds.bottom + menu.scrollHeight > window.innerHeight - 12 &&
      bounds.top > menu.scrollHeight + 12,
  );
  const selectedIndex = optionsFor(dropdown).findIndex(
    (option) => option.getAttribute("aria-selected") === "true",
  );
  focusOption(dropdown, preferredIndex ?? Math.max(0, selectedIndex));
}

function chooseOption(option: HTMLButtonElement): void {
  const dropdown = option.closest<HTMLElement>(".custom-dropdown");
  if (!dropdown) return;
  dropdown.dataset.value = option.dataset.value ?? "";
  const valueLabel = dropdown.querySelector<HTMLElement>(".dropdown-value");
  if (valueLabel) valueLabel.textContent = option.textContent?.trim() ?? "";
  optionsFor(dropdown).forEach((candidate) => {
    candidate.setAttribute("aria-selected", String(candidate === option));
  });
  closeDropdown(true);
  dropdown.dispatchEvent(new Event("change", { bubbles: true }));
}

function installDocumentListener(): void {
  if (documentListenerInstalled) return;
  documentListenerInstalled = true;
  document.addEventListener("pointerdown", (event) => {
    if (activeDropdown && !activeDropdown.contains(event.target as Node)) closeDropdown();
  });
}

/** Return the selected value from a custom dropdown by its wrapper id. */
export function customDropdownValue(root: ParentNode, id: string): string | null {
  return dropdownWithin(root, id)?.dataset.value ?? null;
}

/** Update a custom dropdown without dispatching its change event. */
export function setCustomDropdownValue(root: ParentNode, id: string, value: string): boolean {
  const dropdown = dropdownWithin(root, id);
  const option =
    dropdown && optionsFor(dropdown).find((candidate) => candidate.dataset.value === value);
  if (!dropdown || !option) return false;
  dropdown.dataset.value = value;
  const valueLabel = dropdown.querySelector<HTMLElement>(".dropdown-value");
  if (valueLabel) valueLabel.textContent = option.textContent?.trim() ?? "";
  optionsFor(dropdown).forEach((candidate) => {
    candidate.setAttribute("aria-selected", String(candidate === option));
  });
  return true;
}

/** Render an accessible, themeable button and listbox pair. */
export function customDropdownMarkup({
  id,
  labelId,
  value,
  options,
}: DropdownMarkupOptions): string {
  const selectedValue = options.some((option) => option.value === value)
    ? value
    : (options[0]?.value ?? "");
  const selected = options.find((option) => option.value === selectedValue) ?? {
    value: "",
    label: "Select an option",
  };
  const safeId = escapeHtml(id);
  const safeLabelId = escapeHtml(labelId);
  return `<div class="custom-dropdown" id="${safeId}" data-value="${escapeHtml(selected.value)}">
    <button class="dropdown-trigger" id="${safeId}-trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="${safeId}-listbox" aria-labelledby="${safeLabelId} ${safeId}-value">
      <span class="dropdown-value" id="${safeId}-value">${escapeHtml(selected.label)}</span>
      <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m3.5 6 4.5 4 4.5-4" /></svg>
    </button>
    <div class="dropdown-menu" id="${safeId}-listbox" role="listbox" aria-labelledby="${safeLabelId}" hidden>
      ${options
        .map(
          (option) =>
            `<button class="dropdown-option" type="button" role="option" data-value="${escapeHtml(option.value)}" aria-selected="${String(option.value === selectedValue)}" tabindex="-1">${escapeHtml(option.label)}</button>`,
        )
        .join("")}
    </div>
  </div>`;
}

/** Install delegated pointer and keyboard behavior once for a long-lived view host. */
export function installCustomDropdowns(root: HTMLElement): void {
  if (rootsWithListeners.has(root)) return;
  rootsWithListeners.add(root);
  installDocumentListener();

  root.addEventListener("click", (event) => {
    // A nested view may also install delegation; handle each event only once.
    if (event.defaultPrevented) return;
    if (!(event.target instanceof Element)) return;
    const trigger = event.target.closest<HTMLButtonElement>(".dropdown-trigger");
    if (trigger && root.contains(trigger)) {
      event.preventDefault();
      const dropdown = trigger.closest<HTMLElement>(".custom-dropdown");
      if (!dropdown) return;
      if (activeDropdown === dropdown) closeDropdown(true);
      else openDropdown(dropdown);
      return;
    }
    const option = event.target.closest<HTMLButtonElement>(".dropdown-option");
    if (option && root.contains(option)) {
      event.preventDefault();
      chooseOption(option);
      return;
    }
    if (activeDropdown && root.contains(activeDropdown)) closeDropdown();
  });

  root.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    if (!(event.target instanceof HTMLButtonElement)) return;
    const target = event.target;
    const dropdown = target.closest<HTMLElement>(".custom-dropdown");
    if (!dropdown) return;

    if (target.classList.contains("dropdown-trigger")) {
      if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) return;
      event.preventDefault();
      if (activeDropdown === dropdown) {
        focusOption(dropdown, 0);
        return;
      }
      const selectedIndex = optionsFor(dropdown).findIndex(
        (option) => option.getAttribute("aria-selected") === "true",
      );
      const offset = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      openDropdown(dropdown, Math.max(0, selectedIndex + offset));
      return;
    }

    if (!target.classList.contains("dropdown-option") || activeDropdown !== dropdown) return;
    const options = optionsFor(dropdown);
    const index = options.indexOf(target);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(dropdown, index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(dropdown, index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(dropdown, 0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(dropdown, options.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeDropdown(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseOption(target);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      typeahead += event.key.toLocaleLowerCase();
      window.clearTimeout(typeaheadTimeout);
      typeaheadTimeout = window.setTimeout(() => {
        typeahead = "";
      }, 700);
      const start = Math.max(0, index + 1);
      const match = [...options.slice(start), ...options.slice(0, start)].find((option) =>
        (option.textContent ?? "").trim().toLocaleLowerCase().startsWith(typeahead),
      );
      if (match) {
        match.focus();
      }
    }
  });

  root.addEventListener("focusout", (event) => {
    if (!(event.target instanceof Element)) return;
    const dropdown = event.target.closest<HTMLElement>(".custom-dropdown");
    if (!dropdown) return;
    window.setTimeout(() => {
      if (activeDropdown === dropdown && !dropdown.contains(document.activeElement))
        closeDropdown();
    }, 0);
  });
}

/** Close an open menu before the view host is replaced during navigation. */
export function closeCustomDropdown(): void {
  closeDropdown();
}
