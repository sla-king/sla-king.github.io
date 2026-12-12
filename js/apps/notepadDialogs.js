import { showInfoDialog, showMessageDialog } from '../os/DialogManager.js';
import { SOUNDS, playSound } from '../os/AudioMixer.js';
import {
    DialogHelpController,
    bindDialogKeys,
    createOwnedDialogWindow,
    findTextMatch,
    listenGlobalExit,
    wireControlLabel,
    wireDirectionRadios
} from '../os/dialogTools.js';

const MAX_FIND_ERROR_CHARS = 40;

const HELP_ENTRIES = [
    [".notepad-find-input", "Provides a space for you to type the text you want to find."],
    [".notepad-replace-input", "Provides a space for you to type the text you want to replace with the text you typed in **Find what**."],
    [".notepad-goto-input", "Provides a space for you to type the line number you want the cursor to go to. Line numbers are counted down the left margin beginning at the top of the document."],
    [".notepad-checkbox-wrap", "Finds only text with uppercase and lowercase characters as specified in **Find what**."],
    [".notepad-direction-box", "Specifies which direction to search starting from the insertion point in the document. Click **Up** to search from the insertion point to the top. Click **Down** to search from the insertion point to the bottom."],
    [".notepad-btn-find-next", "Finds the next instance of the text specified in **Find what**."],
    [".notepad-btn-replace", "Finds the next instance of text specified in **Find what** and replaces it with the text in **Replace with**."],
    [".notepad-btn-replace-all", "Finds all instances of text specified in **Find what** and replaces it with the text in **Replace with**."],
    [".notepad-btn-ok", "Closes the dialog box and saves any changes you have made."],
    [".notepad-btn-cancel", "Closes the dialog box without saving any changes you have made."]
];

function formatFindErrorQuery(query) {
    return query.length > MAX_FIND_ERROR_CHARS
        ? `${query.slice(0, MAX_FIND_ERROR_CHARS)}...`
        : query;
}

function replaceAllOccurrences(text, query, replacement, matchCase) {
    if (!query) return { text, count: 0 };
    const haystack = matchCase ? text : text.toLowerCase();
    const needle = matchCase ? query : query.toLowerCase();
    let result = "";
    let cursor = 0;
    let count = 0;

    while (true) {
        const index = haystack.indexOf(needle, cursor);
        if (index === -1) {
            result += text.slice(cursor);
            break;
        }
        result += text.slice(cursor, index) + replacement;
        cursor = index + query.length;
        count++;
    }
    return { text: result, count };
}

// Manages Notepad's Find, Replace, and Goto line dialogs and search state
export class NotepadDialogs {
    constructor(notepad) {
        this.notepad = notepad;
        this.findText = "";
        this.replaceText = "";
        this.matchCase = false;
        this.direction = "down";

        this.findDialog = null;
        this.replaceDialog = null;
        this.gotoDialog = null;
        this.help = new DialogHelpController(HELP_ENTRIES);
        this.numberBalloonEl = null;
        this.numberBalloonTimer = null;
        this.cleanupBalloonDismiss = null;
    }

    ensureNumberBalloon() {
        if (this.numberBalloonEl) return this.numberBalloonEl;
        const balloon = document.createElement("div");
        balloon.className = "xp-power-balloon notepad-number-balloon";
        balloon.setAttribute("role", "tooltip");
        balloon.hidden = true;

        const tailTemplate = document.querySelector("#xp-power-balloon .xp-power-balloon-tail");
        if (tailTemplate) {
            balloon.appendChild(tailTemplate.cloneNode(true));
        }

        const titleEl = document.createElement("div");
        titleEl.className = "xp-power-balloon-title";
        const iconEl = document.createElement("img");
        iconEl.className = "notepad-number-balloon-icon";
        iconEl.src = "assets/system/dialog_error.png";
        iconEl.alt = "";
        titleEl.append(iconEl, "Unacceptable Character");

        const bodyEl = document.createElement("div");
        bodyEl.className = "xp-power-balloon-body";
        bodyEl.textContent = "You can only type a number here.";

        balloon.append(titleEl, bodyEl);
        document.body.appendChild(balloon);
        this.numberBalloonEl = balloon;
        return balloon;
    }

    showNumberBalloon(anchorEl) {
        if (!anchorEl) return;
        this.hideNumberBalloon();
        playSound(SOUNDS.DING);

        const balloon = this.ensureNumberBalloon();
        balloon.hidden = false;

        const rect = anchorEl.getBoundingClientRect();
        const left = Math.max(8, Math.min(rect.left + 2, window.innerWidth - balloon.offsetWidth - 8));
        const top = Math.min(rect.bottom + 12, window.innerHeight - balloon.offsetHeight - 8);
        balloon.style.left = `${left}px`;
        balloon.style.top = `${top}px`;

        this.numberBalloonTimer = setTimeout(() => this.hideNumberBalloon(), 4000);
        queueMicrotask(() => {
            if (balloon.hidden) return;
            this.cleanupBalloonDismiss = listenGlobalExit({
                onPointerDown: () => this.hideNumberBalloon(),
                onBlur: () => this.hideNumberBalloon()
            });
        });
    }

    hideNumberBalloon() {
        clearTimeout(this.numberBalloonTimer);
        this.numberBalloonTimer = null;
        this.cleanupBalloonDismiss?.();
        this.cleanupBalloonDismiss = null;
        if (this.numberBalloonEl) {
            this.numberBalloonEl.hidden = true;
        }
    }

    get textarea() {
        return this.notepad.textarea;
    }

    seedFindTextFromSelection() {
        const textarea = this.textarea;
        if (!textarea) return;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? start;
        if (start === end) return;
        const selected = textarea.value.slice(start, end);
        if (selected && !selected.includes("\n")) {
            this.findText = selected;
        }
    }

    getActiveSearchDialog() {
        if (this.replaceDialog?.win.isVisible()) return this.replaceDialog;
        if (this.findDialog?.win.isVisible()) return this.findDialog;
        return null;
    }

    createSearchDialog({ prefix, templateId, getDirection, setupExtra }) {
        const win = createOwnedDialogWindow({
            ownerId: this.notepad.id,
            prefix,
            templateId,
            modal: false,
            help: this.help
        });
        const { winEl } = win;
        const findInput = winEl.querySelector(".notepad-find-input");
        const matchCaseInput = winEl.querySelector(".notepad-match-case");
        const findNextBtn = winEl.querySelector(".notepad-btn-find-next");
        const cancelBtn = winEl.querySelector(".notepad-btn-cancel");
        const queryButtons = Array.from(winEl.querySelectorAll(".notepad-dialog-buttons button"))
            .filter((btn) => btn !== cancelBtn);

        wireControlLabel(matchCaseInput, `${win.id}-match-case`);

        const syncDisabled = () => {
            const empty = !findInput?.value;
            for (const btn of queryButtons) {
                btn.disabled = empty;
            }
        };

        findInput?.addEventListener("input", () => {
            this.findText = findInput.value;
            syncDisabled();
        });
        matchCaseInput?.addEventListener("change", () => {
            this.matchCase = Boolean(matchCaseInput.checked);
        });
        findNextBtn?.addEventListener("click", () => this.findNext(getDirection()));

        bindDialogKeys(win, {
            cancelBtn,
            onFindNext: () => this.findNext(getDirection()),
            onConfirm: () => {
                if (!findNextBtn?.disabled) this.findNext(getDirection());
            }
        });

        const extraSync = setupExtra?.(win) || (() => {});

        return {
            win,
            sync: () => {
                if (findInput) findInput.value = this.findText;
                if (matchCaseInput) matchCaseInput.checked = this.matchCase;
                extraSync();
                syncDisabled();
            },
            focus: () => {
                findInput?.focus();
                findInput?.select();
            }
        };
    }

    ensureFindDialog() {
        if (this.findDialog) return this.findDialog;
        this.findDialog = this.createSearchDialog({
            prefix: "notepad-find",
            templateId: "notepad-find-template",
            getDirection: () => this.direction,
            setupExtra: (win) => {
                const syncDirection = wireDirectionRadios(win, (val) => {
                    this.direction = val;
                });
                return () => syncDirection(this.direction);
            }
        });
        return this.findDialog;
    }

    ensureReplaceDialog() {
        if (this.replaceDialog) return this.replaceDialog;
        this.replaceDialog = this.createSearchDialog({
            prefix: "notepad-replace",
            templateId: "notepad-replace-template",
            getDirection: () => "down",
            setupExtra: (win) => {
                const replaceInput = win.winEl.querySelector(".notepad-replace-input");
                replaceInput?.addEventListener("input", () => {
                    this.replaceText = replaceInput.value;
                });
                win.winEl.querySelector(".notepad-btn-replace")
                    ?.addEventListener("click", () => this.replaceCurrentOrFindNext());
                win.winEl.querySelector(".notepad-btn-replace-all")
                    ?.addEventListener("click", () => this.replaceAll());
                return () => {
                    if (replaceInput) replaceInput.value = this.replaceText;
                };
            }
        });
        return this.replaceDialog;
    }

    ensureGotoDialog() {
        if (this.gotoDialog) return this.gotoDialog;
        const win = createOwnedDialogWindow({
            ownerId: this.notepad.id,
            prefix: "notepad-goto",
            templateId: "notepad-goto-template",
            modal: true,
            help: this.help,
            onClose: () => {
                this.hideNumberBalloon();
                this.notepad.focusEditor();
            }
        });
        const { winEl } = win;
        const lineInput = winEl.querySelector(".notepad-goto-input");
        const okBtn = winEl.querySelector(".notepad-btn-ok");
        const cancelBtn = winEl.querySelector(".notepad-btn-cancel");

        const focusLineInput = () => {
            lineInput?.focus();
            lineInput?.select();
        };

        win.onBlockedFocus = focusLineInput;

        const submit = () => {
            const raw = (lineInput?.value || "").trim();
            const lineNumber = raw ? Number(raw) : 0;
            const lines = (this.textarea?.value || "").split("\n");
            if (lineNumber < 1 || lineNumber > lines.length) {
                this.hideNumberBalloon();
                showMessageDialog({
                    title: "Notepad - Goto Line",
                    message: "Line number out of range",
                    ownerId: win.id,
                    onAfterClose: focusLineInput
                });
                return;
            }

            let offset = 0;
            for (let i = 0; i < lineNumber - 1; i++) {
                offset += lines[i].length + 1;
            }

            win.close();
            if (this.textarea) {
                this.textarea.setSelectionRange(offset, offset);
                this.textarea.focus();
                this.notepad.updateStatusBar();
            }
        };

        lineInput?.addEventListener("keydown", (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
            if (/^\d$/.test(e.key)) {
                this.hideNumberBalloon();
                return;
            }
            e.preventDefault();
            this.showNumberBalloon(lineInput);
        });
        lineInput?.addEventListener("input", () => {
            const raw = lineInput.value;
            const digits = raw.replace(/\D+/g, "");
            if (digits === raw) {
                this.hideNumberBalloon();
                return;
            }
            const before = raw.slice(0, lineInput.selectionStart ?? raw.length).replace(/\D+/g, "").length;
            lineInput.value = digits;
            lineInput.setSelectionRange(before, before);
            this.showNumberBalloon(lineInput);
        });
        lineInput?.addEventListener("blur", () => this.hideNumberBalloon());

        okBtn?.addEventListener("click", submit);
        bindDialogKeys(win, { cancelBtn, onConfirm: submit });

        this.gotoDialog = {
            win,
            sync: () => {
                const cursor = this.notepad.getStatusCursorIndex();
                const currentLine = (this.textarea?.value.slice(0, cursor) || "").split("\n").length;
                if (lineInput) lineInput.value = String(currentLine);
            },
            focus: focusLineInput
        };
        return this.gotoDialog;
    }

    openDialog(dialog, { seedSelection = false, otherDialog = null } = {}) {
        if (otherDialog?.win.isVisible()) {
            otherDialog.win.close();
        }
        if (seedSelection) this.seedFindTextFromSelection();
        dialog.sync();
        dialog.win.open();
        dialog.focus();
    }

    openFind() {
        this.openDialog(this.ensureFindDialog(), {
            seedSelection: true,
            otherDialog: this.replaceDialog
        });
    }

    openReplace() {
        this.openDialog(this.ensureReplaceDialog(), {
            seedSelection: true,
            otherDialog: this.findDialog
        });
    }

    openGoto() {
        this.openDialog(this.ensureGotoDialog());
    }

    findNext(direction = this.direction) {
        if (!this.findText) {
            this.openFind();
            return false;
        }
        const textarea = this.textarea;
        if (!textarea) return false;

        const selStart = textarea.selectionStart ?? 0;
        const selEnd = textarea.selectionEnd ?? 0;
        const index = findTextMatch(textarea.value, this.findText, {
            start: selStart,
            hasSelection: selStart < selEnd,
            matchCase: this.matchCase,
            direction
        });

        if (index === -1) {
            const activeDialog = this.getActiveSearchDialog();
            showInfoDialog({
                title: "Notepad",
                message: `Cannot find "${formatFindErrorQuery(this.findText)}"`,
                ownerId: activeDialog?.win.id || this.notepad.id,
                onAfterClose: () => {
                    if (activeDialog?.win.isVisible()) activeDialog.focus();
                    else this.notepad.focusEditor();
                }
            });
            return false;
        }

        if (document.activeElement === textarea) textarea.blur();
        textarea.setSelectionRange(index, index + this.findText.length);
        textarea.focus();
        this.notepad.updateStatusBar();
        return true;
    }

    replaceCurrentOrFindNext() {
        const textarea = this.textarea;
        if (!textarea || !this.findText) return;

        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? start;
        const selected = textarea.value.slice(start, end);
        const matches = this.matchCase
            ? selected === this.findText
            : selected.toLowerCase() === this.findText.toLowerCase();

        if (matches) {
            this.notepad.replaceSelection(this.replaceText);
        }
        this.findNext("down");
    }

    replaceAll() {
        const textarea = this.textarea;
        if (!textarea || !this.findText) return;

        const { text, count } = replaceAllOccurrences(
            textarea.value,
            this.findText,
            this.replaceText,
            this.matchCase
        );
        if (count === 0) return;

        const activeEl = this.replaceDialog?.win.winEl.contains(document.activeElement)
            ? document.activeElement
            : null;
        textarea.focus();
        textarea.setSelectionRange(0, textarea.value.length);
        this.notepad.replaceSelection(text);
        textarea.setSelectionRange(0, 0);
        this.notepad.updateStatusBar();
        activeEl?.focus({ preventScroll: true });
    }

    destroy() {
        this.help.destroy();
        this.hideNumberBalloon();
        this.numberBalloonEl?.remove();
        this.numberBalloonEl = null;
        for (const dialog of [this.findDialog, this.replaceDialog, this.gotoDialog]) {
            if (!dialog) continue;
            dialog.win.close();
            dialog.win.destroy();
        }
        this.findDialog = null;
        this.replaceDialog = null;
        this.gotoDialog = null;
    }
}
