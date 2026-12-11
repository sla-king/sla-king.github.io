import { XPWindow } from './XPWindow.js';

export function wireControlLabel(inputEl, id, name = null) {
    if (!inputEl) return;
    inputEl.id = id;
    if (name) inputEl.name = name;
    const labelEl = inputEl.nextElementSibling;
    if (labelEl?.tagName === "LABEL") {
        labelEl.setAttribute("for", id);
    }
}

export function wireDirectionRadios(win, onSelect) {
    const dirUp = win.winEl.querySelector(".notepad-dir-up");
    const dirDown = win.winEl.querySelector(".notepad-dir-down");
    wireControlLabel(dirUp, `${win.id}-dir-up`, `${win.id}-dir`);
    wireControlLabel(dirDown, `${win.id}-dir-down`, `${win.id}-dir`);
    for (const radio of [dirUp, dirDown]) {
        radio?.addEventListener("change", () => {
            if (radio.checked) onSelect(radio.value);
        });
    }
    return (direction) => {
        if (dirUp) dirUp.checked = direction === "up";
        if (dirDown) dirDown.checked = direction !== "up";
    };
}

const IS_WORD_CHAR = /[\p{L}\p{N}_]/u;

export function findTextMatch(text, query, {
    start,
    hasSelection,
    matchCase = false,
    matchWholeWord = false,
    direction = "down"
}) {
    if (!query) return -1;
    const haystack = matchCase ? text : text.toLowerCase();
    const needle = matchCase ? query : query.toLowerCase();

    const isWholeWordAt = (idx) => {
        if (!matchWholeWord) return true;
        const before = idx > 0 ? text[idx - 1] : "";
        const after = idx + needle.length < text.length ? text[idx + needle.length] : "";
        return (!before || !IS_WORD_CHAR.test(before)) && (!after || !IS_WORD_CHAR.test(after));
    };

    if (direction === "up") {
        let pos = hasSelection ? start - 1 : start - needle.length;
        while (pos >= 0) {
            const idx = haystack.lastIndexOf(needle, pos);
            if (idx === -1) return -1;
            if (isWholeWordAt(idx)) return idx;
            pos = idx - 1;
        }
        return -1;
    }

    let pos = hasSelection ? start + 1 : start;
    while (pos <= haystack.length - needle.length) {
        const idx = haystack.indexOf(needle, pos);
        if (idx === -1) return -1;
        if (isWholeWordAt(idx)) return idx;
        pos = idx + 1;
    }
    return -1;
}

export function renderTooltipContent(el, text) {
    el.textContent = "";
    const paragraphs = text.split("\n\n");
    paragraphs.forEach((paragraph, idx) => {
        const container = paragraphs.length > 1 ? document.createElement("div") : el;
        if (paragraphs.length > 1) {
            if (idx > 0) container.style.marginTop = "6px";
            el.appendChild(container);
        }
        for (const part of paragraph.split(/(\*\*[^*]+\*\*)/g)) {
            if (!part) continue;
            if (part.startsWith("**") && part.endsWith("**")) {
                const strong = document.createElement("strong");
                strong.textContent = part.slice(2, -2);
                container.appendChild(strong);
            } else {
                container.appendChild(document.createTextNode(part));
            }
        }
    });
}

export function listenGlobalExit({ onPointerDown = null, onKeyDown = null, onBlur = null }) {
    if (onPointerDown) document.addEventListener("pointerdown", onPointerDown, true);
    if (onKeyDown) document.addEventListener("keydown", onKeyDown, true);
    if (onBlur) window.addEventListener("blur", onBlur);
    return () => {
        if (onPointerDown) document.removeEventListener("pointerdown", onPointerDown, true);
        if (onKeyDown) document.removeEventListener("keydown", onKeyDown, true);
        if (onBlur) window.removeEventListener("blur", onBlur);
    };
}

function swallowNextClick() {
    const onClick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
    };
    const detach = () => {
        setTimeout(() => document.removeEventListener("click", onClick, true), 0);
        document.removeEventListener("pointerup", detach, true);
        document.removeEventListener("pointercancel", detach, true);
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerup", detach, true);
    document.addEventListener("pointercancel", detach, true);
}

function findHelpTextAtPoint(winEl, helpEntries, x, y) {
    for (const [selector, text] of helpEntries) {
        const el = winEl.querySelector(selector);
        if (!el) continue;
        const box = el.closest(".notepad-dialog-row, .notepad-goto-row, .notepad-checkbox-wrap, .notepad-radio-wrap") || el;
        const rect = box.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
            return text;
        }
    }
    return null;
}

export function bindDialogKeys(win, { cancelBtn, onConfirm, onFindNext = null }) {
    cancelBtn?.addEventListener("click", () => win.close());
    win.winEl.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            e.preventDefault();
            win.close();
        } else if (e.key === "F3" && onFindNext) {
            e.preventDefault();
            onFindNext();
        } else if (e.key === "Enter" && e.target !== cancelBtn) {
            e.preventDefault();
            onConfirm();
        }
    });
}

// Manages What's This? help mode and tooltips for XP tool dialogs
export class DialogHelpController {
    constructor(helpEntries) {
        this.helpEntries = helpEntries;
        this.tooltipEl = null;
        this.cleanupHelpMode = null;
        this.cleanupTooltipDismiss = null;
    }

    attach(win, onClose = null) {
        win.onClose = () => {
            this.exitHelpMode();
            this.hideTooltip();
            onClose?.();
        };
        const helpBtn = win.winEl.querySelector('[aria-label="Help"]');
        helpBtn?.addEventListener("click", () => this.enterHelpMode(win, helpBtn));
    }

    enterHelpMode(win, helpBtn) {
        this.hideTooltip();
        this.exitHelpMode();
        const closeBtn = win.winEl.querySelector('[aria-label="Close"]');
        win.winEl.classList.add("is-help-mode");

        const unlisten = listenGlobalExit({
            onPointerDown: (e) => {
                if (e.button !== 0) return;
                if (closeBtn?.contains(e.target) || !win.winEl.contains(e.target)) {
                    this.exitHelpMode();
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                swallowNextClick();
                const clickedHelp = helpBtn.contains(e.target);
                this.exitHelpMode();
                if (clickedHelp) return;

                const text = findHelpTextAtPoint(win.winEl, this.helpEntries, e.clientX, e.clientY);
                if (text) this.showTooltip(text, e.clientX, e.clientY);
            },
            onKeyDown: (e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                e.stopPropagation();
                this.exitHelpMode();
            },
            onBlur: () => this.exitHelpMode()
        });

        this.cleanupHelpMode = () => {
            win.winEl.classList.remove("is-help-mode");
            unlisten();
        };
    }

    exitHelpMode() {
        this.cleanupHelpMode?.();
        this.cleanupHelpMode = null;
    }

    showTooltip(text, clientX, clientY) {
        this.hideTooltip();
        if (!this.tooltipEl) {
            this.tooltipEl = document.createElement("div");
            this.tooltipEl.className = "notepad-help-tooltip";
            this.tooltipEl.setAttribute("role", "tooltip");
            this.tooltipEl.hidden = true;
            document.body.appendChild(this.tooltipEl);
        }

        const tooltip = this.tooltipEl;
        renderTooltipContent(tooltip, text);
        tooltip.hidden = false;

        const left = Math.max(8, Math.min(clientX + 12, window.innerWidth - tooltip.offsetWidth - 8));
        const top = Math.max(8, Math.min(clientY + 18, window.innerHeight - tooltip.offsetHeight - 8));
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;

        queueMicrotask(() => {
            if (tooltip.hidden) return;
            this.cleanupTooltipDismiss = listenGlobalExit({
                onPointerDown: () => this.hideTooltip(),
                onKeyDown: (e) => {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                    this.hideTooltip();
                },
                onBlur: () => this.hideTooltip()
            });
        });
    }

    hideTooltip() {
        this.cleanupTooltipDismiss?.();
        this.cleanupTooltipDismiss = null;
        if (this.tooltipEl) {
            this.tooltipEl.hidden = true;
        }
    }

    destroy() {
        this.exitHelpMode();
        this.hideTooltip();
        this.tooltipEl?.remove();
        this.tooltipEl = null;
    }
}

export function createOwnedDialogWindow({ ownerId, prefix, templateId, modal, help, onClose = null }) {
    const win = new XPWindow({
        prefix,
        templateId,
        ownerId,
        modal,
        resizable: false,
        maximizable: false,
        showInTaskbar: false,
        statusBar: false
    });
    help?.attach(win, onClose);
    return win;
}
