import { XPWindow } from '../os/XPWindow.js';
import { Autocomplete } from '../os/Autocomplete.js';
import { define, open } from '../os/AppHost.js';
import { HOME_PATH, getPathString, getNode, isFolderNode, resolvePath } from '../filesystem.js';

const INITIAL_TEXT = "Microsoft Windows XP [Version 5.1.2600]\n(C) Copyright 1985-2001 Microsoft Corp.\n\n";

function getWordInfo(text) {
    let inQuotes = false;
    let lastSpace = -1;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '"') inQuotes = !inQuotes;
        else if (text[i] === " " && !inQuotes) lastSpace = i;
    }
    return {
        beforeWord: text.substring(0, lastSpace + 1),
        currentWord: text.substring(lastSpace + 1)
    };
}

function getPathMatches(input, cwd) {
    const lastSlashIdx = Math.max(input.lastIndexOf("/"), input.lastIndexOf("\\"));
    const dirPart = lastSlashIdx !== -1 ? input.substring(0, lastSlashIdx + 1) : "";
    const filePart = lastSlashIdx !== -1 ? input.substring(lastSlashIdx + 1) : input;

    const currentNode = getNode(resolvePath(dirPart.replace(/"/g, ""), cwd));
    if (!isFolderNode(currentNode)) return [];

    const cleanFile = filePart.replace(/"/g, "");
    const names = (cleanFile === "." || cleanFile === "..")
        ? [cleanFile]
        : Object.keys(currentNode).filter((k) => k.toLowerCase().startsWith(cleanFile.toLowerCase()));

    return names.map((name) => ({ name, dirPart }));
}

// Command Prompt window
class TerminalApp extends XPWindow {
    constructor({ commandInterpreter = null } = {}) {
        const winEl = document.getElementById("command-window");
        super({ id: "terminal", winEl, statusBar: false });

        this.commandInterpreter = commandInterpreter;

        this.consoleBody = document.getElementById("console-body");
        this.consoleOutput = document.getElementById("console-output");
        this.cmdInput = document.getElementById("cmd-input");
        this.promptText = document.getElementById("prompt-text");

        this.autocomplete = new Autocomplete();
        this.cwd = [...HOME_PATH];
        this.printQueue = Promise.resolve();
        this.printSession = 0;
        this.isProcessing = false;
        this.commandHistory = [];
        this.historyIndex = 0;

        this.bindEvents();
        this.reset();
    }

    onOpen() {
        this.focusInput({ toEnd: true });
    }

    getInputValue() {
        return (this.cmdInput?.textContent || "").replace(/[\r\n]+/g, "");
    }

    setInputValue(text, cursorPos = null) {
        if (!this.cmdInput) return;
        this.cmdInput.textContent = String(text ?? "").replace(/[\r\n]+/g, "");
        if (cursorPos !== null) {
            this.setCaretOffset(cursorPos);
        }
    }

    getCaretOffset() {
        if (!this.cmdInput) return 0;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return this.getInputValue().length;
        const range = sel.getRangeAt(0);
        if (!this.cmdInput.contains(range.startContainer)) {
            return this.getInputValue().length;
        }
        const preRange = document.createRange();
        preRange.selectNodeContents(this.cmdInput);
        preRange.setEnd(range.startContainer, range.startOffset);
        return preRange.toString().length;
    }

    setCaretOffset(offset) {
        if (!this.cmdInput) return;
        const text = this.getInputValue();
        const targetOffset = Math.max(0, Math.min(offset, text.length));
        const sel = window.getSelection();
        if (!sel) return;
        const range = document.createRange();
        let remaining = targetOffset;
        const walker = document.createTreeWalker(this.cmdInput, NodeFilter.SHOW_TEXT);
        let placed = false;
        let node;
        while ((node = walker.nextNode())) {
            const len = node.nodeValue.length;
            if (remaining <= len) {
                range.setStart(node, remaining);
                placed = true;
                break;
            }
            remaining -= len;
        }
        if (!placed) {
            range.selectNodeContents(this.cmdInput);
            range.collapse(false);
        } else {
            range.collapse(true);
        }
        sel.removeAllRanges();
        sel.addRange(range);
    }

    focusInput({ toEnd = false } = {}) {
        if (!this.cmdInput) return;
        this.cmdInput.focus({ preventScroll: true });
        if (toEnd) {
            this.setCaretOffset(this.getInputValue().length);
        }
    }

    onClose() {
        this.reset();
    }

    onBlur() {
        this.cmdInput?.blur();
    }

    scrollToBottom() {
        if (this.consoleBody) {
            this.consoleBody.scrollTop = this.consoleBody.scrollHeight;
        }
    }

    updatePrompt() {
        const path = getPathString(this.cwd);
        if (this.promptText) {
            this.promptText.textContent = `${path}>`;
        }
        this.scrollToBottom();
    }

    print(text) {
        const currentSession = this.printSession;
        this.printQueue = this.printQueue.then(async () => {
            if (currentSession !== this.printSession) return;
            for (const line of text.split("\n")) {
                if (currentSession !== this.printSession) return;
                this.consoleOutput.textContent += `${line}\n`;
                this.scrollToBottom();
                await new Promise((r) => setTimeout(r, 10));
            }
        });
        return this.printQueue;
    }

    clearScreen() {
        this.printSession++;
        this.printQueue = Promise.resolve();
        this.consoleOutput.textContent = "";
        this.scrollToBottom();
    }

    reset() {
        this.clearScreen();
        this.consoleOutput.textContent = INITIAL_TEXT;
        this.setInputValue("");
        this.cwd = [...HOME_PATH];
        this.commandHistory = [];
        this.historyIndex = 0;
        this.autocomplete.reset();
        this.updatePrompt();
    }

    applyCompletion(match) {
        const ctx = this.autocomplete.context;
        if (!ctx) return;

        let completion = ctx.isCommand ? match : `${match.dirPart}${match.name}`;
        if (!ctx.isCommand && completion.includes(" ")) {
            completion = `"${completion.replace(/"/g, "")}"`;
        }
        const nextValue = ctx.beforeWord + completion + ctx.afterWord;
        const newPos = ctx.beforeWord.length + completion.length;
        this.setInputValue(nextValue, newPos);
    }

    handleTab(shiftKey) {
        const val = this.getInputValue();
        const cursorPos = this.getCaretOffset();
        const textBeforeCursor = val.substring(0, cursorPos);
        const ctx = this.autocomplete.context;

        if (this.autocomplete.hasMatches() && ctx && val.startsWith(ctx.beforeWord) && val.endsWith(ctx.afterWord)) {
            const middle = val.substring(ctx.beforeWord.length, val.length - ctx.afterWord.length);
            const activeMatch = this.autocomplete.current();
            const isValid = middle !== "" && activeMatch && (
                ctx.isCommand
                    ? activeMatch.toLowerCase().startsWith(middle.toLowerCase())
                    : `${activeMatch.dirPart}${activeMatch.name}`
                        .replace(/"/g, "")
                        .toLowerCase()
                        .startsWith(middle.replace(/"/g, "").toLowerCase())
            );

            if (isValid) {
                const stepped = this.autocomplete.step(shiftKey ? -1 : 1);
                if (stepped) this.applyCompletion(stepped.match);
                return;
            }
        }

        this.autocomplete.reset();

        const { beforeWord, currentWord } = getWordInfo(textBeforeCursor);
        const words = textBeforeCursor.trimStart().split(/\s+/);
        const cmd = words[0].toLowerCase();

        let matches = [];
        let isCommand = false;
        if (words.length === 1) {
            if (!currentWord) return;
            matches = this.commandInterpreter?.getCommandCompletions(currentWord) || [];
            isCommand = true;
        } else if (this.commandInterpreter?.isPathCommand(cmd)) {
            matches = getPathMatches(currentWord, this.cwd);
        }

        if (matches.length > 0) {
            this.autocomplete.setMatches(matches, {
                index: 0,
                context: {
                    beforeWord,
                    afterWord: val.substring(cursorPos),
                    isCommand
                }
            });
            this.applyCompletion(matches[0]);
        }
    }

    bindEvents() {
        this.consoleBody?.addEventListener("click", (e) => {
            if (window.getSelection().toString().length > 0) return;
            if (e.target === this.cmdInput || this.cmdInput?.contains(e.target)) {
                return;
            }
            if (window.matchMedia("(pointer: fine)").matches || e.target.closest(".input-line")) {
                if (!this.winEl.classList.contains("unfocused")) {
                    this.focusInput({ toEnd: true });
                }
            }
        });

        this.cmdInput?.addEventListener("input", (e) => {
            if (!e.isComposing) {
                const rawText = this.cmdInput.textContent || "";
                if (/[\r\n]/.test(rawText) || this.cmdInput.firstElementChild) {
                    const caret = this.getCaretOffset();
                    this.setInputValue(rawText, caret);
                }
            }
            this.scrollToBottom();
        });

        this.cmdInput?.addEventListener("keydown", async (e) => {
            if (this.isProcessing) {
                e.preventDefault();
                return;
            }

            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                if (e.key === "ArrowUp" && this.historyIndex > 0) {
                    const nextVal = this.commandHistory[--this.historyIndex];
                    this.setInputValue(nextVal, nextVal.length);
                } else if (e.key === "ArrowDown") {
                    if (this.historyIndex < this.commandHistory.length - 1) {
                        const nextVal = this.commandHistory[++this.historyIndex];
                        this.setInputValue(nextVal, nextVal.length);
                    } else if (this.historyIndex === this.commandHistory.length - 1) {
                        this.historyIndex++;
                        this.setInputValue("", 0);
                    }
                }
                this.autocomplete.reset();
                return;
            }

            if (e.key === "Tab") {
                e.preventDefault();
                this.handleTab(e.shiftKey);
                return;
            }

            if (e.key === "Enter") {
                e.preventDefault();
                this.isProcessing = true;
                try {
                    const rawInput = this.getInputValue();
                    const trimmedInput = rawInput.trim();

                    if (trimmedInput) {
                        this.commandHistory.push(trimmedInput);
                        if (this.commandHistory.length > 50) this.commandHistory.shift();
                    }
                    this.historyIndex = this.commandHistory.length;
                    this.setInputValue("");
                    this.autocomplete.reset();

                    this.consoleOutput.textContent += `${this.promptText.textContent}${rawInput}\n`;
                    this.scrollToBottom();

                    if (trimmedInput) {
                        this.commandInterpreter?.execute(trimmedInput, {
                            cwd: this.cwd,
                            setCwd: (nextPath) => { this.cwd = nextPath; },
                            print: (text) => this.print(text),
                            clearScreen: () => this.clearScreen(),
                            closeWindow: () => this.close()
                        });
                        await this.printQueue;
                    }

                    this.updatePrompt();
                } finally {
                    this.isProcessing = false;
                    if (!this.winEl.classList.contains("unfocused")) {
                        this.focusInput({ toEnd: true });
                    }
                }
            }
        });
    }
}

export function defineTerminal({ commandInterpreter = null } = {}) {
    define({
        id: "terminal",
        create: () => new TerminalApp({ commandInterpreter }),
        closeBehavior: "hide"
    });
}

export function openTerminal() {
    return open("terminal");
}
