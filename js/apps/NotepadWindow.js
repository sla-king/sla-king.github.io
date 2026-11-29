import { XPWindow } from '../os/XPWindow.js';
import { MenuBar } from '../os/MenuBar.js';
import { showErrorDialog, showShellAbout } from '../os/DialogManager.js';
import {
    HOME_PATH,
    getNode,
    getPathString,
    isFileNode,
    resolvePath
} from '../filesystem.js';

const DEFAULT_RECENT_DOCUMENTS = ["experience.txt", "about_me.txt"];
const MY_DOCUMENTS_PATH = [...HOME_PATH, "My Documents"];
const TEXT_FILE_TYPES = [{
    description: "Text Documents",
    accept: {
        "text/plain": [".txt", ".text", ".log", ".md", ".csv"],
        "application/json": [".json"]
    }
}];
const TEXT_FILE_ACCEPT = ".txt,.text,.log,.md,.csv,.json,text/plain,application/json";

const notepadInstances = new Map();
const blankNotepads = new Map();
const recentDocuments = [];

function pad2(value) {
    return String(value).padStart(2, "0");
}

function formatNotepadDate(date = new Date()) {
    const hours = date.getHours();
    const displayHours = hours % 12 || 12;
    const meridiem = hours >= 12 ? "PM" : "AM";
    return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}/${date.getFullYear()}  ${pad2(displayHours)}:${pad2(date.getMinutes())} ${meridiem}`;
}

function isAbortError(error) {
    return error?.name === "AbortError";
}

function normalizeTextFileName(name) {
    const trimmed = String(name || "").trim() || "Untitled.txt";
    return /\.[^/.]+$/.test(trimmed) ? trimmed : `${trimmed}.txt`;
}

async function pickTextFileForOpen() {
    if (typeof window.showOpenFilePicker === "function") {
        try {
            const [handle] = await window.showOpenFilePicker({ types: TEXT_FILE_TYPES });
            if (!handle) return null;
            return await handle.getFile();
        } catch (error) {
            if (isAbortError(error)) return null;
            throw error;
        }
    }

    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = TEXT_FILE_ACCEPT;
        input.style.display = "none";
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(result);
        };
        input.addEventListener("change", () => finish(input.files?.[0] || null));
        input.addEventListener("cancel", () => finish(null));
        document.body.appendChild(input);
        input.click();
    });
}

function downloadTextFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = normalizeTextFileName(name);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Notepad window for viewing and editing text files
export class NotepadWindow extends XPWindow {
    constructor({ title, content = "", filePath = null, onDispose }) {
        super({
            prefix: "notepad",
            templateId: "notepad-window-template",
            statusBarFields: [
                { className: "xp-status-message", keepEmpty: true },
                { className: "xp-status-info", text: "" }
            ]
        });
        this.onDispose = onDispose;
        this.bodyEl = this.winEl.querySelector(".notepad-body");
        this.textarea = this.winEl.querySelector(".notepad-textarea");
        this.filePath = filePath || null;
        this.fileName = filePath ? filePath.split(/[\\/]/).pop() : "Untitled.txt";
        this.lastFindQuery = "";
        if (this.textarea) {
            this.textarea.value = content;
        }
        this.menuBar = new MenuBar({
            containerEl: this.bodyEl,
            insertBeforeEl: this.textarea,
            focusElement: this.textarea,
            handleShortcuts: true,
            handleShortcutsInEditable: true,
            menus: [
                {
                    label: "File",
                    items: [
                        {
                            label: "New",
                            shortcut: "Ctrl+N",
                            onShortcut: () => openBlankNotepad(),
                            onClick: () => openBlankNotepad()
                        },
                        {
                            label: "Open...",
                            shortcut: "Ctrl+O",
                            onShortcut: () => this.openFile(),
                            onClick: () => this.openFile()
                        },
                        {
                            label: "Save",
                            shortcut: "Ctrl+S",
                            onShortcut: () => this.saveFile(),
                            onClick: () => this.saveFile()
                        },
                        {
                            label: "Save As...",
                            onShortcut: () => this.saveFileAs(),
                            onClick: () => this.saveFileAs()
                        },
                        { type: "divider" },
                        {
                            label: "Page Setup...",
                            onClick: () => this.printDocument()
                        },
                        {
                            label: "Print...",
                            shortcut: "Ctrl+P",
                            onShortcut: () => this.printDocument(),
                            onClick: () => this.printDocument()
                        },
                        { type: "divider" },
                        {
                            label: "Close",
                            onClick: () => this.close()
                        }
                    ]
                },
                {
                    label: "Edit",
                    items: [
                        {
                            label: "Undo",
                            shortcut: "Ctrl+Z",
                            disabled: () => !this.textarea,
                            onClick: () => this.runTextCommand("undo")
                        },
                        { type: "divider" },
                        {
                            label: "Cut",
                            shortcut: "Ctrl+X",
                            disabled: () => !this.hasSelection(),
                            onClick: () => this.runTextCommand("cut")
                        },
                        {
                            label: "Copy",
                            shortcut: "Ctrl+C",
                            disabled: () => !this.hasSelection(),
                            onClick: () => this.runTextCommand("copy")
                        },
                        {
                            label: "Paste",
                            shortcut: "Ctrl+V",
                            disabled: () => !this.textarea,
                            onClick: () => this.pasteText()
                        },
                        {
                            label: "Delete",
                            shortcut: "Del",
                            disabled: () => !this.hasSelection(),
                            onClick: () => this.deleteSelection()
                        },
                        { type: "divider" },
                        {
                            label: "Find...",
                            shortcut: "Ctrl+F",
                            disabled: true,
                            onShortcut: () => this.findText(true),
                            onClick: () => this.findText(true)
                        },
                        {
                            label: "Find Next",
                            shortcut: "F3",
                            disabled: true,
                            onShortcut: () => this.findText(false),
                            onClick: () => this.findText(false)
                        },
                        {
                            label: "Replace...",
                            shortcut: "Ctrl+H",
                            disabled: true,
                            onShortcut: () => this.replaceText(),
                            onClick: () => this.replaceText()
                        },
                        {
                            label: "Go To...",
                            shortcut: "Ctrl+G",
                            disabled: true,
                            onShortcut: () => this.goToLine(),
                            onClick: () => this.goToLine()
                        },
                        { type: "divider" },
                        {
                            label: "Select All",
                            shortcut: "Ctrl+A",
                            disabled: () => !this.textarea,
                            onClick: () => {
                                this.textarea?.focus();
                                this.textarea?.select();
                            }
                        },
                        {
                            label: "Time/Date",
                            shortcut: "F5",
                            disabled: () => !this.textarea,
                            onShortcut: () => this.insertTimeDate(),
                            onClick: () => this.insertTimeDate()
                        }
                    ]
                },
                {
                    label: "Format",
                    items: [
                        { label: "Word Wrap", disabled: true },
                        { label: "Font...", disabled: true }
                    ]
                },
                {
                    label: "View",
                    items: [
                        {
                            label: "Status Bar",
                            checked: () => this.isStatusBarVisible(),
                            onClick: () => this.toggleStatusBar()
                        }
                    ]
                },
                {
                    label: "Help",
                    items: [
                        { label: "Help Topics", disabled: true },
                        { type: "divider" },
                        { label: "About Notepad", onClick: () => showShellAbout("notepad", this.id) }
                    ]
                }
            ]
        });
        this.bindStatusBarEvents();
        this.updateStatusBar();
        this.setTitle(title);
    }

    bindStatusBarEvents() {
        if (!this.textarea) return;

        for (const eventName of ["input", "click", "keydown", "keyup", "select"]) {
            this.textarea.addEventListener(eventName, () => this.updateStatusBar());
        }

        this.statusPointerActive = false;
        this.handleStatusPointerDown = () => {
            this.statusPointerActive = true;
            this.updateStatusBar();
        };
        this.handleStatusPointerMove = () => {
            if (this.statusPointerActive) this.updateStatusBar();
        };
        this.handleStatusPointerUp = () => {
            if (!this.statusPointerActive) return;
            this.statusPointerActive = false;
            this.updateStatusBar();
        };
        this.handleStatusSelectionChange = () => {
            if (document.activeElement === this.textarea) this.updateStatusBar();
        };

        this.textarea.addEventListener("pointerdown", this.handleStatusPointerDown);
        document.addEventListener("pointermove", this.handleStatusPointerMove);
        document.addEventListener("pointerup", this.handleStatusPointerUp);
        document.addEventListener("pointercancel", this.handleStatusPointerUp);
        document.addEventListener("selectionchange", this.handleStatusSelectionChange);
    }

    getStatusCursorIndex() {
        const start = this.textarea?.selectionStart ?? 0;
        const end = this.textarea?.selectionEnd ?? start;
        if (start === end) return start;
        return this.textarea?.selectionDirection === "backward" ? start : end;
    }

    updateStatusBar() {
        if (!this.textarea) return;
        const cursor = this.getStatusCursorIndex();
        const beforeCursor = this.textarea.value.slice(0, cursor);
        const line = beforeCursor.split("\n").length;
        const column = cursor - beforeCursor.lastIndexOf("\n");
        this.setStatusInfo(`Ln ${line}, Col ${column}`);
    }

    onBlur() {
        this.menuBar?.close();
    }

    onClose() {
        this.menuBar?.destroy();
        if (this.handleStatusPointerUp) {
            document.removeEventListener("pointermove", this.handleStatusPointerMove);
            document.removeEventListener("pointerup", this.handleStatusPointerUp);
            document.removeEventListener("pointercancel", this.handleStatusPointerUp);
            document.removeEventListener("selectionchange", this.handleStatusSelectionChange);
        }
        this.onDispose?.(this.id);
    }

    focusEditor() {
        requestAnimationFrame(() => this.textarea?.focus());
    }

    hasSelection() {
        return Boolean(this.textarea && this.textarea.selectionStart !== this.textarea.selectionEnd);
    }

    runTextCommand(command) {
        if (!this.textarea) return;
        this.textarea.focus();
        document.execCommand(command, false);
    }

    replaceSelection(text) {
        if (!this.textarea) return;
        const start = this.textarea.selectionStart ?? this.textarea.value.length;
        const end = this.textarea.selectionEnd ?? start;
        this.textarea.focus();
        this.textarea.setSelectionRange(start, end);

        if (document.execCommand("insertText", false, text)) {
            this.updateStatusBar();
            return;
        }

        this.textarea.setRangeText(text, start, end, "end");
        this.textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }

    async pasteText() {
        if (!this.textarea) return;
        this.textarea.focus();
        try {
            this.replaceSelection(await navigator.clipboard.readText());
        } catch {
            document.execCommand("paste", false);
        }
    }

    deleteSelection() {
        if (!this.textarea) return;
        this.textarea.focus();
        if (!document.execCommand("delete", false)) {
            this.replaceSelection("");
        }
    }

    insertTimeDate() {
        this.replaceSelection(formatNotepadDate());
    }

    printDocument() {
        if (!this.textarea) return;

        const frame = document.createElement("iframe");
        frame.setAttribute("aria-hidden", "true");
        frame.style.position = "fixed";
        frame.style.left = "-10000px";
        frame.style.top = "0";
        frame.style.width = "1px";
        frame.style.height = "1px";
        frame.style.border = "0";
        document.body.appendChild(frame);

        const printWindow = frame.contentWindow;
        const doc = frame.contentDocument;
        if (!printWindow || !doc) {
            frame.remove();
            return;
        }

        doc.open();
        doc.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title></title>
<style>
  @page { margin: 0.75in; }
  body { margin: 0; color: #000; background: #fff; font: 12pt "Courier New", Courier, monospace; }
  pre { margin: 0; font: inherit; white-space: pre-wrap; overflow-wrap: break-word; }
</style>
</head>
<body><pre></pre></body>
</html>`);
        doc.close();
        doc.title = this.fileName || "Notepad";
        const pre = doc.querySelector("pre");
        if (pre) {
            pre.textContent = this.textarea.value;
        }

        let cleanupTimer = null;
        const cleanup = () => {
            if (cleanupTimer) clearTimeout(cleanupTimer);
            frame.remove();
            try { this.textarea?.focus?.(); } catch (_error) { /* ignore */ }
        };
        cleanupTimer = setTimeout(cleanup, 30000);
        printWindow.addEventListener("afterprint", cleanup, { once: true });

        try {
            printWindow.focus();
            printWindow.print();
        } catch (error) {
            cleanup();
            showErrorDialog({
                title: "Notepad",
                message: "Could not start print job.",
                ownerId: this.id
            });
        }
    }

    selectMatch(start, end) {
        if (!this.textarea) return;
        this.textarea.focus();
        this.textarea.setSelectionRange(start, end);
    }

    findText(promptForQuery = true) {
        if (!this.textarea) return;
        let query = this.lastFindQuery;
        if (promptForQuery || !query) {
            query = window.prompt("Find what:", query || "");
            if (query == null) return;
            this.lastFindQuery = query;
        }
        if (!query) return;

        const haystack = this.textarea.value.toLowerCase();
        const needle = query.toLowerCase();
        let index = haystack.indexOf(needle, this.textarea.selectionEnd);
        if (index === -1) index = haystack.indexOf(needle);
        if (index === -1) {
            showErrorDialog({
                title: "Notepad",
                message: `Cannot find "${query}"`,
                ownerId: this.id
            });
            return;
        }
        this.selectMatch(index, index + query.length);
    }

    replaceText() {
        if (!this.textarea) return;
        const query = window.prompt("Find what:", this.lastFindQuery || "");
        if (query == null || !query) return;
        const replacement = window.prompt("Replace with:", "");
        if (replacement == null) return;

        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        this.textarea.value = this.textarea.value.replace(new RegExp(escaped, "gi"), replacement);
        this.lastFindQuery = query;
        this.textarea.focus();
    }

    goToLine() {
        if (!this.textarea) return;
        const answer = window.prompt("Line number:", "1");
        if (answer == null) return;
        const line = Number(answer);
        if (!Number.isInteger(line) || line < 1) return;

        const lines = this.textarea.value.split("\n");
        const index = lines.slice(0, line - 1).reduce((offset, text) => offset + text.length + 1, 0);
        const position = Math.min(index, this.textarea.value.length);
        this.selectMatch(position, position);
    }

    async openFile() {
        let file;
        try {
            file = await pickTextFileForOpen();
        } catch (error) {
            showErrorDialog({
                title: "Notepad",
                message: "Cannot open the selected file.",
                ownerId: this.id
            });
            return;
        }
        if (!file) return;

        let content;
        try {
            content = await file.text();
        } catch (error) {
            showErrorDialog({
                title: "Notepad",
                message: `Cannot read "${file.name}".`,
                ownerId: this.id
            });
            return;
        }

        this.setDocument(file.name, content);
        this.focusEditor();
    }

    setDocument(name, content) {
        this.textarea.value = content || "";
        this.fileName = name;
        this.filePath = name;
        this.lastFindQuery = "";
        this.updateStatusBar();
        this.setTitle(`${name.replace(/\.[^/.]+$/, "")} - Notepad`);
    }

    saveFile() {
        return this.saveFileAs();
    }

    async saveFileAs() {
        const text = this.textarea.value;
        const suggestedName = normalizeTextFileName(this.fileName || "Untitled.txt");

        if (typeof window.showSaveFilePicker !== "function") {
            downloadTextFile(suggestedName, text);
            this.setDocument(suggestedName, text);
            this.focusEditor();
            return;
        }

        let handle;
        try {
            handle = await window.showSaveFilePicker({
                suggestedName,
                types: TEXT_FILE_TYPES
            });
        } catch (error) {
            if (isAbortError(error)) return;
            showErrorDialog({
                title: "Notepad",
                message: "Cannot choose a place to save the file.",
                ownerId: this.id
            });
            return;
        }

        const name = handle.name || suggestedName;
        try {
            const writable = await handle.createWritable();
            await writable.write(new Blob([text], { type: "text/plain;charset=utf-8" }));
            await writable.close();
        } catch (error) {
            if (!isAbortError(error)) {
                showErrorDialog({
                    title: "Notepad",
                    message: `Cannot save "${name}".`,
                    ownerId: this.id
                });
            }
            return;
        }

        this.setDocument(name, text);
        this.focusEditor();
    }
}

function getAllOpenNotepads() {
    return [
        ...notepadInstances.values(),
        ...blankNotepads.values()
    ];
}

function recordRecentDocument(filename, content, filePath) {
    const key = (filePath || filename).toLowerCase();
    const existingIdx = recentDocuments.findIndex((doc) => doc.key === key);
    if (existingIdx !== -1) {
        recentDocuments.splice(existingIdx, 1);
    }
    recentDocuments.unshift({
        key,
        filename,
        displayName: filename.replace(/\.[^/.]+$/, ""),
        content: content || "",
        filePath: filePath || filename
    });
    if (recentDocuments.length > 15) {
        recentDocuments.length = 15;
    }
}

export function getRecentDocuments() {
    return [...recentDocuments];
}

export function initNotepad() {
    for (const filename of DEFAULT_RECENT_DOCUMENTS) {
        const pathParts = [...HOME_PATH, "My Documents", filename];
        const node = getNode(pathParts);
        if (isFileNode(node)) {
            recordRecentDocument(filename, node.content, getPathString(pathParts));
        }
    }
}

export function openBlankNotepad() {
    const cascadeOffset = XPWindow.getCascadeOffset(getAllOpenNotepads());
    const win = new NotepadWindow({
        title: "Untitled - Notepad",
        onDispose: (id) => blankNotepads.delete(id)
    });
    blankNotepads.set(win.id, win);
    win.open({ cascadeOffset });
    win.focusEditor();
}

export function openNotepad(filename, content, filePath = filename) {
    recordRecentDocument(filename, content, filePath);
    const canonicalPath = getPathString(resolvePath(filePath, MY_DOCUMENTS_PATH));
    const key = canonicalPath.toLowerCase();
    const existing = notepadInstances.get(key);
    if (existing) {
        existing.open();
        return;
    }

    const cascadeOffset = XPWindow.getCascadeOffset(getAllOpenNotepads());
    const displayName = filename.replace(/\.[^/.]+$/, "");
    const win = new NotepadWindow({
        title: `${displayName} - Notepad`,
        content: content || "",
        filePath: canonicalPath,
        onDispose: () => notepadInstances.delete(key)
    });
    notepadInstances.set(key, win);
    win.open({ cascadeOffset });
}
