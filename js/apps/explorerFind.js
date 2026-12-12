import { SOUNDS } from '../os/AudioMixer.js';
import { showInfoDialog } from '../os/DialogManager.js';
import {
    DialogHelpController,
    bindDialogKeys,
    createOwnedDialogWindow,
    findTextMatch,
    wireControlLabel,
    wireDirectionRadios
} from '../os/dialogTools.js';

const SKIP_ANCESTOR_SELECTOR = "[hidden], script, style, noscript, template";
const BLOCK_DISPLAY_VALUES = new Set([
    "block",
    "flex",
    "grid",
    "list-item",
    "table",
    "table-row",
    "table-cell",
    "table-caption"
]);

const HELP_ENTRIES = [
    [".notepad-find-input", "Provides a space for you to type the text you want to search for."],
    [".ie-match-whole-word", "Specifies whether you want Internet Explorer to search for whole word occurrences of the text typed in the **Find What** box, or occurrences that might also be part of a larger word.\n\nFor example, if you want to find the word ''this'' and specify whole word matches only, then larger words such as ''thistle'' are ignored while searching."],
    [".notepad-match-case", "Specifies whether you want Internet Explorer to distinguish between uppercase and lowercase characters when searching for occurrences of the text typed in the **Find What** box."],
    [".notepad-dir-up", "Specifies that you want to search toward the beginning of the document for occurrences of the text typed in the **Find What** box."],
    [".notepad-dir-down", "Specifies that you want to search toward the end of the document for occurrences of the text typed in the **Find What** box."],
    [".notepad-btn-find-next", "Finds and selects the next occurrence of the text typed in the **Find What** box."],
    [".notepad-btn-cancel", "Closes the dialog box without saving any changes you have made."]
];

function getBlockAncestor(el, root, win) {
    let cur = el;
    while (cur && cur !== root) {
        if (BLOCK_DISPLAY_VALUES.has(win.getComputedStyle(cur).display)) {
            return cur;
        }
        cur = cur.parentElement;
    }
    return root;
}

function isHiddenElement(el, root, win) {
    let cur = el;
    while (cur && cur !== root) {
        const cs = win.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden") return true;
        cur = cur.parentElement;
    }
    return false;
}

function collectVisibleText(root) {
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const chars = [];
    const charMap = [];
    let lastBlock = null;
    let lastChar = "";

    let node;
    while ((node = walker.nextNode())) {
        const el = node.parentElement;
        if (!el || el.closest(SKIP_ANCESTOR_SELECTOR) || isHiddenElement(el, root, win)) {
            continue;
        }
        const raw = node.nodeValue || "";
        if (!raw) continue;

        const blockEl = getBlockAncestor(el, root, win);
        if (lastBlock && blockEl !== lastBlock && chars.length > 0 && lastChar !== "\n") {
            chars.push("\n");
            charMap.push(null);
            lastChar = "\n";
        }

        const preformatted = win.getComputedStyle(el).whiteSpace.startsWith("pre");
        let emittedFromNode = false;
        let i = 0;

        while (i < raw.length) {
            if (!preformatted && /\s/.test(raw[i])) {
                let j = i + 1;
                while (j < raw.length && /\s/.test(raw[j])) j++;
                if (chars.length > 0 && !/\s/.test(lastChar)) {
                    chars.push(" ");
                    charMap.push({ node, startOffset: i, endOffset: j });
                    lastChar = " ";
                    emittedFromNode = true;
                }
                i = j;
            } else {
                chars.push(raw[i]);
                charMap.push({ node, startOffset: i, endOffset: i + 1 });
                lastChar = raw[i];
                emittedFromNode = true;
                i++;
            }
        }

        if (emittedFromNode) {
            lastBlock = blockEl;
        }
    }

    return { text: chars.join(""), charMap };
}

function getSelectionOffsets(selection, root, charMap) {
    if (!selection || selection.rangeCount === 0) {
        return { start: 0, hasSelection: false };
    }
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer)) {
        return { start: 0, hasSelection: false };
    }

    let start = charMap.length;
    for (let i = 0; i < charMap.length; i++) {
        const entry = charMap[i];
        if (!entry) continue;
        const probe = Math.max(entry.startOffset, entry.endOffset - 1);
        if (range.comparePoint(entry.node, probe) >= 0) {
            start = i;
            break;
        }
    }

    return { start, hasSelection: !range.collapsed };
}

// Manages the owned modeless Find dialog for Explorer web pages
export class ExplorerFindDialog {
    constructor(explorer) {
        this.explorer = explorer;
        this.findText = "";
        this.matchWholeWord = false;
        this.matchCase = false;
        this.direction = "down";
        this.dialog = null;
        this.help = new DialogHelpController(HELP_ENTRIES);
    }

    ensureDialog() {
        if (this.dialog) return this.dialog;

        const win = createOwnedDialogWindow({
            ownerId: this.explorer.id,
            prefix: "ie-find",
            templateId: "explorer-find-template",
            modal: false,
            help: this.help
        });
        const { winEl } = win;
        const findInput = winEl.querySelector(".notepad-find-input");
        const wholeWordInput = winEl.querySelector(".ie-match-whole-word");
        const matchCaseInput = winEl.querySelector(".notepad-match-case");
        const findNextBtn = winEl.querySelector(".notepad-btn-find-next");
        const cancelBtn = winEl.querySelector(".notepad-btn-cancel");

        wireControlLabel(wholeWordInput, `${win.id}-whole-word`);
        wireControlLabel(matchCaseInput, `${win.id}-match-case`);
        const syncDirection = wireDirectionRadios(win, (val) => {
            this.direction = val;
        });

        const syncDisabled = () => {
            if (findNextBtn) findNextBtn.disabled = !findInput?.value;
        };

        findInput?.addEventListener("input", () => {
            this.findText = findInput.value;
            syncDisabled();
        });
        wholeWordInput?.addEventListener("change", () => {
            this.matchWholeWord = Boolean(wholeWordInput.checked);
        });
        matchCaseInput?.addEventListener("change", () => {
            this.matchCase = Boolean(matchCaseInput.checked);
        });
        findNextBtn?.addEventListener("click", () => this.findNext());

        bindDialogKeys(win, {
            cancelBtn,
            onFindNext: () => this.findNext(),
            onConfirm: () => {
                if (!findNextBtn?.disabled) this.findNext();
            }
        });

        this.dialog = {
            win,
            sync: () => {
                if (findInput) findInput.value = this.findText;
                if (wholeWordInput) wholeWordInput.checked = this.matchWholeWord;
                if (matchCaseInput) matchCaseInput.checked = this.matchCase;
                syncDirection(this.direction);
                syncDisabled();
            },
            focus: () => {
                findInput?.focus();
                findInput?.select();
            }
        };

        return this.dialog;
    }

    open() {
        const dialog = this.ensureDialog();
        dialog.sync();
        dialog.win.open();
        dialog.focus();
    }

    findNext() {
        if (!this.findText) {
            this.open();
            return false;
        }

        const root = this.explorer.getWebSearchTarget();
        if (!root) return false;

        const doc = root.ownerDocument;
        const win = doc.defaultView;
        const selection = win?.getSelection();
        const { text, charMap } = collectVisibleText(root);
        const { start, hasSelection } = getSelectionOffsets(selection, root, charMap);

        const matchIdx = findTextMatch(text, this.findText, {
            start,
            hasSelection,
            matchCase: this.matchCase,
            matchWholeWord: this.matchWholeWord,
            direction: this.direction
        });

        if (matchIdx === -1) {
            const dlg = this.dialog;
            showInfoDialog({
                title: "Microsoft Internet Explorer",
                message: "Finished searching the document.",
                icon: "assets/system/dialog_warning.png",
                sound: SOUNDS.EXCLAMATION,
                ownerId: dlg?.win.isVisible() ? dlg.win.id : this.explorer.id,
                onAfterClose: () => {
                    if (dlg?.win.isVisible()) dlg.focus();
                }
            });
            return false;
        }

        const startPos = charMap[matchIdx];
        const endPos = charMap[matchIdx + this.findText.length - 1];
        if (!startPos || !endPos) return false;

        const range = doc.createRange();
        range.setStart(startPos.node, startPos.startOffset);
        range.setEnd(endPos.node, endPos.endOffset);
        selection.removeAllRanges();
        selection.addRange(range);

        startPos.node.parentElement?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        return true;
    }

    destroy() {
        this.help.destroy();
        this.dialog?.win.close();
        this.dialog?.win.destroy();
        this.dialog = null;
    }
}
