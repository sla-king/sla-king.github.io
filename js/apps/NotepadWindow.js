import { XPWindow } from '../os/XPWindow.js';
import { MenuBar } from '../os/MenuBar.js';
import { define, open } from '../os/AppHost.js';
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
class NotepadWindow extends XPWindow {
    constructor() {
        super({
            prefix: "notepad",
            templateId: "notepad-window-template",
            statusBarFields: [
                { key: "message", className: "xp-status-message", keepEmpty: true },
                { key: "info", className: "xp-status-info", text: "" }
            ]
        });
        this.bodyEl = this.winEl.querySelector(".notepad-body");
        this.textarea = this.winEl.querySelector(".notepad-textarea");
        this.filePath = null;
        this.fileName = "Untitled.txt";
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
                            disabled: true
                        },
                        {
                            label: "Find Next",
                            shortcut: "F3",
                            disabled: true
                        },
                        {
                            label: "Replace...",
                            shortcut: "Ctrl+H",
                            disabled: true
                        },
                        {
                            label: "Go To...",
                            shortcut: "Ctrl+G",
                            disabled: true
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

    onOpen() {
        if (!this.filePath) {
            this.focusEditor();
        }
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
            try { this.textarea?.focus?.(); } catch { /* ignore */ }
        };
        cleanupTimer = setTimeout(cleanup, 30000);
        printWindow.addEventListener("afterprint", cleanup, { once: true });

        try {
            printWindow.focus();
            printWindow.print();
        } catch {
            cleanup();
            showErrorDialog({
                title: "Notepad",
                message: "Could not start print job.",
                ownerId: this.id
            });
        }
    }

    async openFile() {
        let file;
        try {
            file = await pickTextFileForOpen();
        } catch {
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
        } catch {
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

    setDocument(name, content, filePath = name) {
        this.textarea.value = content || "";
        this.fileName = name;
        this.filePath = filePath;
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

function notepadMatch(input, instance) {
    if (!input?.filePath) return 0;
    return instance.filePath?.toLowerCase() === input.filePath.toLowerCase() ? 1 : 0;
}

function activateNotepad(instance, input = {}, { isNew = false } = {}) {
    if (!isNew) return;
    if (input.filePath) {
        const name = input.filename || input.filePath.split(/[\\/]/).pop();
        instance.setDocument(name, input.content, input.filePath);
        return;
    }
    instance.setTitle("Untitled - Notepad");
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

export function defineNotepad() {
    define({
        id: "notepad",
        create: () => new NotepadWindow(),
        match: notepadMatch,
        activate: activateNotepad,
        closeBehavior: "destroy"
    });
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
    return open("notepad");
}

export function openNotepad(filename, content, filePath = filename) {
    const canonicalPath = getPathString(resolvePath(filePath, MY_DOCUMENTS_PATH));
    recordRecentDocument(filename, content, canonicalPath);
    return open("notepad", {
        filename,
        content: content || "",
        filePath: canonicalPath
    });
}
